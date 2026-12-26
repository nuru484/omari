import {
  AppError,
  can,
  Cost,
  localPhone,
  Money,
  Quantity,
  type StocktakeCounts,
  type StocktakeInput,
  type StocktakeLineView,
  type StocktakeRow,
  type StocktakeStatus,
  type StocktakeView,
} from "@omari/core";
import { randomInt } from "node:crypto";

import { Prisma } from "../../../generated/prisma/client";
import { pageSize } from "../../platform/page-size";
import { writeAudit } from "../../platform/audit";
import {
  ACCESS,
  type Actor,
  authorize,
  permissionsIn,
  withActor,
} from "../../platform/authz";
import { type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { moveStock } from "./ledger";
import { openBranch } from "./transfers.usecase";

/*
 * Stocktakes (design 7.8): a branch counts what it holds, the whole of it
 * or some categories, without being shown what the book says. Each count
 * is set against the book as it stood when the shelf was looked at, so
 * selling goes on during a count. A manager reviews the differences and
 * posts them, and each becomes a STOCKTAKE movement: the ledger explains
 * the correction like everything else.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const MOST_LINES = 500;

/**
 * What the book held of a counted line at the moment it was counted: what
 * it holds now, less everything that has moved since. For a batch that is
 * the batch's own position; with no batch it is what the branch holds
 * outside its batches. A sale made before the count that arrives later
 * moves this figure, which is why it is read again until the count is posted.
 * `l` is the line and `t` its stocktake.
 */
const BOOK = Prisma.sql`(
  CASE WHEN l.batch_id IS NOT NULL THEN COALESCE((
    SELECT b.on_hand FROM stock_batch_position b
    WHERE b.business_id = l.business_id AND b.branch_id = t.branch_id
      AND b.batch_id = l.batch_id), 0)
  ELSE COALESCE((
    SELECT p.on_hand FROM stock_position p
    WHERE p.business_id = l.business_id AND p.branch_id = t.branch_id
      AND p.variant_id = l.variant_id), 0)
    - COALESCE((
    SELECT SUM(b.on_hand) FROM stock_batch_position b
    WHERE b.business_id = l.business_id AND b.branch_id = t.branch_id
      AND b.variant_id = l.variant_id), 0)
  END
  - COALESCE((
    SELECT SUM(m.quantity) FROM stock_movement m
    WHERE m.business_id = l.business_id AND m.branch_id = t.branch_id
      AND m.variant_id = l.variant_id
      AND m.batch_id IS NOT DISTINCT FROM l.batch_id
      AND m.occurred_at > l.counted_at), 0)
)::bigint`;
const COST = Prisma.sql`(
  SELECT p.average_cost FROM stock_position p
  WHERE p.business_id = l.business_id AND p.branch_id = t.branch_id
    AND p.variant_id = l.variant_id)`;

/** Writes each line's book and cost as they stand now. */
const keepBooks = (tx: Tx, businessId: string, stocktakeId: string) =>
  tx.$executeRaw(Prisma.sql`
    UPDATE stocktake_line l SET book = ${BOOK}, unit_cost = ${COST}
    FROM stocktake t
    WHERE t.business_id = l.business_id AND t.id = l.stocktake_id
      AND l.business_id = ${businessId}::uuid
      AND l.stocktake_id = ${stocktakeId}::uuid`);

/** Each line's book and cost as they stand now, without writing them. */
async function liveBooks(tx: Tx, businessId: string, stocktakeId: string) {
  const rows = await tx.$queryRaw<
    { book: bigint; id: string; unit_cost: bigint | null }[]
  >(Prisma.sql`
    SELECT l.id, ${BOOK} AS book, ${COST} AS unit_cost
    FROM stocktake_line l
    JOIN stocktake t ON t.business_id = l.business_id AND t.id = l.stocktake_id
    WHERE l.business_id = ${businessId}::uuid
      AND l.stocktake_id = ${stocktakeId}::uuid`);
  return new Map(rows.map((row) => [row.id, row]));
}

const sees = (actor: Actor, branchId: string) =>
  actor.branches === "ALL" || actor.branches.includes(branchId);

const ended = (status: StocktakeStatus) =>
  status === "POSTED" || status === "CANCELLED";

/**
 * The stocktake, held for this transaction: counting, sending for review,
 * posting and cancelling take it one at a time, so a count never lands on
 * one that is being posted.
 */
async function hold(tx: Tx, actor: Actor, stocktakeId: string) {
  const { businessId } = actor;
  const [row] = await tx.$queryRaw<
    {
      branch_id: string;
      number: string;
      started_at: Date;
      status: StocktakeStatus;
    }[]
  >`
    SELECT branch_id, number, started_at, status FROM stocktake
    WHERE business_id = ${businessId}::uuid AND id = ${stocktakeId}::uuid
    FOR UPDATE`;
  if (!row || !sees(actor, row.branch_id))
    throw new AppError("NOT_FOUND", "no such stocktake");
  return {
    branchId: row.branch_id,
    number: row.number,
    startedAt: row.started_at,
    status: row.status,
  };
}

const LINE = {
  batch: { select: { expiresOn: true, id: true, number: true } },
  variant: {
    select: {
      baseUnit: true,
      name: true,
      product: { select: { name: true } },
    },
  },
} satisfies Prisma.StocktakeLineInclude;

async function readStocktake(
  tx: Tx,
  actor: Actor,
  stocktakeId: string,
): Promise<StocktakeView> {
  const { businessId } = actor;
  const take = await tx.stocktake.findUnique({
    include: {
      branch: { select: { id: true, name: true } },
      lines: { include: LINE },
    },
    where: { businessId_id: { businessId, id: stocktakeId } },
  });
  if (!take || !sees(actor, take.branchId))
    throw new AppError("NOT_FOUND", "no such stocktake");

  const people = [
    ...new Set([
      take.startedBy,
      ...(take.closedBy ? [take.closedBy] : []),
      ...take.lines.map((line) => line.countedBy),
    ]),
  ];
  const members = await tx.membership.findMany({
    select: { id: true, name: true, person: { select: { phone: true } } },
    where: { businessId, id: { in: people } },
  });
  const nameOf = (id: null | string) => {
    const member = members.find((one) => one.id === id);
    return member ? (member.name ?? localPhone(member.person.phone)) : null;
  };

  // Counting is blind: the book and the differences are for who may post.
  // A cancelled count posted nothing, so it has no figures to show.
  const figures = can(actor, "stocktake.post") && take.status !== "CANCELLED";
  // Until it is posted the book is read as it stands: a sale made before a
  // count may still arrive.
  const live =
    figures && take.status !== "POSTED"
      ? await liveBooks(tx, businessId, stocktakeId)
      : null;
  // The recipes in force that use what was counted: an ingredient that
  // never matches the book points at a recipe that is wrong.
  const uses = figures
    ? (
        await tx.recipeComponent.findMany({
          select: {
            variantId: true,
            version: {
              select: {
                number: true,
                variant: {
                  select: {
                    id: true,
                    name: true,
                    product: { select: { name: true } },
                    recipeVersions: {
                      orderBy: { number: "desc" },
                      select: { number: true },
                      take: 1,
                    },
                  },
                },
              },
            },
          },
          where: {
            businessId,
            variantId: { in: take.lines.map((line) => line.variantId) },
          },
        })
      ).filter(
        (one) =>
          one.version.number === one.version.variant.recipeVersions[0]?.number,
      )
    : [];
  const usedIn = (variantId: string) =>
    uses
      .filter((one) => one.variantId === variantId)
      .map(({ version: { variant } }) => ({
        name: variant.name
          ? `${variant.product.name}, ${variant.name}`
          : variant.product.name,
        variantId: variant.id,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  const lines = take.lines.map((line) => {
    const book = live?.get(line.id)?.book ?? line.book;
    const unitCost = live ? live.get(line.id)?.unit_cost : line.unitCost;
    const variance = line.counted - book;
    const value =
      unitCost === null || unitCost === undefined
        ? null
        : Cost.value(Cost.of(unitCost), Quantity.of(variance));
    const view: StocktakeLineView = {
      baseUnit: line.variant.baseUnit,
      batch: line.batch && {
        expiresOn: line.batch.expiresOn?.toISOString().slice(0, 10) ?? null,
        id: line.batch.id,
        number: line.batch.number,
      },
      counted: line.counted.toString(),
      countedAt: line.countedAt.toISOString(),
      countedBy: nameOf(line.countedBy),
      ...(figures
        ? {
            figures: {
              book: book.toString(),
              value: value === null ? null : Money.toWire(value),
              variance: variance.toString(),
            },
          }
        : {}),
      id: line.id,
      product: line.variant.product.name,
      ...(figures && variance !== 0n && usedIn(line.variantId).length > 0
        ? { usedIn: usedIn(line.variantId) }
        : {}),
      variant: line.variant.name,
      variantId: line.variantId,
    };
    const worth: bigint = value ?? 0n;
    return { counted: line.countedAt, value: worth, variance, view };
  });
  const size = (n: bigint) => (n < 0n ? -n : n);
  lines.sort((a, b) =>
    figures
      ? // The largest differences at cost first, then the largest in number.
        Number(size(b.value) - size(a.value)) ||
        Number(size(b.variance) - size(a.variance)) ||
        a.view.product.localeCompare(b.view.product)
      : b.counted.getTime() - a.counted.getTime(),
  );
  const differing = lines.filter((line) => line.variance !== 0n);
  const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);

  const categories =
    take.categoryIds.length === 0
      ? []
      : await tx.category.findMany({
          orderBy: { name: "asc" },
          select: { id: true, name: true },
          where: { businessId, id: { in: take.categoryIds } },
        });
  const inScope = await tx.variant.count({
    where: {
      businessId,
      product: {
        kind: "STOCKED",
        status: "ACTIVE",
        ...(take.categoryIds.length > 0
          ? { categoryId: { in: take.categoryIds } }
          : {}),
      },
      status: "ACTIVE",
    },
  });
  const soleCounter =
    figures &&
    take.lines.length > 0 &&
    take.lines.every((line) => line.countedBy === actor.membershipId) &&
    (
      await tx.membership.findMany({
        select: ACCESS,
        take: 200,
        where: {
          businessId,
          id: { not: actor.membershipId },
          status: "ACTIVE",
        },
      })
    ).some((member) => permissionsIn(member).includes("stock.count"));

  return {
    branch: take.branch,
    cancelReason: take.cancelReason,
    categories,
    closedAt: take.closedAt?.toISOString() ?? null,
    closedBy: nameOf(take.closedBy),
    counted: take.lines.length,
    id: take.id,
    inScope,
    lines: lines.slice(0, MOST_LINES).map((line) => line.view),
    more: lines.length > MOST_LINES,
    note: take.note,
    number: take.number,
    soleCounter,
    startedAt: take.startedAt.toISOString(),
    startedBy: nameOf(take.startedBy),
    status: take.status,
    submittedAt: take.submittedAt?.toISOString() ?? null,
    ...(figures
      ? {
          summary: {
            differ: differing.length,
            down: Money.toWire(
              Money.of(
                sum(differing.map((l) => (l.value < 0n ? -l.value : 0n))),
              ),
            ),
            matched: lines.length - differing.length,
            up: Money.toWire(
              Money.of(
                sum(differing.map((l) => (l.value > 0n ? l.value : 0n))),
              ),
            ),
          },
        }
      : {}),
    whole: take.categoryIds.length === 0,
  };
}

/**
 * Starts a count at a branch. One is open at a branch at a time, so two
 * people counting are counting the same one. Started twice, it is one.
 */
export const startStocktake = (
  session: Session,
  businessId: string,
  input: StocktakeInput,
): Promise<StocktakeView> =>
  withActor(session, businessId, "stock.count", async (tx, actor) => {
    const { branchId } = input;
    await openBranch(tx, actor, "stock.count", branchId);
    const again = await tx.stocktake.count({
      where: { businessId, id: input.id },
    });
    if (again > 0) return readStocktake(tx, actor, input.id);
    const categoryIds = [...new Set(input.categoryIds)];
    const known = await tx.category.count({
      where: { businessId, id: { in: categoryIds } },
    });
    if (known !== categoryIds.length)
      throw new AppError("VALIDATION_FAILED", "unknown category");
    const open = await tx.stocktake.findFirst({
      select: { id: true },
      where: {
        branchId,
        businessId,
        status: { in: ["COUNTING", "IN_REVIEW"] },
      },
    });
    if (open)
      throw new AppError("CONFLICT", "a stocktake is open at this branch", {
        stocktakeId: open.id,
      });

    let number = "";
    for (let tries = 0; tries < 8 && number === ""; tries++) {
      const drawn = `C-${String(randomInt(1_000_000)).padStart(6, "0")}`;
      const taken = await tx.stocktake.count({
        where: { businessId, number: drawn },
      });
      if (taken === 0) number = drawn;
    }
    if (number === "")
      throw new AppError("CONFLICT", "no free stocktake number");
    await tx.stocktake.create({
      data: {
        branchId,
        businessId,
        categoryIds,
        id: input.id,
        note: input.note,
        number,
        startedBy: actor.membershipId,
      },
    });
    await writeAudit(tx, {
      action: "stock.stocktake_started",
      actor: { id: actor.personId, type: "PERSON" },
      after: { branchId, categories: categoryIds.length, number },
      realm: actor.via,
      resource: { id: input.id, type: "stocktake" },
    });
    return readStocktake(tx, actor, input.id);
  });

/**
 * Takes in what a phone counted. Each count is kept with the book as it
 * stood when the shelf was looked at. A later count of the same thing
 * replaces an earlier one, so sending the same counts twice changes
 * nothing. While it waits for review only someone who may post can still
 * change a count: a recount of a line that looks wrong.
 */
export const countStocktake = (
  session: Session,
  businessId: string,
  stocktakeId: string,
  input: StocktakeCounts,
): Promise<StocktakeView> =>
  withActor(session, businessId, "stock.count", async (tx, actor) => {
    const take = await hold(tx, actor, stocktakeId);
    if (ended(take.status))
      throw new AppError("CONFLICT", "the count has ended");
    await openBranch(
      tx,
      actor,
      take.status === "COUNTING" ? "stock.count" : "stocktake.post",
      take.branchId,
    );

    const variants = await tx.variant.findMany({
      select: {
        id: true,
        product: { select: { kind: true, tracksBatches: true } },
      },
      where: {
        businessId,
        id: { in: input.counts.map((one) => one.variantId) },
      },
    });
    const batches = await tx.batch.findMany({
      select: { id: true, variantId: true },
      where: {
        businessId,
        id: { in: input.counts.flatMap((one) => one.batchId ?? []) },
      },
    });
    const now = new Date();
    for (const [index, one] of input.counts.entries()) {
      const refuse = (why: string) =>
        new AppError("VALIDATION_FAILED", why, { line: index + 1 });
      const variant = variants.find((found) => found.id === one.variantId);
      if (variant?.product.kind !== "STOCKED")
        throw refuse("a count is of nothing kept in stock");
      if (one.batchId) {
        const batch = batches.find((found) => found.id === one.batchId);
        if (batch?.variantId !== one.variantId)
          throw refuse("a count names a batch that is not the item's");
      }
      // A phone's clock may be wrong: nothing is counted in the future, nor
      // before its stocktake began, where an earlier count's correction
      // would be taken for stock that moved since.
      const typed = new Date(one.countedAt);
      const countedAt =
        typed > now ? now : typed < take.startedAt ? take.startedAt : typed;
      // One statement a count: of two phones sending the same item at
      // once, the later look at the shelf stands.
      await tx.$executeRaw`
        INSERT INTO stocktake_line
          (business_id, id, stocktake_id, variant_id, batch_id, counted, book, counted_at, counted_by)
        VALUES (${businessId}::uuid, gen_random_uuid(), ${stocktakeId}::uuid,
          ${one.variantId}::uuid, ${one.batchId}::uuid, ${one.counted}, 0,
          ${countedAt}, ${actor.membershipId}::uuid)
        ON CONFLICT (business_id, stocktake_id, variant_id,
          COALESCE(batch_id, '00000000-0000-0000-0000-000000000000'::uuid))
        DO UPDATE SET counted = EXCLUDED.counted,
          counted_at = EXCLUDED.counted_at, counted_by = EXCLUDED.counted_by
        WHERE stocktake_line.counted_at < EXCLUDED.counted_at`;
    }
    await keepBooks(tx, businessId, stocktakeId);
    return readStocktake(tx, actor, stocktakeId);
  });

/** Counting is done: it goes to a manager to review. */
export const submitStocktake = (
  session: Session,
  businessId: string,
  stocktakeId: string,
): Promise<StocktakeView> =>
  withActor(session, businessId, "stock.count", async (tx, actor) => {
    const take = await hold(tx, actor, stocktakeId);
    if (take.status === "IN_REVIEW")
      return readStocktake(tx, actor, stocktakeId);
    if (take.status !== "COUNTING")
      throw new AppError("CONFLICT", "the count has ended");
    await openBranch(tx, actor, "stock.count", take.branchId);
    const counted = await tx.stocktakeLine.count({
      where: { businessId, stocktakeId },
    });
    if (counted === 0)
      throw new AppError("VALIDATION_FAILED", "nothing has been counted");
    await keepBooks(tx, businessId, stocktakeId);
    await tx.stocktake.update({
      data: { status: "IN_REVIEW", submittedAt: new Date() },
      where: { businessId_id: { businessId, id: stocktakeId } },
    });
    await writeAudit(tx, {
      action: "stock.stocktake_submitted",
      actor: { id: actor.personId, type: "PERSON" },
      after: { counted, number: take.number },
      realm: actor.via,
      resource: { id: stocktakeId, type: "stocktake" },
    });
    return readStocktake(tx, actor, stocktakeId);
  });

/**
 * A manager posts the count. Each line's difference from the book as it
 * stood at the moment of counting becomes a STOCKTAKE movement, so what
 * sold since the count stays sold (S19). What was not counted is left as
 * it is. Posted once: a second post answers with what the first did.
 */
export const postStocktake = (
  session: Session,
  businessId: string,
  stocktakeId: string,
): Promise<StocktakeView> =>
  withActor(session, businessId, "stocktake.post", async (tx, actor) => {
    const take = await hold(tx, actor, stocktakeId);
    if (take.status === "POSTED") return readStocktake(tx, actor, stocktakeId);
    if (take.status !== "IN_REVIEW")
      throw new AppError(
        "CONFLICT",
        take.status === "COUNTING"
          ? "the count has not been sent for review"
          : "the count was cancelled",
      );
    const { branchId } = take;
    await openBranch(tx, actor, "stocktake.post", branchId);

    // Positions are taken in one order by everything that moves stock, and
    // held from reading the book to writing the difference.
    const counted = await tx.stocktakeLine.findMany({
      distinct: ["variantId"],
      orderBy: { variantId: "asc" },
      select: { variantId: true },
      where: { businessId, stocktakeId },
    });
    for (const { variantId } of counted) {
      await tx.$executeRaw`
        INSERT INTO stock_position (business_id, branch_id, variant_id)
        VALUES (${businessId}::uuid, ${branchId}::uuid, ${variantId}::uuid)
        ON CONFLICT DO NOTHING`;
      await tx.$queryRaw`
        SELECT 1 FROM stock_position
        WHERE business_id = ${businessId}::uuid AND branch_id = ${branchId}::uuid
          AND variant_id = ${variantId}::uuid
        FOR UPDATE`;
    }
    await keepBooks(tx, businessId, stocktakeId);
    const lines = await tx.stocktakeLine.findMany({
      orderBy: [{ variantId: "asc" }, { id: "asc" }],
      where: { businessId, stocktakeId },
    });

    const now = new Date();
    let moved = 0;
    for (const line of lines) {
      const variance = line.counted - line.book;
      if (variance === 0n) continue;
      moved++;
      const about = {
        branchId,
        businessId,
        occurredAt: now,
        sourceId: stocktakeId,
        sourceLineId: line.id,
        sourceType: "stocktake",
        type: "STOCKTAKE" as const,
        unitCost: line.unitCost,
        variantId: line.variantId,
      };
      if (!line.batchId || variance > 0n) {
        await moveStock(tx, {
          ...about,
          batchId: line.batchId,
          quantity: variance,
        });
        continue;
      }
      // A batch never holds less than nothing. Where it has sold down since
      // the count, what it cannot give leaves with no batch.
      const batch = await tx.stockBatchPosition.findUnique({
        select: { onHand: true },
        where: {
          businessId_branchId_batchId: {
            batchId: line.batchId,
            branchId,
            businessId,
          },
        },
      });
      const missing = -variance;
      const held = batch?.onHand ?? 0n;
      const fromBatch = held < missing ? held : missing;
      if (fromBatch > 0n)
        await moveStock(tx, {
          ...about,
          batchId: line.batchId,
          quantity: -fromBatch,
        });
      if (missing > fromBatch)
        await moveStock(tx, {
          ...about,
          batchId: null,
          quantity: fromBatch - missing,
        });
    }
    await tx.stocktake.update({
      data: { closedAt: now, closedBy: actor.membershipId, status: "POSTED" },
      where: { businessId_id: { businessId, id: stocktakeId } },
    });
    await appendEvent(tx, {
      aggregateId: stocktakeId,
      aggregateType: "stocktake",
      payload: { branchId, businessId, stocktakeId },
      type: "stocktake.posted",
    });
    await writeAudit(tx, {
      action: "stock.stocktake_posted",
      actor: { id: actor.personId, type: "PERSON" },
      after: { counted: lines.length, differences: moved, number: take.number },
      realm: actor.via,
      resource: { id: stocktakeId, type: "stocktake" },
    });
    return readStocktake(tx, actor, stocktakeId);
  });

/**
 * Ends a count without posting it: nothing moves. Whoever counts can end
 * one still being counted; once it waits for review, only who may post.
 */
export const cancelStocktake = (
  session: Session,
  businessId: string,
  stocktakeId: string,
  reason: string,
): Promise<StocktakeView> =>
  withActor(session, businessId, "stock.count", async (tx, actor) => {
    const take = await hold(tx, actor, stocktakeId);
    if (take.status === "CANCELLED")
      return readStocktake(tx, actor, stocktakeId);
    if (take.status === "POSTED")
      throw new AppError("CONFLICT", "the count was posted");
    authorize(
      actor,
      take.status === "COUNTING" ? "stock.count" : "stocktake.post",
      { branchId: take.branchId, businessId },
    );
    await tx.stocktake.update({
      data: {
        cancelReason: reason,
        closedAt: new Date(),
        closedBy: actor.membershipId,
        status: "CANCELLED",
      },
      where: { businessId_id: { businessId, id: stocktakeId } },
    });
    await writeAudit(tx, {
      action: "stock.stocktake_cancelled",
      actor: { id: actor.personId, type: "PERSON" },
      after: { number: take.number },
      realm: actor.via,
      reason,
      resource: { id: stocktakeId, type: "stocktake" },
    });
    return readStocktake(tx, actor, stocktakeId);
  });

/** The stocktakes of the branches a member works at, newest first, 50 at a time. */
export const listStocktakes = (
  session: Session,
  businessId: string,
  filter: {
    after?: string | undefined;
    branchId?: string | undefined;
    status?: StocktakeStatus | undefined;
  },
): Promise<{ next: null | string; stocktakes: StocktakeRow[] }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const { branchId } = filter;
    if (branchId) authorize(actor, "stock.view", { branchId, businessId });
    const rows = await tx.stocktake.findMany({
      include: {
        _count: { select: { lines: true } },
        branch: { select: { id: true, name: true } },
      },
      orderBy: { id: "desc" },
      take: pageSize() + 1,
      where: {
        businessId,
        ...(branchId
          ? { branchId }
          : actor.branches === "ALL"
            ? {}
            : { branchId: { in: [...actor.branches] } }),
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.after ? { id: { lt: filter.after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      stocktakes: page.map((row) => ({
        branch: row.branch,
        closedAt: row.closedAt?.toISOString() ?? null,
        counted: row._count.lines,
        id: row.id,
        number: row.number,
        startedAt: row.startedAt.toISOString(),
        status: row.status,
        whole: row.categoryIds.length === 0,
      })),
    };
  });

export const getStocktake = (
  session: Session,
  businessId: string,
  stocktakeId: string,
): Promise<StocktakeView> =>
  withActor(session, businessId, "stock.view", (tx, actor) =>
    readStocktake(tx, actor, stocktakeId),
  );

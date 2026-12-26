import {
  AppError,
  type BatchBuyerRow,
  type BatchRow,
  can,
  Cost,
  localPhone,
  Money,
  Quantity,
  type WriteOffInput,
} from "@omari/core";

import { pageSize } from "../../platform/page-size";
import { writeAudit } from "../../platform/audit";
import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../platform/authz";
import { isUniqueViolation, type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { moveStock } from "./ledger";

/*
 * Batches as people work with them (design 7.6): what a branch holds batch
 * by batch, what is past its date or close to it, taking expired stock off
 * the book, putting a wrongly entered date right, and who bought a batch.
 * How a sale takes batches is the ledger's (`sellStock`).
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const DAY_MS = 24 * 3_600_000;
/** ponytail: the first so many batches of a list; page it when a branch holds more. */
const MOST = 200;

/** Today in Ghana, which keeps UTC, as the date a batch's last day is compared with. */
const today = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

const day = (date: Date | null): null | string =>
  date?.toISOString().slice(0, 10) ?? null;

/**
 * The batches a branch holds, soonest last day first and goods that do not
 * expire last: all of them, one variant's, those past their date, or those
 * within so many days of it.
 */
export const listBatches = (
  session: Session,
  businessId: string,
  filter: {
    branchId: string;
    expired?: "1" | undefined;
    variantId?: string | undefined;
    within?: number | undefined;
  },
  now: Date = new Date(),
): Promise<{ batches: BatchRow[]; more: boolean }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const { branchId } = filter;
    authorize(actor, "stock.view", { branchId, businessId });
    const until =
      filter.within === undefined
        ? null
        : new Date(today(now).getTime() + filter.within * DAY_MS);
    const rows = await tx.stockBatchPosition.findMany({
      orderBy: [{ batch: { expiresOn: "asc" } }, { batchId: "asc" }],
      select: {
        batch: {
          select: {
            expiresOn: true,
            id: true,
            number: true,
            unitCost: true,
            variant: {
              select: {
                baseUnit: true,
                name: true,
                product: { select: { name: true } },
              },
            },
          },
        },
        onHand: true,
        variantId: true,
      },
      take: MOST + 1,
      where: {
        branchId,
        businessId,
        onHand: { gt: 0n },
        ...(filter.variantId ? { variantId: filter.variantId } : {}),
        ...(filter.expired
          ? { batch: { expiresOn: { lt: today(now) } } }
          : until
            ? { batch: { expiresOn: { lte: until } } }
            : {}),
      },
    });
    const costs = can(actor.role, "cost.view");
    return {
      batches: rows.slice(0, MOST).map((row) => ({
        ...(costs
          ? {
              value:
                row.batch.unitCost === null
                  ? null
                  : Money.toWire(
                      Money.of(
                        Cost.value(
                          Cost.of(row.batch.unitCost),
                          Quantity.of(row.onHand),
                        ),
                      ),
                    ),
            }
          : {}),
        baseUnit: row.batch.variant.baseUnit,
        branchId,
        expiresOn: day(row.batch.expiresOn),
        id: row.batch.id,
        number: row.batch.number,
        onHand: row.onHand.toString(),
        product: row.batch.variant.product.name,
        variant: row.batch.variant.name,
        variantId: row.variantId,
      })),
      more: rows.length > MOST,
    };
  });

/** A branch the member works at and may change stock in, of a business in good standing. */
async function openBranch(
  tx: Tx,
  actor: Actor,
  permission: "stock.adjust" | "stock.write_off",
  branchId: string,
): Promise<void> {
  requireTrading(actor);
  const { businessId } = actor;
  authorize(actor, permission, { branchId, businessId });
  const branch = await tx.branch.findUnique({
    select: { status: true },
    where: { businessId_id: { businessId, id: branchId } },
  });
  if (branch?.status !== "OPEN")
    throw new AppError("VALIDATION_FAILED", "unknown or closed branch");
}

/**
 * Takes stock off the book, a batch at a time, because it is past its date
 * (design 7.6): a manager's, an `EXPIRY_WRITE_OFF` movement the ledger
 * explains like any other. Only what the batch holds, and only a batch
 * that has expired; damaged or missing stock is an adjustment. Sent twice,
 * it is written off once.
 */
export const writeOff = (
  session: Session,
  businessId: string,
  input: WriteOffInput,
  now: Date = new Date(),
): Promise<{ onHand: string }> =>
  withActor(session, businessId, "stock.write_off", async (tx, actor) => {
    const { batchId, branchId, id } = input;
    await openBranch(tx, actor, "stock.write_off", branchId);
    const held = await tx.stockBatchPosition.findUnique({
      select: {
        batch: { select: { expiresOn: true, number: true } },
        onHand: true,
        variantId: true,
      },
      where: { businessId_branchId_batchId: { batchId, branchId, businessId } },
    });
    if (!held) throw new AppError("NOT_FOUND", "no such batch at this branch");
    const again = await tx.stockMovement.count({
      where: { businessId, sourceLineId: id, type: "EXPIRY_WRITE_OFF" },
    });
    if (again > 0) return { onHand: held.onHand.toString() };
    if (held.batch.expiresOn === null || held.batch.expiresOn >= today(now))
      throw new AppError("CONFLICT", "the batch has not expired");
    if (input.quantity > held.onHand)
      throw new AppError("VALIDATION_FAILED", "more than the batch holds");

    await moveStock(tx, {
      batchId,
      branchId,
      businessId,
      occurredAt: now,
      quantity: 0n - input.quantity,
      sourceId: id,
      sourceLineId: id,
      sourceType: "write_off",
      type: "EXPIRY_WRITE_OFF",
      variantId: held.variantId,
    }).catch((error: unknown) => {
      // Two presses at once: the ledger's own key lets one through.
      if (isUniqueViolation(error))
        throw new AppError("CONFLICT", "already written off");
      throw error;
    });
    await appendEvent(tx, {
      aggregateId: id,
      aggregateType: "stock_write_off",
      payload: { batchId, branchId, businessId, variantId: held.variantId },
      type: "stock.written_off",
    });
    await writeAudit(tx, {
      action: "stock.written_off",
      actor: { id: actor.personId, type: "PERSON" },
      after: {
        batch: held.batch.number,
        note: input.note,
        quantity: input.quantity.toString(),
      },
      realm: actor.via,
      resource: { id: batchId, type: "batch" },
    });
    return { onHand: (held.onHand - input.quantity).toString() };
  });

/**
 * Puts a batch's last day right when it was entered wrongly: a manager's,
 * and audited with the date before and after. It changes what is sold
 * first from now on, and rewrites nothing already sold (design 7.6).
 */
export const correctBatch = (
  session: Session,
  businessId: string,
  batchId: string,
  expiresOn: null | string,
): Promise<{ expiresOn: null | string }> =>
  withActor(session, businessId, "stock.adjust", async (tx, actor) => {
    requireTrading(actor);
    const batch = await tx.batch.findUnique({
      select: { expiresOn: true, number: true },
      where: { businessId_id: { businessId, id: batchId } },
    });
    if (!batch) throw new AppError("NOT_FOUND", "no such batch");
    // A member of some branches corrects only a batch one of them holds.
    if (actor.branches !== "ALL") {
      const theirs = await tx.stockBatchPosition.count({
        where: { batchId, branchId: { in: [...actor.branches] }, businessId },
      });
      if (theirs === 0) throw new AppError("NOT_FOUND", "no such batch");
    }
    const to = expiresOn ? new Date(`${expiresOn}T00:00:00.000Z`) : null;
    if ((batch.expiresOn?.getTime() ?? null) === (to?.getTime() ?? null))
      return { expiresOn };
    await tx.batch.update({
      data: { expiresOn: to },
      where: { businessId_id: { businessId, id: batchId } },
    });
    await writeAudit(tx, {
      action: "batch.expiry_corrected",
      actor: { id: actor.personId, type: "PERSON" },
      after: { expiresOn },
      before: { expiresOn: day(batch.expiresOn) },
      realm: actor.via,
      resource: { id: batchId, type: "batch" },
    });
    return { expiresOn };
  });

/**
 * The sales that took goods from a batch, newest first, 50 at a time: for
 * a recall, or a customer who comes back (design 7.6). The customer is
 * shown where the sale recorded one, to who may see customers.
 */
export const batchBuyers = (
  session: Session,
  businessId: string,
  batchId: string,
  after?: string,
): Promise<{ buyers: BatchBuyerRow[]; next: null | string }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const known = await tx.batch.count({ where: { businessId, id: batchId } });
    if (known === 0) throw new AppError("NOT_FOUND", "no such batch");
    const rows = await tx.saleLineAllocation.findMany({
      orderBy: { id: "desc" },
      select: {
        id: true,
        line: {
          select: {
            sale: {
              select: {
                customer: { select: { name: true, phone: true } },
                id: true,
                number: true,
                occurredAt: true,
              },
            },
          },
        },
        quantity: true,
      },
      take: pageSize() + 1,
      where: {
        batchId,
        businessId,
        ...(actor.branches === "ALL"
          ? {}
          : { line: { sale: { branchId: { in: [...actor.branches] } } } }),
        ...(after ? { id: { lt: after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    const names = can(actor.role, "customer.view");
    return {
      buyers: page.map((row) => ({
        customer:
          names && row.line.sale.customer
            ? {
                name: row.line.sale.customer.name,
                phone: localPhone(row.line.sale.customer.phone),
              }
            : null,
        occurredAt: row.line.sale.occurredAt.toISOString(),
        quantity: row.quantity.toString(),
        sale: { id: row.line.sale.id, number: row.line.sale.number },
      })),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
    };
  });

/**
 * Whether selling so much of a variant at a branch now would take stock
 * past its date: what is unexpired, with what has no batch, does not cover
 * it, and expired stock is there to be taken. False for a product that
 * tracks no batches.
 */
export async function wouldSellExpired(
  tx: Tx,
  where: { branchId: string; businessId: string; variantId: string },
  quantity: bigint,
  now: Date = new Date(),
): Promise<boolean> {
  const { branchId, businessId, variantId } = where;
  const batches = await tx.stockBatchPosition.findMany({
    select: { batch: { select: { expiresOn: true } }, onHand: true },
    where: { branchId, businessId, onHand: { gt: 0n }, variantId },
  });
  const stale = batches.filter(
    (one) => one.batch.expiresOn !== null && one.batch.expiresOn < today(now),
  );
  if (stale.length === 0) return false;
  const position = await tx.stockPosition.findUnique({
    select: { onHand: true },
    where: {
      businessId_branchId_variantId: { branchId, businessId, variantId },
    },
  });
  const expired = stale.reduce((sum, one) => sum + one.onHand, 0n);
  // On hand less the expired is what is good: unexpired batches, and stock
  // with no batch on record.
  return (position?.onHand ?? 0n) - expired < quantity;
}

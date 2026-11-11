import {
  averageAfterReceipt,
  Cost,
  isLow,
  type MovementType,
  newId,
  Quantity,
  recipeCost,
  toBaseQuantity,
} from "@omari/core";

import { type Db, opsDb, type Tx } from "../../platform/db";
import { alert } from "../../platform/logging";
import { appendEvent } from "../../platform/outbox";

export interface Movement {
  /** The batch the goods are of, for a product that tracks batches. */
  batchId?: null | string;
  branchId: string;
  businessId: string;
  deviceId?: string;
  occurredAt: Date;
  /** Signed thousandths of the base unit. */
  quantity: bigint;
  sourceId: string;
  /** The line that caused it, or the source itself where there is no line. */
  sourceLineId: string;
  sourceType: string;
  type: MovementType;
  /** What one base unit cost, for stock coming in with a known cost. */
  unitCost?: bigint | null;
  variantId: string;
}

export interface Moved {
  averageCost: bigint | null;
  /** The movement written. */
  movementId: string;
  onHand: bigint;
}

/**
 * The one way stock moves (design 7.5): the movement is written, and the
 * position it belongs to changes with it in the same transaction, so on
 * hand always equals the sum of the movements (INV-4). The position's row
 * is locked first, so two movements of the same goods wait for each other;
 * callers moving several variants take them in id order.
 *
 * Stock coming in with a cost moves the average. A movement that takes a
 * position below zero raises an exception for a person to look at, and one
 * that brings it down to its reorder level says so with an event. Nothing
 * is ever refused for stock: the shelf knows better than the book.
 *
 * The movement's unique source key refuses the same line twice (INV-5).
 */
export async function moveStock(tx: Tx, movement: Movement): Promise<Moved> {
  const { branchId, businessId, quantity, variantId } = movement;
  await tx.$executeRaw`
    INSERT INTO stock_position (business_id, branch_id, variant_id)
    VALUES (${businessId}::uuid, ${branchId}::uuid, ${variantId}::uuid)
    ON CONFLICT DO NOTHING`;
  const [before] = await tx.$queryRaw<
    {
      average_cost: bigint | null;
      on_hand: bigint;
      reorder_at: bigint | null;
    }[]
  >`
    SELECT on_hand, average_cost, reorder_at FROM stock_position
    WHERE business_id = ${businessId}::uuid AND branch_id = ${branchId}::uuid
      AND variant_id = ${variantId}::uuid
    FOR UPDATE`;
  if (!before) throw new Error("stock position vanished under its lock");

  const id = newId();
  const unitCost = quantity > 0n ? (movement.unitCost ?? null) : null;
  const batchId = movement.batchId ?? null;
  if (batchId) {
    // The batch's own position moves with the branch's, under its lock. It
    // never goes below nothing: callers take from a batch only what it holds.
    await tx.$executeRaw`
      INSERT INTO stock_batch_position (business_id, branch_id, batch_id, variant_id)
      VALUES (${businessId}::uuid, ${branchId}::uuid, ${batchId}::uuid, ${variantId}::uuid)
      ON CONFLICT DO NOTHING`;
    await tx.stockBatchPosition.update({
      data: { onHand: { increment: quantity }, updatedAt: new Date() },
      where: {
        businessId_branchId_batchId: { batchId, branchId, businessId },
      },
    });
  }
  await tx.stockMovement.create({
    data: {
      batchId,
      branchId,
      businessId,
      deviceId: movement.deviceId ?? null,
      id,
      occurredAt: movement.occurredAt,
      quantity,
      sourceId: movement.sourceId,
      sourceLineId: movement.sourceLineId,
      sourceType: movement.sourceType,
      type: movement.type,
      unitCost,
      variantId,
    },
  });

  const onHand = before.on_hand + quantity;
  const averageCost =
    quantity > 0n
      ? averageAfterReceipt(
          {
            averageCost:
              before.average_cost === null
                ? null
                : Cost.of(before.average_cost),
            onHand: Quantity.of(before.on_hand),
          },
          {
            cost: unitCost === null ? null : Cost.of(unitCost),
            quantity: Quantity.of(quantity),
          },
        )
      : before.average_cost;
  await tx.stockPosition.update({
    data: { averageCost, onHand, updatedAt: new Date() },
    where: {
      businessId_branchId_variantId: { branchId, businessId, variantId },
    },
  });

  if (before.on_hand >= 0n && onHand < 0n)
    await tx.stockException.create({
      data: {
        branchId,
        businessId,
        detail: {
          movementId: id,
          onHand: onHand.toString(),
          sourceId: movement.sourceId,
          sourceType: movement.sourceType,
        },
        id: newId(),
        kind: "NEGATIVE_STOCK",
        variantId,
      },
    });
  if (
    !isLow(before.on_hand, before.reorder_at) &&
    isLow(onHand, before.reorder_at)
  )
    await appendEvent(tx, {
      aggregateId: variantId,
      aggregateType: "variant",
      payload: {
        branchId,
        businessId,
        onHand: onHand.toString(),
        reorderAt: before.reorder_at?.toString() ?? null,
        variantId,
      },
      type: "stock.below_threshold",
    });
  return { averageCost, movementId: id, onHand };
}

/** What a sale took from one batch, or from stock with no batch on record. */
export interface Allocation {
  batchId: null | string;
  movementId: string;
  /** Thousandths of the base unit, positive. */
  quantity: bigint;
}

export interface Sold extends Moved {
  /** One a batch taken from; a single one with no batch where none are tracked. */
  allocations: Allocation[];
  /** Stock past its date was taken: nothing unexpired was left. */
  expired: boolean;
  /**
   * An ingredient of a made-to-order item went below nothing. A kitchen's
   * count is approximate and the customer is waiting, so it is said and
   * never refused (A11).
   */
  ingredientShort: boolean;
  /**
   * The sale is dated before a count of this item that has since been
   * posted: the count already saw the goods gone, so the book now has them
   * gone twice (S19). A manager decides whether to correct it.
   */
  late: boolean;
  /**
   * The recipe a made-to-order item was made by; null for counted stock,
   * and for an item that has no recipe yet.
   */
  recipeVersionId: null | string;
  /** More was taken than the batches on record held. */
  short: boolean;
}

/** Whether a posted stocktake counted this item after the moment given. */
const countedSince = async (
  tx: Tx,
  about: Pick<Movement, "branchId" | "businessId" | "occurredAt" | "variantId">,
): Promise<boolean> =>
  (await tx.stocktakeLine.count({
    where: {
      businessId: about.businessId,
      countedAt: { gt: about.occurredAt },
      stocktake: { branchId: about.branchId, status: "POSTED" },
      variantId: about.variantId,
    },
  })) > 0;

/** Today's date in Ghana, which keeps UTC: what a batch's last day is compared with. */
const dayOf = (at: Date): Date =>
  new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));

/**
 * Takes sold goods out of stock (design 7.6). For a product that tracks
 * batches, the goods come from stock received before batches were kept,
 * then from the batch that expires first, and so on: one movement a batch
 * (S16). When nothing unexpired is left, expired stock is taken and said
 * so; when the batches hold less than was sold, the rest leaves with no
 * batch and is said so. A sale is never refused for stock (A11): the phone
 * may have sold it hours ago.
 *
 * `movement.quantity` is what was sold, positive.
 */
export async function sellStock(
  tx: Tx,
  movement: Omit<Movement, "batchId" | "unitCost">,
): Promise<Sold> {
  const { branchId, businessId, quantity, variantId } = movement;
  if (quantity <= 0n) throw new Error("a sale takes a positive quantity");
  const late = await countedSince(tx, movement);
  const variant = await tx.variant.findFirst({
    select: { product: { select: { tracksBatches: true } } },
    where: { businessId, id: variantId },
  });
  if (!variant?.product.tracksBatches) {
    const moved = await moveStock(tx, { ...movement, quantity: 0n - quantity });
    return {
      ...moved,
      allocations: [{ batchId: null, movementId: moved.movementId, quantity }],
      expired: false,
      ingredientShort: false,
      late,
      recipeVersionId: null,
      short: false,
    };
  }

  // The branch's position is locked first, as every movement locks it, so
  // two sales of the same goods allocate one after the other.
  await tx.$executeRaw`
    INSERT INTO stock_position (business_id, branch_id, variant_id)
    VALUES (${businessId}::uuid, ${branchId}::uuid, ${variantId}::uuid)
    ON CONFLICT DO NOTHING`;
  const [position] = await tx.$queryRaw<{ on_hand: bigint }[]>`
    SELECT on_hand FROM stock_position
    WHERE business_id = ${businessId}::uuid AND branch_id = ${branchId}::uuid
      AND variant_id = ${variantId}::uuid
    FOR UPDATE`;
  const batches = await tx.stockBatchPosition.findMany({
    orderBy: [{ batch: { expiresOn: "asc" } }, { batchId: "asc" }],
    select: {
      batch: { select: { expiresOn: true } },
      batchId: true,
      onHand: true,
    },
    where: { branchId, businessId, onHand: { gt: 0n }, variantId },
  });
  const today = dayOf(movement.occurredAt);
  const good = (batch: (typeof batches)[number]) =>
    batch.batch.expiresOn === null || batch.batch.expiresOn >= today;
  // Goods that do not expire wait behind those that do.
  const fefo = [
    ...batches.filter((one) => good(one) && one.batch.expiresOn !== null),
    ...batches.filter((one) => one.batch.expiresOn === null),
  ];
  const stale = batches.filter((one) => !good(one));
  const inBatches = batches.reduce((sum, one) => sum + one.onHand, 0n);
  // On hand with no batch on record: received before batches were kept.
  const loose = (position?.on_hand ?? 0n) - inBatches;

  const takes: { batchId: null | string; quantity: bigint }[] = [];
  let left = quantity;
  const take = (batchId: null | string, held: bigint) => {
    const taken = held < left ? held : left;
    if (taken <= 0n) return;
    takes.push({ batchId, quantity: taken });
    left -= taken;
  };
  take(null, loose);
  for (const batch of fefo) take(batch.batchId, batch.onHand);
  const beforeStale = left;
  for (const batch of stale) take(batch.batchId, batch.onHand);
  const expired = left < beforeStale;
  const short = left > 0n;
  if (short) {
    // The rest joins what already leaves with no batch.
    const first = takes.find((one) => one.batchId === null);
    if (first) first.quantity += left;
    else takes.push({ batchId: null, quantity: left });
  }

  const allocations: Allocation[] = [];
  let last: Moved | undefined;
  for (const one of takes) {
    last = await moveStock(tx, {
      ...movement,
      batchId: one.batchId,
      quantity: 0n - one.quantity,
    });
    allocations.push({ ...one, movementId: last.movementId });
  }
  if (!last) throw new Error("a sale that took nothing");
  for (const kind of [
    ...(expired ? (["EXPIRED_STOCK_SOLD"] as const) : []),
    ...(short ? (["BATCH_SHORT"] as const) : []),
  ])
    await tx.stockException.create({
      data: {
        branchId,
        businessId,
        detail: {
          quantity: quantity.toString(),
          sourceId: movement.sourceId,
          sourceType: movement.sourceType,
        },
        id: newId(),
        kind,
        variantId,
      },
    });
  return {
    ...last,
    allocations,
    expired,
    ingredientShort: false,
    late,
    recipeVersionId: null,
    short,
  };
}

/** A recipe as a sale uses it: its ingredients, and what one of the item costs to make. */
export interface RecipeInForce {
  /** Thousandths of each ingredient's base unit one of the item takes. */
  components: { quantity: bigint; variantId: string }[];
  /** The sum of the ingredients at the branch's average costs; null with none on record. */
  cost: bigint | null;
  versionId: string;
}

/**
 * The recipe a made-to-order variant is sold under (design 7.7): the
 * version named, or the one in force, which is the latest. Null while it
 * has none. An ingredient that is no longer counted stock uses nothing up.
 */
export async function recipeInForce(
  tx: Tx,
  about: { branchId: string; businessId: string; variantId: string },
  versionId?: null | string,
): Promise<null | RecipeInForce> {
  const { branchId, businessId, variantId } = about;
  const version = await tx.recipeVersion.findFirst({
    orderBy: { number: "desc" },
    select: {
      components: {
        orderBy: { variantId: "asc" },
        select: {
          quantity: true,
          variant: { select: { product: { select: { kind: true } } } },
          variantId: true,
        },
      },
      id: true,
    },
    where: { businessId, variantId, ...(versionId ? { id: versionId } : {}) },
  });
  if (!version) return null;
  const components = version.components.filter(
    (one) => one.variant.product.kind === "STOCKED",
  );
  const positions = await tx.stockPosition.findMany({
    select: { averageCost: true, variantId: true },
    where: {
      branchId,
      businessId,
      variantId: { in: components.map((one) => one.variantId) },
    },
  });
  return {
    components: components.map((one) => ({
      quantity: one.quantity,
      variantId: one.variantId,
    })),
    cost: recipeCost(
      components.map((one) => ({
        quantity: one.quantity,
        unitCost:
          positions.find((held) => held.variantId === one.variantId)
            ?.averageCost ?? null,
      })),
    ),
    versionId: version.id,
  };
}

/** A line of a sale, as the ledger needs it to take its goods. */
export interface LineToSell {
  lineId: string;
  /** Thousandths of the base unit sold. */
  quantity: bigint;
  /** The recipe the line was already written under, for a sale completed later. */
  recipeVersionId?: null | string;
  variantId: string;
}

/**
 * Takes a sale's goods out of stock, whatever each line is (designs 7.5 to
 * 7.7). Counted stock leaves as `sellStock` takes it. A made-to-order item
 * holds no stock of its own: each ingredient of its recipe leaves instead,
 * as a RECIPE_CONSUMPTION movement against the line, earliest expiry first
 * where the ingredient keeps batches. A line of something not counted
 * moves nothing and is not in the answer.
 *
 * Every position the sale touches, ingredients included, is locked first
 * and in one order, so two sales that share goods wait for each other
 * instead of deadlocking.
 */
export async function sellLines(
  tx: Tx,
  about: Pick<
    Movement,
    "branchId" | "businessId" | "deviceId" | "occurredAt" | "sourceId"
  >,
  lines: readonly LineToSell[],
): Promise<Map<string, Sold>> {
  const { branchId, businessId } = about;
  const kinds = new Map(
    (
      await tx.variant.findMany({
        select: { id: true, product: { select: { kind: true } } },
        where: { businessId, id: { in: lines.map((line) => line.variantId) } },
      })
    ).map((variant) => [variant.id, variant.product.kind]),
  );
  const recipes = new Map<string, null | RecipeInForce>();
  for (const line of lines)
    if (kinds.get(line.variantId) === "RECIPE")
      recipes.set(
        line.lineId,
        await recipeInForce(
          tx,
          { branchId, businessId, variantId: line.variantId },
          line.recipeVersionId,
        ),
      );

  const touched = new Set<string>();
  for (const line of lines) {
    if (kinds.get(line.variantId) === "STOCKED") touched.add(line.variantId);
    for (const one of recipes.get(line.lineId)?.components ?? [])
      touched.add(one.variantId);
  }
  for (const variantId of [...touched].sort()) {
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

  const taken = new Map<string, Sold>();
  for (const line of lines) {
    const kind = kinds.get(line.variantId);
    const movement = {
      ...about,
      sourceLineId: line.lineId,
      sourceType: "sale",
    };
    if (kind === "STOCKED") {
      taken.set(
        line.lineId,
        await sellStock(tx, {
          ...movement,
          quantity: line.quantity,
          type: "SALE",
          variantId: line.variantId,
        }),
      );
      continue;
    }
    if (kind !== "RECIPE") continue;
    const recipe = recipes.get(line.lineId) ?? null;
    const sold: Sold = {
      allocations: [],
      averageCost: recipe?.cost ?? null,
      expired: false,
      ingredientShort: false,
      late: false,
      movementId: "",
      onHand: 0n,
      recipeVersionId: recipe?.versionId ?? null,
      short: false,
    };
    for (const one of recipe?.components ?? []) {
      const quantity = toBaseQuantity(
        Quantity.of(line.quantity),
        Quantity.of(one.quantity),
      );
      if (quantity <= 0n) continue;
      const used = await sellStock(tx, {
        ...movement,
        quantity,
        type: "RECIPE_CONSUMPTION",
        variantId: one.variantId,
      });
      sold.movementId = used.movementId;
      sold.expired ||= used.expired;
      sold.late ||= used.late;
      sold.short ||= used.short;
      sold.ingredientShort ||= used.onHand < 0n;
    }
    taken.set(line.lineId, sold);
  }
  return taken;
}

/**
 * The nightly check of INV-4 (design 7.5): every position against the sum
 * of its movements, across all businesses. A difference is never corrected
 * here. It raises an exception for the business and an alert for the
 * operators, once, until someone resolves it.
 */
export async function checkLedger(db: Db = opsDb): Promise<number> {
  const mismatches = await db.$queryRaw<
    {
      branch_id: string;
      business_id: string;
      moved: bigint;
      on_hand: bigint;
      variant_id: string;
    }[]
  >`
    SELECT business_id, branch_id, variant_id,
           COALESCE(MAX(on_hand), 0)::bigint AS on_hand,
           COALESCE(SUM(quantity), 0)::bigint AS moved
    FROM (
      SELECT business_id, branch_id, variant_id, on_hand, NULL::bigint AS quantity
      FROM stock_position
      UNION ALL
      SELECT business_id, branch_id, variant_id, NULL, quantity
      FROM stock_movement
    ) ledger
    GROUP BY business_id, branch_id, variant_id
    HAVING COALESCE(MAX(on_hand), 0) <> COALESCE(SUM(quantity), 0)`;
  for (const found of mismatches) {
    const where = {
      branchId: found.branch_id,
      businessId: found.business_id,
      variantId: found.variant_id,
    };
    const open = await db.stockException.count({
      where: { ...where, kind: "LEDGER_MISMATCH", resolvedAt: null },
    });
    if (open > 0) continue;
    await db.stockException.create({
      data: {
        ...where,
        detail: {
          movements: found.moved.toString(),
          onHand: found.on_hand.toString(),
        },
        id: newId(),
        kind: "LEDGER_MISMATCH",
      },
    });
    alert("stock position does not equal its movements", {
      ...where,
      movements: found.moved.toString(),
      onHand: found.on_hand.toString(),
    });
  }
  // Each batch's position against the movements of that batch at the branch.
  const batchDrift = await db.$queryRaw<
    {
      batch_id: string;
      branch_id: string;
      business_id: string;
      moved: bigint;
      on_hand: bigint;
      variant_id: string;
    }[]
  >`
    SELECT p.business_id, p.branch_id, p.batch_id, p.variant_id, p.on_hand,
           COALESCE(SUM(m.quantity), 0)::bigint AS moved
    FROM stock_batch_position p
    LEFT JOIN stock_movement m
      ON m.business_id = p.business_id AND m.branch_id = p.branch_id
     AND m.batch_id = p.batch_id
    GROUP BY p.business_id, p.branch_id, p.batch_id, p.variant_id, p.on_hand
    HAVING p.on_hand <> COALESCE(SUM(m.quantity), 0)`;
  for (const found of batchDrift) {
    const where = {
      branchId: found.branch_id,
      businessId: found.business_id,
      variantId: found.variant_id,
    };
    const open = await db.stockException.count({
      where: {
        ...where,
        detail: { equals: found.batch_id, path: ["batchId"] },
        kind: "LEDGER_MISMATCH",
        resolvedAt: null,
      },
    });
    if (open > 0) continue;
    await db.stockException.create({
      data: {
        ...where,
        detail: {
          batchId: found.batch_id,
          movements: found.moved.toString(),
          onHand: found.on_hand.toString(),
        },
        id: newId(),
        kind: "LEDGER_MISMATCH",
      },
    });
    alert("batch position does not equal its movements", {
      ...where,
      batchId: found.batch_id,
    });
  }
  // What a position says is held must be what its live holds add up to.
  const drifted = await db.$queryRaw<
    {
      branch_id: string;
      business_id: string;
      held: bigint;
      reserved: bigint;
      variant_id: string;
    }[]
  >`
    SELECT p.business_id, p.branch_id, p.variant_id, p.reserved,
           COALESCE(SUM(r.quantity), 0)::bigint AS held
    FROM stock_position p
    LEFT JOIN stock_reservation r
      ON r.business_id = p.business_id AND r.branch_id = p.branch_id
     AND r.variant_id = p.variant_id AND r.status = 'HELD'
    GROUP BY p.business_id, p.branch_id, p.variant_id, p.reserved
    HAVING p.reserved <> COALESCE(SUM(r.quantity), 0)`;
  for (const found of drifted) {
    const where = {
      branchId: found.branch_id,
      businessId: found.business_id,
      variantId: found.variant_id,
    };
    const open = await db.stockException.count({
      where: { ...where, kind: "LEDGER_MISMATCH", resolvedAt: null },
    });
    if (open > 0) continue;
    await db.stockException.create({
      data: {
        ...where,
        detail: {
          held: found.held.toString(),
          reserved: found.reserved.toString(),
        },
        id: newId(),
        kind: "LEDGER_MISMATCH",
      },
    });
    alert("stock held does not equal its live reservations", {
      ...where,
      held: found.held.toString(),
      reserved: found.reserved.toString(),
    });
  }
  return mismatches.length + batchDrift.length + drifted.length;
}

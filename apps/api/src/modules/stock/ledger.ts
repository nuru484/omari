import {
  averageAfterReceipt,
  Cost,
  isLow,
  type MovementType,
  newId,
  Quantity,
} from "@omari/core";

import { type Db, opsDb, type Tx } from "../../platform/db";
import { alert } from "../../platform/logging";
import { appendEvent } from "../../platform/outbox";

export interface Movement {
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
  await tx.stockMovement.create({
    data: {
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
  return { averageCost, onHand };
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
  return mismatches.length + drifted.length;
}

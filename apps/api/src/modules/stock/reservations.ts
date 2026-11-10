import { AppError, newId } from "@omari/core";

import type { Tx } from "../../platform/db";

/*
 * Stock held for a digital sale while the customer pays (design 7.5, 7.9).
 * On hand does not move until the payment is confirmed; what is held only
 * keeps another digital sale from promising the same goods. A hold ends
 * once: converted when the sale completes, or released when it expires or
 * is cancelled. Callers hold several variants in id order, like every
 * movement, so two sales of the same goods wait for each other.
 */

export interface Hold {
  branchId: string;
  businessId: string;
  /** Thousandths of the base unit. */
  quantity: bigint;
  saleId: string;
  saleLineId: string;
  variantId: string;
}

/**
 * Holds stock for one line of a sale. The position's row is locked first,
 * so of fifty sales asking for the last unit at once, one gets it (S15).
 * Without `allowShort`, a line that asks for more than is free is refused
 * with INSUFFICIENT_STOCK; with it, the hold is taken anyway and the
 * caller is told the book was short. Returns what a unit costs on average
 * now, for the line's cost snapshot.
 */
export async function holdStock(
  tx: Tx,
  hold: Hold,
  allowShort: boolean,
): Promise<{ averageCost: bigint | null; short: boolean }> {
  const { branchId, businessId, quantity, variantId } = hold;
  await tx.$executeRaw`
    INSERT INTO stock_position (business_id, branch_id, variant_id)
    VALUES (${businessId}::uuid, ${branchId}::uuid, ${variantId}::uuid)
    ON CONFLICT DO NOTHING`;
  const [position] = await tx.$queryRaw<
    { average_cost: bigint | null; on_hand: bigint; reserved: bigint }[]
  >`
    SELECT on_hand, reserved, average_cost FROM stock_position
    WHERE business_id = ${businessId}::uuid AND branch_id = ${branchId}::uuid
      AND variant_id = ${variantId}::uuid
    FOR UPDATE`;
  if (!position) throw new Error("stock position vanished under its lock");
  const short = position.on_hand - position.reserved < quantity;
  if (short && !allowShort)
    throw new AppError("INSUFFICIENT_STOCK", `variant ${variantId}`);
  await tx.stockPosition.update({
    data: { reserved: { increment: quantity } },
    where: {
      businessId_branchId_variantId: { branchId, businessId, variantId },
    },
  });
  await tx.stockReservation.create({
    data: {
      branchId,
      businessId,
      id: newId(),
      quantity,
      saleId: hold.saleId,
      saleLineId: hold.saleLineId,
      variantId,
    },
  });
  return { averageCost: position.average_cost, short };
}

/**
 * Ends every hold a sale still has, and frees what they held. `to` says
 * how: CONVERTED when the sale completes (the caller then writes the
 * movements), RELEASED when it expires or is cancelled. Returns how many
 * were ended; a sale whose holds have ended has none left, so ending twice
 * frees nothing twice.
 */
export async function endHolds(
  tx: Tx,
  businessId: string,
  saleId: string,
  to: "CONVERTED" | "RELEASED",
  now: Date = new Date(),
): Promise<number> {
  const held = await tx.stockReservation.findMany({
    orderBy: { variantId: "asc" },
    select: { branchId: true, id: true, quantity: true, variantId: true },
    where: { businessId, saleId, status: "HELD" },
  });
  for (const hold of held) {
    const { branchId, variantId } = hold;
    // The position first, in variant order, then the hold itself: only one
    // of two callers finds it still held.
    await tx.$queryRaw`
      SELECT 1 FROM stock_position
      WHERE business_id = ${businessId}::uuid AND branch_id = ${branchId}::uuid
        AND variant_id = ${variantId}::uuid
      FOR UPDATE`;
    const ended = await tx.stockReservation.updateMany({
      data: { endedAt: now, status: to },
      where: { businessId, id: hold.id, status: "HELD" },
    });
    if (ended.count !== 1) continue;
    await tx.stockPosition.update({
      data: { reserved: { decrement: hold.quantity } },
      where: {
        businessId_branchId_variantId: { branchId, businessId, variantId },
      },
    });
  }
  return held.length;
}

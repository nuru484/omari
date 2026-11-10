import type { Tx } from "../../platform/db";

import { moveStock } from "../stock";

/**
 * Takes a completed sale's lines out of stock through the ledger: one
 * movement a line, and the position with it. A sale is never refused for stock; returns whether any
 * position went below zero, for the caller to flag. The movement's unique
 * source key means a sale processed twice cannot deduct twice (INV-5).
 */
export async function deductStock(
  tx: Tx,
  scope: { branchId: string; businessId: string; deviceId: string },
  saleId: string,
  saleLines: readonly { id: string; quantity: bigint; variantId: string }[],
  occurredAt: Date,
): Promise<boolean> {
  const { branchId, businessId, deviceId } = scope;
  let negative = false;
  // Positions are taken in one order by every sale, so two sales of the same
  // goods wait for each other instead of deadlocking.
  const lines = [...saleLines].sort((a, b) =>
    a.variantId.localeCompare(b.variantId),
  );
  for (const line of lines) {
    const moved = await moveStock(tx, {
      branchId,
      businessId,
      deviceId,
      occurredAt,
      quantity: 0n - line.quantity,
      sourceId: saleId,
      sourceLineId: line.id,
      sourceType: "sale",
      type: "SALE",
      variantId: line.variantId,
    });
    if (moved.onHand < 0n) negative = true;
  }
  return negative;
}

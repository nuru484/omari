import type { Tx } from "../../platform/db";
import { writeAudit } from "../../platform/audit";
import { appendEvent } from "../../platform/outbox";
import { deductStock } from "./stock";

/**
 * Completes a sale whose digital payment a provider confirmed, inside the
 * caller's transaction: stock is deducted and the tender confirmed, once
 * (INV-5). Returns false, changing nothing, when the sale is not waiting
 * for payment any more or its time ran out: money that arrives late is for
 * a person to resolve, never completed by itself (INV-13).
 */
export async function completeDigitalSale(
  tx: Tx,
  saleId: string,
  now: Date = new Date(),
): Promise<boolean> {
  // Takes the row lock: of two confirmations, the second waits here and
  // then finds the sale completed.
  const claimed = await tx.sale.updateMany({
    data: { version: { increment: 1 } },
    where: { expiresAt: { gt: now }, id: saleId, status: "AWAITING_PAYMENT" },
  });
  if (claimed.count === 0) return false;

  const sale = await tx.sale.findFirstOrThrow({
    select: {
      branchId: true,
      businessId: true,
      deviceId: true,
      lines: { select: { id: true, quantity: true, variantId: true } },
      number: true,
      total: true,
    },
    where: { id: saleId },
  });
  const negative = await deductStock(tx, sale, saleId, sale.lines, now);
  await tx.sale.updateMany({
    data: {
      completedAt: now,
      flags: negative ? ["NEGATIVE_STOCK"] : [],
      status: "COMPLETED",
    },
    where: { id: saleId },
  });
  await tx.saleTender.updateMany({
    data: { status: "CONFIRMED" },
    where: { saleId, status: "PENDING" },
  });

  await writeAudit(tx, {
    action: "sale.completed",
    actor: { id: null, type: "SYSTEM" },
    after: { number: sale.number, total: sale.total.toString() },
    realm: "SYSTEM",
    resource: { id: saleId, type: "sale" },
  });
  await appendEvent(
    tx,
    {
      aggregateId: saleId,
      aggregateType: "sale",
      payload: {
        branchId: sale.branchId,
        number: sale.number,
        total: sale.total.toString(),
      },
      type: "sale.completed",
    },
    now,
  );
  return true;
}

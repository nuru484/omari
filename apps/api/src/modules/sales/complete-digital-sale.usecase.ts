import { newId, newToken } from "@omari/core";

import type { Tx } from "../../platform/db";

import { writeAudit } from "../../platform/audit";
import { appendEvent } from "../../platform/outbox";
import { endHolds, moveStock } from "../stock";

/**
 * Completes a sale whose digital payment a provider confirmed, inside the
 * caller's transaction, once (INV-5): its holds become movements, every
 * tender on it stands, credit is charged to the customer, and the sale
 * gets its receipt. Returns false, changing nothing, when the sale is not
 * waiting for payment any more or its time ran out: money that arrives
 * late is for a person to resolve, never completed by itself (INV-13).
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
      customerId: true,
      deviceId: true,
      flags: true,
      lines: {
        select: {
          id: true,
          quantity: true,
          variant: { select: { product: { select: { kind: true } } } },
          variantId: true,
        },
      },
      number: true,
      tenders: { select: { amount: true, method: true } },
      total: true,
    },
    where: { id: saleId },
  });
  const { branchId, businessId } = sale;

  // What was held leaves the shelf now. A sale never refused for stock:
  // one let through short takes the position below zero, and is flagged.
  await endHolds(tx, businessId, saleId, "CONVERTED", now);
  let negative = false;
  const counted = sale.lines
    .filter((line) => line.variant.product.kind === "STOCKED")
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
  for (const line of counted) {
    const moved = await moveStock(tx, {
      branchId,
      businessId,
      ...(sale.deviceId ? { deviceId: sale.deviceId } : {}),
      occurredAt: now,
      quantity: 0n - line.quantity,
      sourceId: saleId,
      sourceLineId: line.id,
      sourceType: "sale",
      type: "SALE",
      variantId: line.variantId,
    });
    if (moved.onHand < 0n) negative = true;
  }

  await tx.sale.updateMany({
    data: {
      completedAt: now,
      flags: negative
        ? [...new Set([...sale.flags, "NEGATIVE_STOCK"])].sort()
        : sale.flags,
      status: "COMPLETED",
    },
    where: { id: saleId },
  });
  await tx.saleTender.updateMany({
    data: { status: "CONFIRMED" },
    where: { saleId, status: "PENDING" },
  });

  const credit = sale.tenders
    .filter((tender) => tender.method === "CREDIT")
    .reduce((sum, tender) => sum + tender.amount, 0n);
  if (credit > 0n && sale.customerId) {
    await tx.creditEntry.create({
      data: {
        amount: credit,
        businessId,
        customerId: sale.customerId,
        id: newId(),
        occurredAt: now,
        saleId,
        type: "CHARGE",
      },
    });
    await tx.customer.update({
      data: { balance: { increment: credit } },
      where: { businessId_id: { businessId, id: sale.customerId } },
    });
  }
  // The page a customer can open for the sale, by a token of its own.
  await tx.receipt.createMany({
    data: [{ businessId, saleId, token: newToken() }],
    skipDuplicates: true,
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
        branchId,
        number: sale.number,
        total: sale.total.toString(),
      },
      type: "sale.completed",
    },
    now,
  );
  return true;
}

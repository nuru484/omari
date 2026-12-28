import { newId } from "@omari/core";

import type { Tx } from "../../platform/db";

import { writeAudit } from "../../platform/audit";
import { appendEvent } from "../../platform/outbox";
import { customerFromPayer, overLimit } from "../customers";
import { endHolds, sellLines } from "../stock";
import { batchFlags, keepAllocations } from "./batches";
import { issueReceipt } from "./receipt";

/** An invoice paid from its own page is that sale from now on, unless it was paid another way first. */
export const soldByInvoice = (tx: Tx, businessId: string, saleId: string) =>
  tx.invoice.updateMany({
    data: { saleId, updatedAt: new Date() },
    where: { businessId, paySaleId: saleId, saleId: null, status: "SENT" },
  });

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
  /** The number that paid, E.164: the sale's customer when it names none. */
  payer?: string,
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
          recipeVersionId: true,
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
  const flags = new Set(sale.flags);
  const taken = await sellLines(
    tx,
    {
      branchId,
      businessId,
      ...(sale.deviceId ? { deviceId: sale.deviceId } : {}),
      occurredAt: now,
      sourceId: saleId,
    },
    // A made-to-order line is made by the recipe it was written under.
    sale.lines.map((line) => ({
      lineId: line.id,
      quantity: line.quantity,
      recipeVersionId: line.recipeVersionId,
      variantId: line.variantId,
    })),
  );
  for (const moved of taken.values())
    for (const flag of batchFlags(moved)) flags.add(flag);
  await keepAllocations(tx, businessId, taken);

  const credit = sale.tenders
    .filter((tender) => tender.method === "CREDIT")
    .reduce((sum, tender) => sum + tender.amount, 0n);
  // Over the limit the shop set is said on the sale, never refused here:
  // the customer has already paid the rest.
  if (
    sale.customerId &&
    credit > 0n &&
    (await overLimit(tx, businessId, sale.customerId, credit))
  )
    flags.add("CREDIT_OVER_LIMIT");
  // Someone who pays by mobile money is known by the number they paid
  // from (design 7.17): a sale that named no customer takes that one.
  const customerId =
    sale.customerId ??
    (payer ? await customerFromPayer(tx, businessId, payer) : null);
  await tx.sale.updateMany({
    data: {
      completedAt: now,
      ...(customerId && !sale.customerId ? { customerId } : {}),
      flags: [...flags].sort(),
      status: "COMPLETED",
    },
    where: { id: saleId },
  });
  await tx.saleTender.updateMany({
    data: { status: "CONFIRMED" },
    where: { saleId, status: "PENDING" },
  });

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
  await soldByInvoice(tx, businessId, saleId);
  // The page a customer can open for the sale, texted to them where due.
  await issueReceipt(tx, { businessId, saleId });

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

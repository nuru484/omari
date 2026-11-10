import { AppError, newId, newToken } from "@omari/core";

import type { Tx } from "../../platform/db";

import { writeAudit } from "../../platform/audit";
import { appendEvent } from "../../platform/outbox";
import { sellStock, type Sold } from "../stock";
import { batchFlags, keepAllocations } from "./batches";

/**
 * Whether an expired sale can still be completed by a payment that came
 * late: only when mobile money was to pay all of it. Where part was paid
 * at the counter, that cash went back to the customer when the sale ran
 * out, and what is left is no longer the sale that was rung up.
 */
export async function lateSaleCanComplete(
  tx: Tx,
  saleId: string,
): Promise<boolean> {
  const sale = await tx.sale.findFirst({
    select: {
      status: true,
      tenders: { select: { method: true } },
    },
    where: { id: saleId },
  });
  return (
    sale?.status === "EXPIRED" &&
    sale.tenders.length > 0 &&
    sale.tenders.every(
      (tender) => tender.method === "QR" || tender.method === "USSD",
    )
  );
}

/**
 * Completes a sale that had expired, with a payment a provider confirmed
 * after its time ran out (design 4.6, scenario S5): the one way out of
 * EXPIRED, taken only by a person resolving the late payment. Stock leaves
 * now, and may go below zero, since its hold was released when the sale
 * expired. The tender that was abandoned stays abandoned: the payment
 * stands as a tender of its own, named by the payment's reference.
 *
 * Throws CONFLICT when the sale is not one that can be completed so.
 */
export async function completeLateSale(
  tx: Tx,
  saleId: string,
  payment: { amount: bigint; method: "QR" | "USSD"; reference: string },
  by: { personId: string; via: "APP" | "WEB" },
  now: Date = new Date(),
): Promise<void> {
  // Takes the row lock: of two people choosing at once, one completes it.
  // Read, not written: an expired sale's row takes one change only, to
  // COMPLETED, and that comes below.
  await tx.$queryRaw`SELECT id FROM sale WHERE id = ${saleId}::uuid FOR UPDATE`;
  if (!(await lateSaleCanComplete(tx, saleId)))
    throw new AppError("CONFLICT", "the sale cannot be completed late");
  const sale = await tx.sale.findFirstOrThrow({
    select: {
      branchId: true,
      businessId: true,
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
      total: true,
    },
    where: { id: saleId },
  });
  const { branchId, businessId } = sale;
  // INV-12: only the sale's own amount completes it.
  if (payment.amount !== sale.total)
    throw new AppError("AMOUNT_MISMATCH", "the payment is not the sale's");

  const flags = new Set(sale.flags);
  const taken = new Map<string, Sold>();
  const counted = sale.lines
    .filter((line) => line.variant.product.kind === "STOCKED")
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
  for (const line of counted) {
    const moved = await sellStock(tx, {
      branchId,
      businessId,
      ...(sale.deviceId ? { deviceId: sale.deviceId } : {}),
      occurredAt: now,
      quantity: line.quantity,
      sourceId: saleId,
      sourceLineId: line.id,
      sourceType: "sale",
      type: "SALE",
      variantId: line.variantId,
    });
    taken.set(line.id, moved);
    if (moved.onHand < 0n) flags.add("NEGATIVE_STOCK");
    for (const flag of batchFlags(moved)) flags.add(flag);
  }
  await keepAllocations(tx, businessId, taken);
  await tx.sale.updateMany({
    data: {
      completedAt: now,
      flags: [...flags].sort(),
      status: "COMPLETED",
    },
    where: { id: saleId },
  });
  await tx.saleTender.create({
    data: {
      amount: payment.amount,
      businessId,
      evidenceClass: "PROVIDER_VERIFIED",
      id: newId(),
      method: payment.method,
      reference: payment.reference,
      saleId,
      status: "CONFIRMED",
    },
  });
  await tx.receipt.createMany({
    data: [{ businessId, saleId, token: newToken() }],
    skipDuplicates: true,
  });
  await writeAudit(tx, {
    action: "sale.completed_late",
    actor: { id: by.personId, type: "PERSON" },
    after: { number: sale.number, total: sale.total.toString() },
    before: { status: "EXPIRED" },
    realm: by.via,
    resource: { id: saleId, type: "sale" },
  });
  await appendEvent(
    tx,
    {
      aggregateId: saleId,
      aggregateType: "sale",
      payload: { branchId, number: sale.number, total: sale.total.toString() },
      type: "sale.completed",
    },
    now,
  );
}

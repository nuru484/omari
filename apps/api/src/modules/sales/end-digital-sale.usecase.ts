import { AppError } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { type Tx, withTenant } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { endHolds } from "../stock";
import type { SellingPlace } from "./seller";

/**
 * Ends a sale that was never paid, inside the caller's transaction: its
 * stock is free again, and every tender on it is abandoned, so whatever the
 * cashier was handed goes back to the customer (design 7.9). Returns false,
 * changing nothing, when the sale is no longer waiting: one that was
 * completed a moment ago stays completed.
 */
export async function endUnpaidSale(
  tx: Tx,
  saleId: string,
  to: "CANCELLED" | "EXPIRED",
  by: { deviceId?: string; personId: null | string },
  now: Date = new Date(),
): Promise<boolean> {
  const ended = await tx.sale.updateMany({
    data: { status: to, version: { increment: 1 } },
    where: { id: saleId, status: "AWAITING_PAYMENT" },
  });
  if (ended.count === 0) return false;
  const sale = await tx.sale.findFirstOrThrow({
    select: { branchId: true, businessId: true, number: true },
    where: { id: saleId },
  });
  await endHolds(tx, sale.businessId, saleId, "RELEASED", now);
  await tx.saleTender.updateMany({
    data: { status: "ABANDONED" },
    where: { saleId, status: "PENDING" },
  });
  const type = to === "EXPIRED" ? "sale.expired" : "sale.cancelled";
  await writeAudit(tx, {
    action: type,
    actor: by.personId
      ? { id: by.personId, type: "PERSON" }
      : { id: null, type: "SYSTEM" },
    after: { status: to },
    before: { status: "AWAITING_PAYMENT" },
    ...(by.deviceId ? { deviceId: by.deviceId } : {}),
    realm: by.personId ? (by.deviceId ? "APP" : "WEB") : "SYSTEM",
    resource: { id: saleId, type: "sale" },
  });
  await appendEvent(tx, {
    aggregateId: saleId,
    aggregateType: "sale",
    payload: { branchId: sale.branchId, number: sale.number, saleId },
    type,
  });
  return true;
}

/**
 * The cashier cancels a sale that is waiting to be paid. While a payment
 * is in progress it cannot be cancelled: the customer may be approving it
 * this second, and money for a cancelled sale has nowhere to go. The
 * cashier waits for the payment to end, one way or the other (design 7.9).
 */
export const cancelDigitalSale = (
  device: SellingPlace,
  saleId: string,
): Promise<void> =>
  withTenant(device.businessId, async (tx) => {
    const sale = await tx.sale.findFirst({
      select: { status: true },
      where: { branchId: device.branchId, id: saleId },
    });
    if (!sale) throw new AppError("NOT_FOUND", `sale ${saleId}`);
    // Read here and not through the payments module, which depends on this one.
    const live = await tx.paymentAttempt.count({
      where: {
        status: { in: ["CREATED", "PENDING", "UNKNOWN"] },
        tender: { saleId },
      },
    });
    if (live > 0) throw new AppError("ATTEMPT_IN_PROGRESS", `sale ${saleId}`);
    const cancelled = await endUnpaidSale(tx, saleId, "CANCELLED", {
      ...(device.deviceId ? { deviceId: device.deviceId } : {}),
      personId: device.personId,
    });
    if (!cancelled && sale.status !== "CANCELLED")
      throw new AppError(
        "SALE_NOT_PAYABLE",
        `sale ${saleId} is ${sale.status}`,
      );
  });

/**
 * A payment has started: the sale now waits for it as long as a sale may
 * wait at all, instead of expiring under the customer's thumb (design 7.9).
 */
export async function waitForPayment(tx: Tx, saleId: string): Promise<void> {
  const sale = await tx.sale.findFirst({
    select: { expiresAt: true, hardExpiresAt: true },
    where: { id: saleId, status: "AWAITING_PAYMENT" },
  });
  if (
    sale?.hardExpiresAt &&
    sale.expiresAt &&
    sale.hardExpiresAt > sale.expiresAt
  )
    await tx.sale.updateMany({
      data: { expiresAt: sale.hardExpiresAt },
      where: { id: saleId, status: "AWAITING_PAYMENT" },
    });
}

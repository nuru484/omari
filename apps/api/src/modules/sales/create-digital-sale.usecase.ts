import {
  AppError,
  checkSaleRecord,
  type DigitalSale,
  newToken,
} from "@omari/core";

import type { DeviceContext } from "../devices";
import { writeAudit } from "../../platform/audit";
import { isUniqueViolation, withTenant } from "../../platform/db";
import { businessDate } from "./domain/business-date";
import { sellerOf } from "./seller";

/** How long a customer has to start paying (design 7.10). */
const PAYMENT_WINDOW_MS = 15 * 60_000;

export interface CreatedDigitalSale {
  expiresAt: string;
  /** What the QR carries. */
  payToken: string;
  saleId: string;
}

/**
 * Creates a sale that waits for the customer to pay by mobile money. Nothing
 * is deducted and nothing counts as revenue until a provider confirms the
 * payment. The phone made the sale's id, so a retry gets the same sale and
 * the same token back.
 *
 * ponytail: no stock is held for the sale and nothing sweeps expired sales
 * yet (build plan 4.4). Past its time an unpaid sale can be neither paid
 * nor completed, which is all the skeleton needs.
 */
export async function createDigitalSale(
  device: DeviceContext,
  record: DigitalSale,
  now: Date = new Date(),
): Promise<CreatedDigitalSale> {
  const { branchId, businessId, deviceId } = device;
  const mismatch = checkSaleRecord(record);
  if (mismatch) throw new AppError(mismatch, `sale ${record.saleId}`);

  try {
    return await withTenant(businessId, async (tx) => {
      const existing = await tx.sale.findFirst({
        select: { deviceId: true, expiresAt: true, payToken: true },
        where: { id: record.saleId },
      });
      if (existing) {
        if (
          existing.deviceId !== deviceId ||
          !existing.payToken ||
          !existing.expiresAt
        )
          throw new AppError("CONFLICT", `sale ${record.saleId} exists`);
        return {
          expiresAt: existing.expiresAt.toISOString(),
          payToken: existing.payToken,
          saleId: record.saleId,
        };
      }

      // No wallet in use, no digital sale: there is nowhere for the money
      // to go (design 7.12). Cash still works.
      const wallet = await tx.settlementAccount.count({
        where: { businessId, status: "ACTIVE" },
      });
      if (wallet === 0)
        throw new AppError(
          "NO_ACTIVE_SETTLEMENT_ACCOUNT",
          `sale ${record.saleId}`,
        );

      const variantIds = [...new Set(record.lines.map((l) => l.variantId))];
      const known = await tx.variant.count({
        where: { id: { in: variantIds } },
      });
      if (known !== variantIds.length)
        throw new AppError("NOT_FOUND", `a variant of sale ${record.saleId}`);

      const seller = await sellerOf(tx, device, record.staffId);
      const payToken = newToken();
      const expiresAt = new Date(now.getTime() + PAYMENT_WINDOW_MS);
      await tx.sale.create({
        data: {
          branchId,
          createdBy: seller.membershipId,
          businessDate: businessDate(now),
          businessId,
          deviceId,
          expiresAt,
          id: record.saleId,
          kind: "BASKET",
          number: record.number,
          occurredAt: now,
          payToken,
          status: "AWAITING_PAYMENT",
          total: record.total,
        },
      });
      await tx.saleLine.createMany({
        data: record.lines.map((line) => ({
          businessId,
          // ponytail: sold by the base unit until digital sales take the
          // version 2 record with selling units (build plan 4.2).
          count: line.quantity,
          id: line.id,
          lineTotal: line.lineTotal,
          nameSnapshot: line.name,
          quantity: line.quantity,
          saleId: record.saleId,
          unitPrice: line.unitPrice,
          variantId: line.variantId,
        })),
      });
      // The evidence class is set here and never changes (INV-9): only a
      // provider can confirm this tender.
      await tx.saleTender.createMany({
        data: record.tenders.map((tender) => ({
          amount: tender.amount,
          businessId,
          evidenceClass: "PROVIDER_VERIFIED" as const,
          id: tender.id,
          method: tender.method,
          saleId: record.saleId,
          status: "PENDING" as const,
        })),
      });
      await writeAudit(tx, {
        action: "sale.created",
        actor: { id: seller.personId, type: "PERSON" },
        after: { number: record.number, total: record.total.toString() },
        deviceId,
        realm: "APP",
        resource: { id: record.saleId, type: "sale" },
      });
      return {
        expiresAt: expiresAt.toISOString(),
        payToken,
        saleId: record.saleId,
      };
    });
  } catch (error) {
    // The sale number is taken, or the same request is racing itself.
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", `sale ${record.saleId} or its number`);
    throw error;
  }
}

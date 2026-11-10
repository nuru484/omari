import { AppError, checkSaleRecord, newId, type SaleRecord } from "@omari/core";

import type { DeviceContext } from "../devices";
import { writeAudit } from "../../platform/audit";
import type { Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { businessDate } from "./domain/business-date";

/** The sale is already on the server: a retry, or the same sale under another operation. */
export class SaleAlreadyRecorded extends Error {}

/** How far ahead of the server a phone's clock may run before the sale is flagged. */
const CLOCK_AHEAD_MS = 5 * 60_000;

/**
 * Records a sale the phone completed at the counter, inside the caller's
 * transaction. The phone asserts what happened: the price it charged stands.
 * The server decides what it means: it checks the numbers agree, deducts
 * stock without ever refusing the sale for it, and flags what a person
 * should look at.
 */
export async function recordSale(
  tx: Tx,
  device: DeviceContext,
  record: SaleRecord,
  occurredAt: Date,
): Promise<void> {
  const { branchId, businessId, deviceId } = device;
  const mismatch = checkSaleRecord(record);
  if (mismatch) throw new AppError(mismatch, `sale ${record.saleId}`);

  const existing = await tx.sale.findFirst({
    select: { id: true },
    where: { id: record.saleId },
  });
  if (existing) throw new SaleAlreadyRecorded();

  const variantIds = [...new Set(record.lines.map((line) => line.variantId))];
  const known = await tx.variant.count({ where: { id: { in: variantIds } } });
  if (known !== variantIds.length)
    throw new AppError("NOT_FOUND", `a variant of sale ${record.saleId}`);

  const flags = new Set<string>();
  if (occurredAt.getTime() > Date.now() + CLOCK_AHEAD_MS)
    flags.add("CLOCK_AHEAD");

  // Positions are taken in one order by every sale, so two sales of the same
  // goods wait for each other instead of deadlocking.
  const lines = [...record.lines].sort((a, b) =>
    a.variantId.localeCompare(b.variantId),
  );
  for (const line of lines) {
    await tx.stockMovement.create({
      data: {
        branchId,
        businessId,
        deviceId,
        id: newId(),
        occurredAt,
        quantity: 0n - line.quantity,
        sourceId: record.saleId,
        sourceLineId: line.id,
        sourceType: "sale",
        type: "SALE",
        variantId: line.variantId,
      },
    });
    const position = await tx.stockPosition.upsert({
      create: {
        branchId,
        businessId,
        onHand: 0n - line.quantity,
        variantId: line.variantId,
      },
      update: { onHand: { decrement: line.quantity }, updatedAt: new Date() },
      where: {
        businessId_branchId_variantId: {
          branchId,
          businessId,
          variantId: line.variantId,
        },
      },
    });
    if (position.onHand < 0n) flags.add("NEGATIVE_STOCK");
  }

  await tx.sale.create({
    data: {
      branchId,
      businessDate: businessDate(occurredAt),
      businessId,
      completedAt: new Date(),
      deviceId,
      flags: [...flags],
      id: record.saleId,
      kind: "BASKET",
      number: record.number,
      occurredAt,
      status: "COMPLETED",
      total: record.total,
    },
  });
  await tx.saleLine.createMany({
    data: record.lines.map((line) => ({
      businessId,
      id: line.id,
      lineTotal: line.lineTotal,
      nameSnapshot: line.name,
      quantity: line.quantity,
      saleId: record.saleId,
      unitPrice: line.unitPrice,
      variantId: line.variantId,
    })),
  });
  await tx.saleTender.createMany({
    data: record.tenders.map((tender) => ({
      amount: tender.amount,
      businessId,
      evidenceClass: "MERCHANT_REPORTED" as const,
      id: tender.id,
      method: tender.method,
      saleId: record.saleId,
      status: "CONFIRMED" as const,
    })),
  });

  await writeAudit(tx, {
    action: "sale.recorded",
    // ponytail: the staff member arrives with staff and PINs (Phase 1); until
    // then the phone is all that is known.
    actor: { id: null, type: "PERSON" },
    after: {
      flags: [...flags],
      number: record.number,
      total: record.total.toString(),
    },
    deviceId,
    realm: "APP",
    resource: { id: record.saleId, type: "sale" },
  });
  await appendEvent(
    tx,
    {
      aggregateId: record.saleId,
      aggregateType: "sale",
      payload: {
        branchId,
        number: record.number,
        total: record.total.toString(),
      },
      type: "sale.completed",
    },
    occurredAt,
  );
}

import {
  AppError,
  checkSaleRecord2,
  discountNeedsApproval,
  evidenceOf,
  firstTenderStatus,
  lineAmounts,
  newId,
  newToken,
  type SaleRecord,
  type SaleRecord2,
  upgradeSaleRecord,
} from "@omari/core";

import type { DeviceContext } from "../devices";

import { writeAudit } from "../../platform/audit";
import { type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { resolveCustomer } from "../customers";
import { sellStock, type Sold } from "../stock";
import { batchFlags, keepAllocations } from "./batches";
import { businessDate } from "./domain/business-date";
import { sellerOf } from "./seller";

/** The sale is already on the server: a retry, or the same sale under another operation. */
export class SaleAlreadyRecorded extends Error {}

/** How far ahead of the server a phone's clock may run before the sale is flagged (design 6.7). */
const CLOCK_AHEAD_MS = 10 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * Whether a manager approved this sale's discounts (design 6.4). The
 * approval was given by PIN to this seller a moment before, and serves one
 * sale. Anything else leaves the sale flagged for a manager to look at:
 * the sale happened, so it is never refused for this.
 */
export async function approved(
  tx: Tx,
  businessId: string,
  record: Pick<SaleRecord2, "overrideId" | "saleId">,
  sellerId: string,
  occurredAt: Date,
): Promise<boolean> {
  if (!record.overrideId) return false;
  const used = await tx.saleOverride.updateMany({
    data: { usedAt: new Date(), usedBy: record.saleId },
    where: {
      businessId,
      expiresAt: { gte: occurredAt },
      givenTo: sellerId,
      id: record.overrideId,
      usedBy: null,
    },
  });
  return used.count === 1;
}

/**
 * The variants a sale's lines name, each with what kind of product it is.
 * A variant or a selling unit the business does not have refuses the sale
 * whole: a line is never recorded against goods that are not there.
 */
export async function variantsOf(
  tx: Tx,
  businessId: string,
  saleId: string,
  lines: readonly { unitId: null | string; variantId: string }[],
) {
  const variantIds = [...new Set(lines.map((line) => line.variantId))];
  const variants = await tx.variant.findMany({
    select: {
      id: true,
      product: { select: { kind: true } },
      units: { select: { id: true } },
    },
    where: { businessId, id: { in: variantIds } },
  });
  const known = new Map(variants.map((variant) => [variant.id, variant]));
  for (const line of lines) {
    const variant = known.get(line.variantId);
    if (!variant)
      throw new AppError("NOT_FOUND", `a variant of sale ${saleId}`);
    if (line.unitId && !variant.units.some((unit) => unit.id === line.unitId))
      throw new AppError("NOT_FOUND", `a unit of sale ${saleId}`);
  }
  return known;
}

/**
 * Completes a sale the phone recorded at the counter, inside the caller's
 * transaction (design 7.9, 4.2). The phone asserts what happened: the
 * prices, discounts and tenders it took stand. The server decides what it
 * means, all at once or not at all:
 *
 * - the numbers must agree, to the pesewa, or the sale is refused whole;
 * - each counted line leaves stock through the ledger, positions taken in
 *   one order, and the line keeps what a unit cost on average just then;
 * - a credit tender charges the customer's credit book, under the
 *   customer the business really has for the id the phone named;
 * - a discount over the seller's limit without a manager's approval, stock
 *   gone below nothing, and a clock running ahead are flagged for a person;
 * - the sale gets a receipt anyone holding its token can open;
 * - it is audited, and announced once committed.
 *
 * It is never refused for stock. Its money is written once (INV-3).
 */
export async function completeSale(
  tx: Tx,
  device: DeviceContext,
  record: SaleRecord2,
  occurredAt: Date,
  /** A manager accepted this sale after it was held: its seller is taken as they were. */
  vouched = false,
): Promise<void> {
  const { branchId, businessId, deviceId } = device;
  const mismatch = checkSaleRecord2(record);
  if (mismatch) throw new AppError(mismatch, `sale ${record.saleId}`);

  const existing = await tx.sale.findFirst({
    select: { id: true },
    where: { id: record.saleId },
  });
  if (existing) throw new SaleAlreadyRecorded();

  const known = await variantsOf(tx, businessId, record.saleId, record.lines);

  const seller = await sellerOf(tx, device, record.staffId, vouched);
  const customerId = record.customerId
    ? await resolveCustomer(tx, businessId, record.customerId)
    : null;
  if (record.customerId && !customerId)
    throw new AppError("NOT_FOUND", `the customer of sale ${record.saleId}`);

  const settings = await tx.businessSettings.findUnique({
    select: { discountLimitBp: true, offlineWindowDays: true },
    where: { businessId },
  });
  // A phone's clock is wrong often enough to plan for (design 6.7): a sale
  // dated ahead of now, or further back than a phone may stay offline, is
  // flagged, and counts on the day the server heard of it.
  const received = new Date();
  const flags = new Set<string>();
  if (occurredAt.getTime() > received.getTime() + CLOCK_AHEAD_MS)
    flags.add("CLOCK_AHEAD");
  else if (
    occurredAt.getTime() <
    received.getTime() - (settings?.offlineWindowDays ?? 7) * DAY_MS
  )
    flags.add("CLOCK_BEHIND");
  const reportedAt = flags.size > 0 ? received : occurredAt;
  const lines = record.lines.map((line) => ({
    ...line,
    amounts: lineAmounts(line),
  }));
  const over = lines.some((line) =>
    discountNeedsApproval(
      seller.role,
      line.amounts.gross,
      line.discount,
      settings?.discountLimitBp ?? 500,
    ),
  );
  const override =
    over &&
    (await approved(tx, businessId, record, seller.membershipId, occurredAt));
  if (over && !override) flags.add("DISCOUNT_UNAPPROVED");

  // Positions are taken in one order by everything that moves stock, so
  // two sales of the same goods wait for each other instead of deadlocking.
  const costs = new Map<string, bigint | null>();
  const taken = new Map<string, Sold>();
  const counted = lines
    .filter((line) => known.get(line.variantId)?.product.kind === "STOCKED")
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
  for (const line of counted) {
    // Earliest expiry first where the product tracks batches (design 7.6).
    const moved = await sellStock(tx, {
      branchId,
      businessId,
      deviceId,
      occurredAt,
      quantity: line.amounts.baseQuantity,
      sourceId: record.saleId,
      sourceLineId: line.id,
      sourceType: "sale",
      type: "SALE",
      variantId: line.variantId,
    });
    costs.set(line.id, moved.averageCost);
    taken.set(line.id, moved);
    if (moved.onHand < 0n) flags.add("NEGATIVE_STOCK");
    for (const flag of batchFlags(moved)) flags.add(flag);
  }

  await tx.sale.create({
    data: {
      branchId,
      businessDate: businessDate(reportedAt),
      businessId,
      completedAt: received,
      createdBy: seller.membershipId,
      customerId,
      deviceId,
      flags: [...flags].sort(),
      id: record.saleId,
      kind: record.kind,
      note: record.note,
      number: record.number,
      occurredAt,
      overrideId: override ? record.overrideId : null,
      status: "COMPLETED",
      total: record.total,
    },
  });
  await tx.saleLine.createMany({
    data: lines.map((line) => ({
      businessId,
      costSnapshot: costs.get(line.id) ?? null,
      count: line.count,
      discount: line.discount,
      factor: line.factor,
      id: line.id,
      lineTotal: line.lineTotal,
      nameSnapshot: line.name,
      quantity: line.amounts.baseQuantity,
      saleId: record.saleId,
      sellingUnitId: line.unitId,
      unitPrice: line.unitPrice,
      variantId: line.variantId,
    })),
  });
  await keepAllocations(tx, businessId, taken);
  // What stands behind each tender is set here and never changes (INV-9).
  await tx.saleTender.createMany({
    data: record.tenders.map((tender) => ({
      amount: tender.amount,
      businessId,
      evidenceClass: evidenceOf(tender.method),
      id: tender.id,
      method: tender.method,
      reference: tender.reference,
      saleId: record.saleId,
      status: firstTenderStatus(tender.method),
    })),
  });

  const credit = record.tenders
    .filter((tender) => tender.method === "CREDIT")
    .reduce((sum, tender) => sum + tender.amount, 0n);
  if (customerId && credit > 0n) {
    await tx.creditEntry.create({
      data: {
        amount: credit,
        businessId,
        customerId,
        id: newId(),
        occurredAt,
        saleId: record.saleId,
        type: "CHARGE",
      },
    });
    await tx.customer.update({
      data: { balance: { increment: credit } },
      where: { businessId_id: { businessId, id: customerId } },
    });
  }
  // The phone may have made the token, so the cashier could share the
  // link with no network. A token it made that is already someone's is a
  // unique violation, and the sale is refused: it is 128 random bits.
  await tx.receipt.create({
    data: {
      businessId,
      saleId: record.saleId,
      token: record.receiptToken ?? newToken(),
    },
  });

  await writeAudit(tx, {
    action: "sale.recorded",
    actor: { id: seller.personId, type: "PERSON" },
    after: {
      credit: credit.toString(),
      flags: [...flags].sort(),
      kind: record.kind,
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

/** A sale as the first release of the app recorded it: read as version 2 and completed the same way. */
export const recordSale = (
  tx: Tx,
  device: DeviceContext,
  record: SaleRecord,
  occurredAt: Date,
  vouched = false,
): Promise<void> =>
  completeSale(tx, device, upgradeSaleRecord(record), occurredAt, vouched);

import {
  AppError,
  type AttachInput,
  can,
  checkAttachment,
  lineAmounts,
  Money,
} from "@omari/core";

import type { DeviceContext } from "../devices";

import { writeAudit } from "../../platform/audit";
import { authorize, requireApproved, withActor } from "../../platform/authz";
import { type Tx, withTenant } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { sellStock, type Sold } from "../stock";
import { keepAllocations } from "./batches";
import { variantsOf } from "./record-sale.usecase";
import { sellerOf } from "./seller";

const PERMISSION = "sale.attach_details";
const DAY_MS = 24 * 60 * 60_000;

interface Attacher {
  deviceId?: string;
  /** Throws unless they may act at the sale's branch. */
  mayActAt: (branchId: string) => void;
  membershipId: string;
  personId: string;
  via: "APP" | "WEB";
}

/**
 * Attaches products to a sale that was recorded as an amount alone,
 * inside the caller's transaction (design 7.9). It is the only thing ever
 * added to a completed sale (INV-3): lines that come to the sale's total
 * exactly, with nothing of its money, tenders or time changed.
 *
 * - only a completed amount-only sale, with no products yet and nothing
 *   returned, within the business's window;
 * - each counted line leaves stock through the ledger at the sale's own
 *   date, since that is when the goods went, at today's average cost;
 * - stock gone below nothing never refuses it: the ledger raises its
 *   exception for a manager, and the sale's own row stays as it was, which
 *   the database insists on.
 *
 * One attachment a sale. Sent twice, it attaches once.
 */
export async function attachDetails(
  tx: Tx,
  businessId: string,
  by: Attacher,
  saleId: string,
  input: AttachInput,
  now: Date = new Date(),
): Promise<void> {
  // The same lock a return takes: the two never pass each other.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${saleId}, 0))`;
  const sale = await tx.sale.findFirst({
    select: {
      _count: { select: { lines: true, returns: true } },
      branchId: true,
      details: { select: { id: true } },
      id: true,
      kind: true,
      occurredAt: true,
      status: true,
      total: true,
    },
    where: { businessId, id: saleId },
  });
  if (!sale) throw new AppError("NOT_FOUND", "no such sale");
  by.mayActAt(sale.branchId);
  if (sale.details) {
    if (sale.details.id === input.id) return;
    throw new AppError("CONFLICT", "that sale already has its products");
  }
  if (
    sale.status !== "COMPLETED" ||
    sale.kind !== "AMOUNT_ONLY" ||
    sale._count.lines > 0 ||
    sale._count.returns > 0
  )
    throw new AppError("CONFLICT", "that sale takes no products");

  const settings = await tx.businessSettings.findUnique({
    select: { attachWindowDays: true },
    where: { businessId },
  });
  if (
    now.getTime() - sale.occurredAt.getTime() >
    (settings?.attachWindowDays ?? 7) * DAY_MS
  )
    throw new AppError("ATTACH_WINDOW_CLOSED", `sale ${sale.id}`);

  const wrong = checkAttachment(Money.of(sale.total), input.lines);
  if (wrong) throw new AppError(wrong, `products of sale ${sale.id}`);
  const known = await variantsOf(tx, businessId, sale.id, input.lines);
  const lines = input.lines.map((line) => ({
    ...line,
    amounts: lineAmounts(line),
  }));

  const costs = new Map<string, bigint | null>();
  const taken = new Map<string, Sold>();
  const counted = lines
    .filter((line) => known.get(line.variantId)?.product.kind === "STOCKED")
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
  for (const line of counted) {
    // A completed sale's own flags never change (INV-3): stock past its
    // date, or more than the batches held, is said by a stock exception.
    const moved = await sellStock(tx, {
      branchId: sale.branchId,
      businessId,
      ...(by.deviceId ? { deviceId: by.deviceId } : {}),
      occurredAt: sale.occurredAt,
      quantity: line.amounts.baseQuantity,
      sourceId: sale.id,
      sourceLineId: line.id,
      sourceType: "sale",
      type: "SALE",
      variantId: line.variantId,
    });
    costs.set(line.id, moved.averageCost);
    taken.set(line.id, moved);
  }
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
      saleId: sale.id,
      sellingUnitId: line.unitId,
      unitPrice: line.unitPrice,
      variantId: line.variantId,
    })),
  });
  await keepAllocations(tx, businessId, taken);
  await tx.saleDetailAttachment.create({
    data: {
      attachedBy: by.membershipId,
      businessId,
      createdAt: now,
      id: input.id,
      saleId: sale.id,
    },
  });

  await writeAudit(tx, {
    action: "sale.details_attached",
    actor: { id: by.personId, type: "PERSON" },
    after: { lines: lines.length, total: Money.toWire(Money.of(sale.total)) },
    businessId,
    ...(by.deviceId ? { deviceId: by.deviceId } : {}),
    realm: by.via,
    resource: { id: sale.id, type: "sale" },
  });
  await appendEvent(tx, {
    aggregateId: sale.id,
    aggregateType: "sale",
    payload: { branchId: sale.branchId, businessId, saleId: sale.id },
    type: "sale.details_attached",
  });
}

/** Products attached at a counter phone, as whoever is active on it, to a sale of its branch. */
export const attachAtCounter = (
  device: DeviceContext,
  saleId: string,
  input: AttachInput,
  staffId: string | undefined,
): Promise<void> =>
  withTenant(device.businessId, async (tx) => {
    const seller = await sellerOf(tx, device, staffId);
    if (!can(seller.role, PERMISSION))
      throw new AppError("FORBIDDEN", "may not attach products");
    await attachDetails(
      tx,
      device.businessId,
      {
        deviceId: device.deviceId,
        mayActAt: (branchId) => {
          if (branchId !== device.branchId)
            throw new AppError("NOT_FOUND", "a sale of another branch");
        },
        membershipId: seller.membershipId,
        personId: seller.personId,
        via: "APP",
      },
      saleId,
      input,
    );
  });

/** Products attached by a member signed in, in the branches they work in. */
export const attachByMember = (
  session: { personId: string; via: "APP" | "WEB" },
  businessId: string,
  saleId: string,
  input: AttachInput,
): Promise<void> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireApproved(actor);
    await attachDetails(
      tx,
      businessId,
      {
        mayActAt: (branchId) => {
          authorize(actor, PERMISSION, { branchId, businessId });
        },
        membershipId: actor.membershipId,
        personId: actor.personId,
        via: actor.via,
      },
      saleId,
      input,
    );
  });

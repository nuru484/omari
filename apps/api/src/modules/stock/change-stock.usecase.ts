import {
  type BatchInput,
  type AdjustmentInput,
  AppError,
  can,
  Cost,
  costPerBaseUnit,
  type DeliveryPayment,
  localPhone,
  Money,
  Quantity,
  type ReceiptInput,
  type ReceiptView,
  toBaseQuantity,
  newId,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../platform/authz";
import { type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { reprice } from "../catalogue";
import { moveStock } from "./ledger";
import { supplierOf } from "./suppliers.usecase";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const wire = (amount: bigint | null) =>
  amount === null ? null : amount.toString();

/** Whoever changes stock at a branch works there, and the branch is open. */
async function requireBranch(
  tx: Tx,
  actor: Actor,
  permission: "stock.adjust" | "stock.receive",
  branchId: string,
): Promise<void> {
  requireTrading(actor);
  const { businessId } = actor;
  authorize(actor, permission, { branchId, businessId });
  const branch = await tx.branch.findUnique({
    select: { status: true },
    where: { businessId_id: { businessId, id: branchId } },
  });
  if (branch?.status !== "OPEN")
    throw new AppError("VALIDATION_FAILED", "unknown or closed branch");
}

/** A receipt as it was recorded. The average cost only for who may see cost. */
export async function readReceipt(
  tx: Tx,
  actor: Actor,
  receiptId: string,
): Promise<ReceiptView> {
  const { businessId } = actor;
  const receipt = await tx.stockReceipt.findUnique({
    include: {
      lines: {
        include: {
          batch: { select: { expiresOn: true, id: true, number: true } },
          unit: { select: { name: true } },
          variant: {
            select: {
              baseUnit: true,
              name: true,
              product: { select: { name: true } },
            },
          },
        },
        orderBy: { position: "asc" },
      },
    },
    where: { businessId_id: { businessId, id: receiptId } },
  });
  if (!receipt) throw new AppError("NOT_FOUND", "no such receipt");
  if (actor.branches !== "ALL" && !actor.branches.includes(receipt.branchId))
    throw new AppError("NOT_FOUND", "receipt is at another branch");
  const by = await tx.membership.findUnique({
    select: { name: true, person: { select: { phone: true } } },
    where: { businessId_id: { businessId, id: receipt.receivedBy } },
  });
  const costs = can(actor, "cost.view");
  return {
    branchId: receipt.branchId,
    by: by ? (by.name ?? localPhone(by.person.phone)) : null,
    id: receipt.id,
    lines: receipt.lines.map((line) => ({
      ...(costs ? { averageCost: wire(line.averageAfter) } : {}),
      baseQuantity: line.baseQuantity.toString(),
      baseUnit: line.variant.baseUnit,
      batch: line.batch && {
        expiresOn: line.batch.expiresOn?.toISOString().slice(0, 10) ?? null,
        id: line.batch.id,
        number: line.batch.number,
      },
      cost: wire(line.cost),
      count: line.count.toString(),
      id: line.id,
      onHand: line.onHandAfter.toString(),
      product: line.variant.product.name,
      unit: line.unit.name,
      variant: line.variant.name,
      variantId: line.variantId,
    })),
    note: receipt.note,
    // What was paid is a cost: for who may see those, and whoever typed it.
    ...(costs || receipt.receivedBy === actor.membershipId
      ? {
          paid: wire(receipt.paid),
          paidBy: (receipt.paidBy ?? null) as DeliveryPayment | null,
        }
      : {}),
    receivedAt: receipt.receivedAt.toISOString(),
    receivedOn: (receipt.receivedOn ?? receipt.receivedAt)
      .toISOString()
      .slice(0, 10),
    reference: receipt.reference,
    supplier: receipt.supplier,
    supplierId: receipt.supplierId,
  };
}

/**
 * The batch a received line belongs to, made the first time its number is
 * seen for the variant. A number seen before must carry the same last day:
 * a date is changed by correcting the batch, never by receiving against it.
 */
async function batchOf(
  tx: Tx,
  businessId: string,
  variantId: string,
  batch: BatchInput,
  about: { line: number; unitCost: bigint | null },
): Promise<string> {
  const expiresOn = batch.expiresOn
    ? new Date(`${batch.expiresOn}T00:00:00.000Z`)
    : null;
  const found = await tx.batch.findUnique({
    select: { expiresOn: true, id: true },
    where: {
      businessId_variantId_number: {
        businessId,
        number: batch.number,
        variantId,
      },
    },
  });
  if (!found) {
    const id = newId();
    await tx.batch.create({
      data: {
        businessId,
        expiresOn,
        id,
        number: batch.number,
        unitCost: about.unitCost,
        variantId,
      },
    });
    return id;
  }
  if ((found.expiresOn?.getTime() ?? null) !== (expiresOn?.getTime() ?? null))
    throw new AppError(
      "VALIDATION_FAILED",
      "the batch is on record with another last day",
      { line: about.line },
    );
  return found.id;
}

/**
 * Records stock that came in (design 7.5): each line counts a selling unit,
 * so "3 cartons at GHS 100.00" is 72 pieces at 4.16667 each. Every line is
 * a movement, and the position and its average cost move with it. The
 * receipt carries its own id: sent twice, it is kept once and the first
 * answer is given again.
 */
export const receiveStock = (
  session: Session,
  businessId: string,
  input: ReceiptInput,
): Promise<ReceiptView> =>
  withActor(session, businessId, "stock.receive", async (tx, actor) => {
    await requireBranch(tx, actor, "stock.receive", input.branchId);
    const again = await tx.stockReceipt.count({
      where: { businessId, id: input.id },
    });
    if (again > 0) return readReceipt(tx, actor, input.id);

    const units = await tx.sellingUnit.findMany({
      select: {
        factor: true,
        id: true,
        status: true,
        variant: {
          select: {
            id: true,
            product: {
              select: { kind: true, status: true, tracksBatches: true },
            },
            status: true,
          },
        },
      },
      where: { businessId, id: { in: input.lines.map((line) => line.unitId) } },
    });
    const lines = input.lines.map((line, position) => {
      const unit = units.find((found) => found.id === line.unitId);
      if (
        unit?.status !== "ACTIVE" ||
        unit.variant.status !== "ACTIVE" ||
        unit.variant.product.status !== "ACTIVE"
      )
        throw new AppError("VALIDATION_FAILED", "a line names no unit in use", {
          line: position + 1,
        });
      if (unit.variant.product.kind !== "STOCKED")
        throw new AppError("VALIDATION_FAILED", "a line is not counted stock", {
          line: position + 1,
        });
      // A product that tracks batches comes in as a batch, and no other does.
      const tracked = unit.variant.product.tracksBatches;
      if (tracked !== (line.batch !== null))
        throw new AppError(
          "VALIDATION_FAILED",
          tracked
            ? "a line needs its batch"
            : "a line names a batch it has none of",
          { line: position + 1 },
        );
      const factor = Quantity.of(unit.factor);
      return {
        ...line,
        baseQuantity: toBaseQuantity(line.count, factor),
        position,
        unitCost:
          line.cost === null ? null : costPerBaseUnit(line.cost, factor),
        variantId: unit.variant.id,
      };
    });
    const tooSmall = lines.find((line) => line.baseQuantity <= 0n);
    if (tooSmall)
      throw new AppError("VALIDATION_FAILED", "a line comes to nothing", {
        line: tooSmall.position + 1,
      });

    const now = new Date();
    if (input.receivedOn && input.receivedOn > now.toISOString().slice(0, 10))
      throw new AppError("VALIDATION_FAILED", "a delivery has already come");
    const from = await supplierOf(tx, actor, input);
    await tx.stockReceipt.create({
      data: {
        branchId: input.branchId,
        businessId,
        id: input.id,
        note: input.note,
        paid: input.paid,
        paidBy: input.paid === null ? null : input.paidBy,
        receivedAt: now,
        receivedBy: actor.membershipId,
        receivedOn: input.receivedOn
          ? new Date(`${input.receivedOn}T00:00:00.000Z`)
          : now,
        reference: input.reference,
        supplier: from?.name ?? null,
        supplierId: from?.id ?? null,
      },
    });
    // Positions are taken in one order by everything that moves stock.
    const ordered = [...lines].sort(
      (a, b) =>
        a.variantId.localeCompare(b.variantId) || a.position - b.position,
    );
    let value = 0n;
    for (const line of ordered) {
      const batchId = line.batch
        ? await batchOf(tx, businessId, line.variantId, line.batch, {
            line: line.position + 1,
            unitCost: line.unitCost,
          })
        : null;
      const moved = await moveStock(tx, {
        batchId,
        branchId: input.branchId,
        businessId,
        occurredAt: now,
        quantity: line.baseQuantity,
        sourceId: input.id,
        sourceLineId: line.id,
        sourceType: "receipt",
        type: "RECEIPT",
        unitCost: line.unitCost,
        variantId: line.variantId,
      });
      await tx.stockReceiptLine.create({
        data: {
          averageAfter: moved.averageCost,
          baseQuantity: line.baseQuantity,
          batchId,
          businessId,
          cost: line.cost,
          count: line.count,
          id: line.id,
          onHandAfter: moved.onHand,
          position: line.position,
          receiptId: input.id,
          sellingUnitId: line.unitId,
          unitCost: line.unitCost,
          variantId: line.variantId,
        },
      });
      if (line.unitCost !== null)
        value += Cost.value(line.unitCost, line.baseQuantity);
    }
    // A new selling price goes with the delivery or not at all: refused, it
    // takes the delivery back with it.
    for (const line of lines)
      if (line.price !== null)
        await reprice(tx, actor, {
          branchId: input.branchId,
          price: line.price,
          unitId: line.unitId,
        });
    await appendEvent(tx, {
      aggregateId: input.id,
      aggregateType: "stock_receipt",
      payload: { branchId: input.branchId, businessId, receiptId: input.id },
      type: "stock.received",
    });
    await writeAudit(tx, {
      action: "stock.received",
      actor: { id: actor.personId, type: "PERSON" },
      after: {
        branchId: input.branchId,
        lines: lines.length,
        supplier: from?.name ?? null,
        value: Money.toWire(Money.of(value)),
      },
      realm: actor.via,
      resource: { id: input.id, type: "stock_receipt" },
    });
    return readReceipt(tx, actor, input.id);
  });

/**
 * Changes stock by hand, with a reason (design 7.5): for managers, in the
 * branches they work in. It is a movement like any other, so the ledger
 * explains it. Sent twice, it is applied once.
 */
export const adjustStock = (
  session: Session,
  businessId: string,
  input: AdjustmentInput,
): Promise<{ onHand: string }> =>
  withActor(session, businessId, "stock.adjust", async (tx, actor) => {
    await requireBranch(tx, actor, "stock.adjust", input.branchId);
    const { branchId, id, variantId } = input;
    const where = {
      businessId_branchId_variantId: { branchId, businessId, variantId },
    };
    const again = await tx.stockAdjustment.count({ where: { businessId, id } });
    if (again > 0) {
      const position = await tx.stockPosition.findUnique({ where });
      return { onHand: (position?.onHand ?? 0n).toString() };
    }
    const variant = await tx.variant.findUnique({
      select: { product: { select: { kind: true } } },
      where: { businessId_id: { businessId, id: variantId } },
    });
    if (variant?.product.kind !== "STOCKED")
      throw new AppError("VALIDATION_FAILED", "not counted stock");

    // A change to one batch: it must be this variant's, and a batch never
    // holds less than nothing.
    if (input.batchId) {
      const batch = await tx.batch.findFirst({
        select: { id: true },
        where: { businessId, id: input.batchId, variantId },
      });
      if (!batch) throw new AppError("VALIDATION_FAILED", "not its batch");
      const held = await tx.stockBatchPosition.findUnique({
        select: { onHand: true },
        where: {
          businessId_branchId_batchId: {
            batchId: input.batchId,
            branchId,
            businessId,
          },
        },
      });
      if ((held?.onHand ?? 0n) + input.quantity < 0n)
        throw new AppError("VALIDATION_FAILED", "more than the batch holds");
    }

    const now = new Date();
    const moved = await moveStock(tx, {
      batchId: input.batchId,
      branchId,
      businessId,
      occurredAt: now,
      quantity: input.quantity,
      sourceId: id,
      sourceLineId: id,
      sourceType: "adjustment",
      type: "ADJUSTMENT",
      variantId,
    });
    await tx.stockAdjustment.create({
      data: {
        adjustedAt: now,
        adjustedBy: actor.membershipId,
        branchId,
        businessId,
        id,
        note: input.note,
        quantity: input.quantity,
        reason: input.reason,
        variantId,
      },
    });
    await appendEvent(tx, {
      aggregateId: id,
      aggregateType: "stock_adjustment",
      payload: { adjustmentId: id, branchId, businessId, variantId },
      type: "stock.adjusted",
    });
    await writeAudit(tx, {
      action: "stock.adjusted",
      actor: { id: actor.personId, type: "PERSON" },
      after: {
        note: input.note,
        onHand: moved.onHand.toString(),
        reason: input.reason,
      },
      before: { onHand: (moved.onHand - input.quantity).toString() },
      realm: actor.via,
      resource: { id, type: "stock_adjustment" },
    });
    return { onHand: moved.onHand.toString() };
  });

/** Sets the level a branch reorders a variant at, or with null takes it away. */
export const setThreshold = (
  session: Session,
  businessId: string,
  variantId: string,
  input: { branchId: string; reorderAt: bigint | null },
): Promise<{ reorderAt: null | string }> =>
  withActor(session, businessId, "stock.adjust", async (tx, actor) => {
    const { branchId, reorderAt } = input;
    await requireBranch(tx, actor, "stock.adjust", branchId);
    const variant = await tx.variant.count({
      where: { businessId, id: variantId, product: { kind: "STOCKED" } },
    });
    if (variant === 0) throw new AppError("NOT_FOUND", "no such stocked item");
    const where = {
      businessId_branchId_variantId: { branchId, businessId, variantId },
    };
    const before = await tx.stockPosition.findUnique({ where });
    if ((before?.reorderAt ?? null) === reorderAt)
      return { reorderAt: wire(reorderAt) };
    await tx.stockPosition.upsert({
      create: { branchId, businessId, reorderAt, variantId },
      update: { reorderAt, updatedAt: new Date() },
      where,
    });
    await writeAudit(tx, {
      action: "stock.threshold_set",
      actor: { id: actor.personId, type: "PERSON" },
      after: { branchId, reorderAt: wire(reorderAt) },
      before: { branchId, reorderAt: wire(before?.reorderAt ?? null) },
      realm: actor.via,
      resource: { id: variantId, type: "variant" },
    });
    return { reorderAt: wire(reorderAt) };
  });

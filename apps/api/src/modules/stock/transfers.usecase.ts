import {
  AppError,
  localPhone,
  Quantity,
  toBaseQuantity,
  type TransferInput,
  type TransferReceive,
  type TransferRow,
  type TransferView,
} from "@omari/core";
import { randomInt } from "node:crypto";

import type { Prisma } from "../../../generated/prisma/client";

import { pageSize } from "../../platform/page-size";
import { writeAudit } from "../../platform/audit";
import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../platform/authz";
import { type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { moveStock } from "./ledger";

/*
 * Stock moving between branches (design 7.7). Sending takes it out of the
 * source at once. Until the destination confirms what arrived it is in
 * transit, in neither branch's position, and a manager can call it back.
 * It arrives at the cost it left at, in the batches it left in. What the
 * destination found different is an adjustment there, with its reason.
 * Every step is a movement, so the ledger explains all of it.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const LINES = {
  batch: { select: { expiresOn: true, id: true, number: true } },
  unit: { select: { name: true } },
  variant: {
    select: {
      baseUnit: true,
      name: true,
      product: { select: { name: true } },
    },
  },
} satisfies Prisma.StockTransferLineInclude;

const BRANCHES = {
  from: { select: { id: true, name: true } },
  to: { select: { id: true, name: true } },
} satisfies Prisma.StockTransferInclude;

/** A member sees a transfer out of or into a branch they work at. */
const sees = (
  actor: Actor,
  transfer: { fromBranchId: string; toBranchId: string },
) =>
  actor.branches === "ALL" ||
  actor.branches.includes(transfer.fromBranchId) ||
  actor.branches.includes(transfer.toBranchId);

const nameOf = async (
  tx: Tx,
  businessId: string,
  membershipId: null | string,
) => {
  if (!membershipId) return null;
  const member = await tx.membership.findUnique({
    select: { name: true, person: { select: { phone: true } } },
    where: { businessId_id: { businessId, id: membershipId } },
  });
  return member ? (member.name ?? localPhone(member.person.phone)) : null;
};

async function readTransfer(
  tx: Tx,
  actor: Actor,
  transferId: string,
): Promise<TransferView> {
  const { businessId } = actor;
  const transfer = await tx.stockTransfer.findUnique({
    include: {
      ...BRANCHES,
      lines: { include: LINES, orderBy: { position: "asc" } },
    },
    where: { businessId_id: { businessId, id: transferId } },
  });
  if (!transfer || !sees(actor, transfer))
    throw new AppError("NOT_FOUND", "no such transfer");
  return {
    cancelReason: transfer.cancelReason,
    closedAt: transfer.closedAt?.toISOString() ?? null,
    closedBy: await nameOf(tx, businessId, transfer.closedBy),
    from: transfer.from,
    id: transfer.id,
    lines: transfer.lines.map((line) => ({
      baseQuantity: line.baseQuantity.toString(),
      baseUnit: line.variant.baseUnit,
      batch: line.batch && {
        expiresOn: line.batch.expiresOn?.toISOString().slice(0, 10) ?? null,
        id: line.batch.id,
        number: line.batch.number,
      },
      count: line.count.toString(),
      id: line.id,
      product: line.variant.product.name,
      reason: line.varianceReason,
      received: line.receivedQuantity?.toString() ?? null,
      unit: line.unit.name,
      variant: line.variant.name,
      variantId: line.variantId,
    })),
    note: transfer.note,
    number: transfer.number,
    sentAt: transfer.sentAt.toISOString(),
    sentBy: await nameOf(tx, businessId, transfer.sentBy),
    status: transfer.status,
    to: transfer.to,
  };
}

/** A branch that is open, of a business in good standing, where the member may do this. */
export async function openBranch(
  tx: Tx,
  actor: Actor,
  permission:
    | "stock.adjust"
    | "stock.count"
    | "stocktake.post"
    | "transfer.create"
    | "transfer.receive",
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

/**
 * Sends stock to another branch. Only what the source has free: what is on
 * hand, less what waits for a mobile money payment, and for a line that
 * names a batch, what that batch holds. Each line leaves at the source's
 * average cost at that moment. Sent twice, it is one transfer.
 */
export const sendTransfer = (
  session: Session,
  businessId: string,
  input: TransferInput,
): Promise<TransferView> =>
  withActor(session, businessId, "transfer.create", async (tx, actor) => {
    const { fromBranchId, toBranchId } = input;
    await openBranch(tx, actor, "transfer.create", fromBranchId);
    const again = await tx.stockTransfer.count({
      where: { businessId, id: input.id },
    });
    if (again > 0) return readTransfer(tx, actor, input.id);
    const to = await tx.branch.findUnique({
      select: { status: true },
      where: { businessId_id: { businessId, id: toBranchId } },
    });
    if (to?.status !== "OPEN")
      throw new AppError("VALIDATION_FAILED", "unknown or closed branch");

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
      const refuse = (why: string) =>
        new AppError("VALIDATION_FAILED", why, { line: position + 1 });
      if (
        unit?.status !== "ACTIVE" ||
        unit.variant.status !== "ACTIVE" ||
        unit.variant.product.status !== "ACTIVE"
      )
        throw refuse("a line names no unit in use");
      if (unit.variant.product.kind !== "STOCKED")
        throw refuse("a line is not counted stock");
      if (line.batchId && !unit.variant.product.tracksBatches)
        throw refuse("a line names a batch it has none of");
      const baseQuantity = toBaseQuantity(line.count, Quantity.of(unit.factor));
      if (baseQuantity <= 0n) throw refuse("a line comes to nothing");
      return {
        ...line,
        baseQuantity,
        factor: unit.factor,
        position,
        variantId: unit.variant.id,
      };
    });

    // Positions are taken in one order by everything that moves stock; the
    // lock is held from the check to the movement.
    const ordered = [...lines].sort(
      (a, b) =>
        a.variantId.localeCompare(b.variantId) || a.position - b.position,
    );
    const costs = new Map<string, bigint | null>();
    for (const variantId of new Set(ordered.map((line) => line.variantId))) {
      await tx.$executeRaw`
        INSERT INTO stock_position (business_id, branch_id, variant_id)
        VALUES (${businessId}::uuid, ${fromBranchId}::uuid, ${variantId}::uuid)
        ON CONFLICT DO NOTHING`;
      const [position] = await tx.$queryRaw<
        { average_cost: bigint | null; on_hand: bigint; reserved: bigint }[]
      >`
        SELECT on_hand, reserved, average_cost FROM stock_position
        WHERE business_id = ${businessId}::uuid
          AND branch_id = ${fromBranchId}::uuid
          AND variant_id = ${variantId}::uuid
        FOR UPDATE`;
      const held = await tx.stockBatchPosition.findMany({
        select: { batchId: true, onHand: true },
        where: { branchId: fromBranchId, businessId, variantId },
      });
      const inBatches = held.reduce((sum, one) => sum + one.onHand, 0n);
      const free = (position?.on_hand ?? 0n) - (position?.reserved ?? 0n);
      const mine = ordered.filter((line) => line.variantId === variantId);
      const wanted = (batchId: null | string) =>
        mine
          .filter((line) => line.batchId === batchId)
          .reduce((sum, line) => sum + line.baseQuantity, 0n);
      const all = mine.reduce((sum, line) => sum + line.baseQuantity, 0n);
      const short = (line: (typeof mine)[number]) =>
        new AppError("INSUFFICIENT_STOCK", `variant ${variantId}`, {
          line: line.position + 1,
        });
      const [first] = mine;
      if (first && all > free) throw short(first);
      for (const line of mine) {
        if (line.batchId) {
          const batch = held.find((one) => one.batchId === line.batchId);
          if (!batch)
            throw new AppError("VALIDATION_FAILED", "not its batch", {
              line: line.position + 1,
            });
          if (wanted(line.batchId) > batch.onHand) throw short(line);
        } else if (wanted(null) > free - inBatches) throw short(line);
      }
      costs.set(variantId, position?.average_cost ?? null);
    }

    const now = new Date();
    let number = "";
    for (let tries = 0; tries < 8 && number === ""; tries++) {
      const drawn = `T-${String(randomInt(1_000_000)).padStart(6, "0")}`;
      const taken = await tx.stockTransfer.count({
        where: { businessId, number: drawn },
      });
      if (taken === 0) number = drawn;
    }
    if (number === "")
      throw new AppError("CONFLICT", "no free transfer number");
    await tx.stockTransfer.create({
      data: {
        businessId,
        fromBranchId,
        id: input.id,
        note: input.note,
        number,
        sentAt: now,
        sentBy: actor.membershipId,
        toBranchId,
      },
    });
    for (const line of ordered) {
      const unitCost = costs.get(line.variantId) ?? null;
      await tx.stockTransferLine.create({
        data: {
          baseQuantity: line.baseQuantity,
          batchId: line.batchId,
          businessId,
          count: line.count,
          factor: line.factor,
          id: line.id,
          position: line.position,
          sellingUnitId: line.unitId,
          transferId: input.id,
          unitCost,
          variantId: line.variantId,
        },
      });
      await moveStock(tx, {
        batchId: line.batchId,
        branchId: fromBranchId,
        businessId,
        occurredAt: now,
        quantity: 0n - line.baseQuantity,
        sourceId: input.id,
        sourceLineId: line.id,
        sourceType: "transfer",
        type: "TRANSFER_OUT",
        variantId: line.variantId,
      });
    }
    await appendEvent(tx, {
      aggregateId: input.id,
      aggregateType: "stock_transfer",
      payload: { businessId, fromBranchId, toBranchId, transferId: input.id },
      type: "stock.transfer_sent",
    });
    await writeAudit(tx, {
      action: "stock.transfer_sent",
      actor: { id: actor.personId, type: "PERSON" },
      after: { fromBranchId, lines: lines.length, number, toBranchId },
      realm: actor.via,
      resource: { id: input.id, type: "stock_transfer" },
    });
    return readTransfer(tx, actor, input.id);
  });

/**
 * The destination confirms what arrived. Everything sent comes into its
 * stock at the cost and in the batches it left with; where a line arrived
 * as more or less, the difference is an adjustment there, with a reason.
 * Confirmed once: a second confirmation answers with what the first did.
 */
export const receiveTransfer = (
  session: Session,
  businessId: string,
  transferId: string,
  input: TransferReceive,
): Promise<TransferView> =>
  withActor(session, businessId, "transfer.receive", async (tx, actor) => {
    const transfer = await tx.stockTransfer.findUnique({
      include: { lines: true },
      where: { businessId_id: { businessId, id: transferId } },
    });
    if (!transfer || !sees(actor, transfer))
      throw new AppError("NOT_FOUND", "no such transfer");
    await openBranch(tx, actor, "transfer.receive", transfer.toBranchId);
    if (transfer.status === "RECEIVED")
      return readTransfer(tx, actor, transferId);
    const unknown = input.lines.find(
      (found) => !transfer.lines.some((line) => line.id === found.id),
    );
    if (unknown)
      throw new AppError("VALIDATION_FAILED", "a line is not on this transfer");

    const now = new Date();
    // The claim: of a confirmation and a call-back at once, one stands.
    const claimed = await tx.stockTransfer.updateMany({
      data: {
        closedAt: now,
        closedBy: actor.membershipId,
        status: "RECEIVED",
      },
      where: { businessId, id: transferId, status: "SENT" },
    });
    if (claimed.count === 0)
      throw new AppError("CONFLICT", "the transfer was called back");

    const ordered = [...transfer.lines].sort(
      (a, b) =>
        a.variantId.localeCompare(b.variantId) || a.position - b.position,
    );
    for (const line of ordered) {
      const found = input.lines.find((one) => one.id === line.id);
      const received = found
        ? toBaseQuantity(found.count, Quantity.of(line.factor))
        : line.baseQuantity;
      const about = {
        batchId: line.batchId,
        branchId: transfer.toBranchId,
        businessId,
        occurredAt: now,
        sourceId: transferId,
        sourceLineId: line.id,
        sourceType: "transfer",
        variantId: line.variantId,
      };
      await moveStock(tx, {
        ...about,
        quantity: line.baseQuantity,
        type: "TRANSFER_IN",
        unitCost: line.unitCost,
      });
      const difference = received - line.baseQuantity;
      if (difference !== 0n)
        await moveStock(tx, {
          ...about,
          quantity: difference,
          type: "ADJUSTMENT",
          unitCost: line.unitCost,
        });
      await tx.stockTransferLine.update({
        data: {
          receivedQuantity: received,
          varianceReason: difference === 0n ? null : (found?.reason ?? null),
        },
        where: { businessId_id: { businessId, id: line.id } },
      });
    }
    await appendEvent(tx, {
      aggregateId: transferId,
      aggregateType: "stock_transfer",
      payload: { businessId, toBranchId: transfer.toBranchId, transferId },
      type: "stock.transfer_received",
    });
    await writeAudit(tx, {
      action: "stock.transfer_received",
      actor: { id: actor.personId, type: "PERSON" },
      after: {
        differences: input.lines.length,
        number: transfer.number,
      },
      realm: actor.via,
      resource: { id: transferId, type: "stock_transfer" },
    });
    return readTransfer(tx, actor, transferId);
  });

/**
 * A manager at the source calls a transfer back before it has arrived: its
 * stock is in the source's position again, in its batches, at the cost it
 * left at. One that has arrived cannot be called back.
 */
export const cancelTransfer = (
  session: Session,
  businessId: string,
  transferId: string,
  reason: string,
): Promise<TransferView> =>
  withActor(session, businessId, "stock.adjust", async (tx, actor) => {
    const transfer = await tx.stockTransfer.findUnique({
      include: { lines: true },
      where: { businessId_id: { businessId, id: transferId } },
    });
    if (!transfer || !sees(actor, transfer))
      throw new AppError("NOT_FOUND", "no such transfer");
    await openBranch(tx, actor, "stock.adjust", transfer.fromBranchId);
    if (transfer.status === "CANCELLED")
      return readTransfer(tx, actor, transferId);
    const now = new Date();
    const claimed = await tx.stockTransfer.updateMany({
      data: {
        cancelReason: reason,
        closedAt: now,
        closedBy: actor.membershipId,
        status: "CANCELLED",
      },
      where: { businessId, id: transferId, status: "SENT" },
    });
    if (claimed.count === 0)
      throw new AppError("CONFLICT", "the transfer has arrived");
    const ordered = [...transfer.lines].sort(
      (a, b) =>
        a.variantId.localeCompare(b.variantId) || a.position - b.position,
    );
    for (const line of ordered)
      await moveStock(tx, {
        batchId: line.batchId,
        branchId: transfer.fromBranchId,
        businessId,
        occurredAt: now,
        quantity: line.baseQuantity,
        sourceId: transferId,
        sourceLineId: line.id,
        sourceType: "transfer_cancel",
        type: "TRANSFER_IN",
        unitCost: line.unitCost,
        variantId: line.variantId,
      });
    await writeAudit(tx, {
      action: "stock.transfer_cancelled",
      actor: { id: actor.personId, type: "PERSON" },
      after: { number: transfer.number },
      realm: actor.via,
      reason,
      resource: { id: transferId, type: "stock_transfer" },
    });
    return readTransfer(tx, actor, transferId);
  });

/** Transfers out of and into the branches a member works at, newest first, 50 at a time. */
export const listTransfers = (
  session: Session,
  businessId: string,
  filter: {
    after?: string | undefined;
    branchId?: string | undefined;
    status?: "CANCELLED" | "RECEIVED" | "SENT" | undefined;
  },
): Promise<{ next: null | string; transfers: TransferRow[] }> =>
  withActor(session, businessId, "stock.view", async (tx, actor) => {
    const { branchId } = filter;
    if (branchId) authorize(actor, "stock.view", { branchId, businessId });
    const at = (ids: string[]): Prisma.StockTransferWhereInput => ({
      OR: [{ fromBranchId: { in: ids } }, { toBranchId: { in: ids } }],
    });
    const rows = await tx.stockTransfer.findMany({
      include: { ...BRANCHES, _count: { select: { lines: true } } },
      orderBy: { id: "desc" },
      take: pageSize() + 1,
      where: {
        businessId,
        ...(branchId
          ? at([branchId])
          : actor.branches === "ALL"
            ? {}
            : at([...actor.branches])),
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.after ? { id: { lt: filter.after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      transfers: page.map((row) => ({
        closedAt: row.closedAt?.toISOString() ?? null,
        from: row.from,
        id: row.id,
        lines: row._count.lines,
        number: row.number,
        sentAt: row.sentAt.toISOString(),
        status: row.status,
        to: row.to,
      })),
    };
  });

export const getTransfer = (
  session: Session,
  businessId: string,
  transferId: string,
): Promise<TransferView> =>
  withActor(session, businessId, "stock.view", (tx, actor) =>
    readTransfer(tx, actor, transferId),
  );

import {
  AppError,
  type ErrorCode,
  type SyncOpResult,
  zSaleRecord,
  type zSyncOp,
} from "@omari/core";
import type { z } from "zod";

import type { DeviceContext } from "../devices";
import { recordSale, SaleAlreadyRecorded } from "../sales";
import { type Tx, withTenant } from "../../platform/db";

type Op = z.output<typeof zSyncOp>;

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

/** What the server already decided about an operation, as a retry hears it. */
async function decided(
  device: DeviceContext,
  opId: string,
): Promise<SyncOpResult | null> {
  const row = await withTenant(device.businessId, (tx) =>
    tx.syncOp.findFirst({
      select: { code: true, status: true },
      where: { opId },
    }),
  );
  if (!row) return null;
  if (row.status === "APPLIED" || row.status === "DUPLICATE")
    return { opId, status: "DUPLICATE" };
  return {
    code: (row.code ?? "INTERNAL") as ErrorCode,
    opId,
    status: row.status,
  };
}

const remember = (
  tx: Tx,
  device: DeviceContext,
  op: Op,
  status: SyncOpResult["status"],
  code?: ErrorCode,
) =>
  tx.syncOp.create({
    data: {
      businessId: device.businessId,
      code: code ?? null,
      deviceId: device.deviceId,
      opId: op.opId,
      seq: op.seq,
      status,
      type: op.type,
    },
  });

/** Records a final answer that changed nothing, so a retry hears the same one. */
async function settle(
  device: DeviceContext,
  op: Op,
  status: "DUPLICATE" | "REJECTED",
  code?: ErrorCode,
): Promise<SyncOpResult> {
  await withTenant(device.businessId, (tx) =>
    remember(tx, device, op, status, code),
  ).catch((error: unknown) => {
    // The same operation was settled a moment ago by another request.
    if (!isUniqueViolation(error)) throw error;
  });
  return { ...(code ? { code } : {}), opId: op.opId, status };
}

async function apply(tx: Tx, device: DeviceContext, op: Op): Promise<void> {
  if (op.type !== "sale.record" || op.schemaVersion !== 1)
    throw new AppError("VALIDATION_FAILED", `unknown operation ${op.type}`);
  const record = zSaleRecord.safeParse(op.payload);
  if (!record.success)
    throw new AppError("VALIDATION_FAILED", `sale.record ${op.opId}`);
  await recordSale(tx, device, record.data, new Date(op.occurredAt));
}

async function applyOne(device: DeviceContext, op: Op): Promise<SyncOpResult> {
  const known = await decided(device, op.opId);
  if (known) return known;
  try {
    await withTenant(device.businessId, async (tx) => {
      await apply(tx, device, op);
      await remember(tx, device, op, "APPLIED");
    });
    return { opId: op.opId, status: "APPLIED" };
  } catch (error) {
    if (error instanceof SaleAlreadyRecorded)
      return settle(device, op, "DUPLICATE");
    if (isUniqueViolation(error)) {
      // Either this operation or its sale landed while this one ran, or the
      // sale number belongs to a different sale.
      const raced = await decided(device, op.opId);
      if (raced) return raced;
      return settle(device, op, "REJECTED", "CONFLICT");
    }
    if (error instanceof AppError && error.status < 500)
      return settle(device, op, "REJECTED", error.code);
    throw error;
  }
}

/**
 * Applies a pushed batch: each operation in its own transaction, in the
 * device's order, each with a final answer. One bad operation never sinks
 * the rest, and a retry of any of them changes nothing (design 7.10).
 */
export async function applyOps(
  device: DeviceContext,
  ops: readonly Op[],
): Promise<SyncOpResult[]> {
  const results: SyncOpResult[] = [];
  for (const op of [...ops].sort((a, b) => a.seq - b.seq))
    results.push(await applyOne(device, op));
  return results;
}

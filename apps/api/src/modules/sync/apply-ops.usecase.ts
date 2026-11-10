import {
  AppError,
  type ErrorCode,
  SALE_RECORD_VERSION,
  type SyncOpResult,
  zCustomerInput,
  zSaleRecord,
  zSaleRecord2,
  type zSyncOp,
} from "@omari/core";
import type { z } from "zod";

import type { DeviceContext } from "../devices";
import { saveCustomer } from "../customers";
import { completeSale, recordSale, SaleAlreadyRecorded } from "../sales";
import { isUniqueViolation, type Tx, withTenant } from "../../platform/db";

type Op = z.output<typeof zSyncOp>;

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

/** What applying an operation told the phone beyond that it was applied. */
type Told = Pick<SyncOpResult, "mergedInto">;

/** A customer the phone added, as the member signed in on it. */
async function upsertCustomer(
  tx: Tx,
  device: DeviceContext,
  op: Op,
): Promise<Told> {
  const input = zCustomerInput.safeParse(op.payload);
  if (!input.success)
    throw new AppError("VALIDATION_FAILED", `customer.upsert ${op.opId}`);
  const member = await tx.membership.findUniqueOrThrow({
    select: { role: true },
    where: {
      businessId_id: { businessId: device.businessId, id: device.membershipId },
    },
  });
  const { mergedInto } = await saveCustomer(
    tx,
    {
      businessId: device.businessId,
      membershipId: device.membershipId,
      personId: device.personId,
      role: member.role,
      via: "APP",
    },
    input.data,
  );
  return mergedInto ? { mergedInto } : {};
}

/**
 * A sale the phone completed. A phone on an older app sends an older
 * shape: it is read by its own version and brought up to the newest, so an
 * operation is never dropped for being old (design 7.10).
 */
async function saleRecord(
  tx: Tx,
  device: DeviceContext,
  op: Op,
): Promise<Told> {
  const unknown = () =>
    new AppError("VALIDATION_FAILED", `sale.record ${op.opId}`);
  const at = new Date(op.occurredAt);
  if (op.schemaVersion === 1) {
    const old = zSaleRecord.safeParse(op.payload);
    if (!old.success) throw unknown();
    await recordSale(tx, device, old.data, at);
  } else if (op.schemaVersion === SALE_RECORD_VERSION) {
    const record = zSaleRecord2.safeParse(op.payload);
    if (!record.success) throw unknown();
    await completeSale(tx, device, record.data, at);
  } else throw unknown();
  return {};
}

async function apply(tx: Tx, device: DeviceContext, op: Op): Promise<Told> {
  if (op.type === "sale.record") return saleRecord(tx, device, op);
  if (op.type === "customer.upsert" && op.schemaVersion === 1)
    return upsertCustomer(tx, device, op);
  throw new AppError("VALIDATION_FAILED", `unknown operation ${op.type}`);
}

/**
 * What a retry of a customer operation must hear again: whether the id the
 * phone made was merged into a customer already there.
 */
async function toldAgain(device: DeviceContext, op: Op): Promise<Told> {
  if (op.type !== "customer.upsert") return {};
  const input = zCustomerInput.safeParse(op.payload);
  if (!input.success) return {};
  const alias = await withTenant(device.businessId, (tx) =>
    tx.customerAlias.findUnique({
      select: { customerId: true },
      where: {
        businessId_aliasId: {
          aliasId: input.data.id,
          businessId: device.businessId,
        },
      },
    }),
  );
  return alias ? { mergedInto: alias.customerId } : {};
}

async function applyOne(
  device: DeviceContext,
  op: Op,
  again = false,
): Promise<SyncOpResult> {
  const known = await decided(device, op.opId);
  if (known) return { ...known, ...(await toldAgain(device, op)) };
  try {
    const told = await withTenant(device.businessId, async (tx) => {
      const said = await apply(tx, device, op);
      await remember(tx, device, op, "APPLIED");
      return said;
    });
    return { ...told, opId: op.opId, status: "APPLIED" };
  } catch (error) {
    if (error instanceof SaleAlreadyRecorded)
      return settle(device, op, "DUPLICATE");
    if (isUniqueViolation(error)) {
      // Either this operation or its sale landed while this one ran, or the
      // sale number belongs to a different sale.
      const raced = await decided(device, op.opId);
      if (raced) return raced;
      // Two phones added the same number at the same moment: the second
      // time round, the other's customer is there to be merged into.
      if (op.type === "customer.upsert" && !again)
        return applyOne(device, op, true);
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

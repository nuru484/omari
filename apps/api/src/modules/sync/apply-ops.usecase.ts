import {
  AppError,
  type ErrorCode,
  type MemberRole,
  type Permission,
  SALE_RECORD_VERSION,
  type SyncOpResult,
  zCreditRepaymentOp,
  zCustomerInput,
  zSaleRecord,
  zSaleRecord2,
  type zSyncOp,
} from "@omari/core";
import type { z } from "zod";

import type { Prisma } from "../../../generated/prisma/client";
import type { DeviceContext, HoldReason } from "../devices";
import { payCredit, saveCustomer } from "../customers";
import {
  completeSale,
  recordSale,
  SaleAlreadyRecorded,
  SellerNotActive,
} from "../sales";
import { ACCESS, permissionsIn } from "../../platform/authz";
import { isUniqueViolation, type Tx, withTenant } from "../../platform/db";

/** The phone sent a kind or a version of operation this server does not know. */
export class OperationUnknown extends Error {}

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
      // What was not applied is kept as it was sent, for a person to see
      // and, when held, to apply later exactly as it was (design 7.10).
      ...(status === "HELD" || status === "REJECTED"
        ? {
            membershipId: device.membershipId,
            occurredAt: new Date(op.occurredAt),
            payload: (op.payload ?? null) as Prisma.InputJsonValue,
            schemaVersion: op.schemaVersion,
          }
        : {}),
    },
  });

/** Records a final answer that changed nothing, so a retry hears the same one. */
async function settle(
  device: DeviceContext,
  op: Op,
  status: "DUPLICATE" | "HELD" | "REJECTED",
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
type Told = Pick<SyncOpResult, "mergedInto" | "receiptSms">;

/**
 * The member signed in on the phone, who may still do this. One whose
 * access was taken since is not refused: it happened, so a manager decides,
 * and `vouched` is their yes.
 */
async function writerOf(
  tx: Tx,
  device: DeviceContext,
  permission: Permission,
  vouched: boolean,
): Promise<{ permissions: Permission[]; role: MemberRole }> {
  const member = await tx.membership.findUniqueOrThrow({
    select: ACCESS,
    where: {
      businessId_id: { businessId: device.businessId, id: device.membershipId },
    },
  });
  const permissions = permissionsIn(member);
  if (permissions.includes(permission))
    return { permissions, role: member.role };
  if (!vouched) throw new SellerNotActive();
  return { permissions: [...permissions, permission], role: member.role };
}

/** A customer the phone added, as the member signed in on it. */
async function upsertCustomer(
  tx: Tx,
  device: DeviceContext,
  op: Op,
  vouched: boolean,
): Promise<Told> {
  const input = zCustomerInput.safeParse(op.payload);
  if (!input.success)
    throw new AppError("VALIDATION_FAILED", `customer.upsert ${op.opId}`);
  const member = await writerOf(tx, device, "customer.create", vouched);
  const { mergedInto } = await saveCustomer(
    tx,
    {
      businessId: device.businessId,
      membershipId: device.membershipId,
      personId: device.personId,
      ...member,
      via: "APP",
    },
    input.data,
  );
  return mergedInto ? { mergedInto } : {};
}

/**
 * Cash a customer paid towards what they owe, taken on a phone with no
 * network at the time (design 7.17). It is the shop's own word, written
 * once under the id the phone made, and dated when it was taken, never
 * later than now.
 */
async function repayCredit(
  tx: Tx,
  device: DeviceContext,
  op: Op,
  vouched: boolean,
): Promise<Told> {
  const input = zCreditRepaymentOp.safeParse(op.payload);
  if (!input.success)
    throw new AppError("VALIDATION_FAILED", `credit.repayment ${op.opId}`);
  const member = await writerOf(tx, device, "credit.collect", vouched);
  const taken = new Date(op.occurredAt);
  const now = new Date();
  await payCredit(
    tx,
    {
      businessId: device.businessId,
      membershipId: device.membershipId,
      personId: device.personId,
      ...member,
      via: "APP",
    },
    input.data.customerId,
    input.data,
    taken > now ? now : taken,
  );
  return {};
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
  vouched: boolean,
): Promise<Told> {
  const unknown = () =>
    new AppError("VALIDATION_FAILED", `sale.record ${op.opId}`);
  const at = new Date(op.occurredAt);
  if (op.schemaVersion === 1) {
    const old = zSaleRecord.safeParse(op.payload);
    if (!old.success) throw unknown();
    await recordSale(tx, device, old.data, at, vouched);
  } else if (op.schemaVersion === SALE_RECORD_VERSION) {
    const record = zSaleRecord2.safeParse(op.payload);
    if (!record.success) throw unknown();
    await completeSale(tx, device, record.data, at, vouched);
  } else throw new OperationUnknown();
  // Whether the receipt was texted, so the phone can say when it was not.
  const { saleId } = op.payload as { saleId: string };
  const receipt = await tx.receipt.findFirst({
    select: { sms: true },
    where: { saleId },
  });
  return receipt?.sms ? { receiptSms: receipt.sms } : {};
}

/**
 * Applies one operation inside the caller's transaction. `vouched` is a
 * manager accepting an operation that was held: the member who made it is
 * taken as they were when they made it.
 */
export async function applyOp(
  tx: Tx,
  device: DeviceContext,
  op: Op,
  vouched = false,
): Promise<Told> {
  if (op.type === "sale.record") return saleRecord(tx, device, op, vouched);
  if (op.type === "customer.upsert" && op.schemaVersion === 1)
    return upsertCustomer(tx, device, op, vouched);
  if (op.type === "credit.repayment" && op.schemaVersion === 1)
    return repayCredit(tx, device, op, vouched);
  // A newer app than this server, or a kind it has never heard of: kept,
  // never dropped.
  throw new OperationUnknown();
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
      const said = await applyOp(tx, device, op);
      await remember(tx, device, op, "APPLIED");
      return said;
    });
    return { ...told, opId: op.opId, status: "APPLIED" };
  } catch (error) {
    if (error instanceof SaleAlreadyRecorded)
      return settle(device, op, "DUPLICATE");
    // Sold by someone since suspended, or sent in a shape this server
    // does not know: a manager decides (design 7.10).
    if (error instanceof SellerNotActive)
      return settle(device, op, "HELD", "FORBIDDEN");
    if (error instanceof OperationUnknown)
      return settle(device, op, "HELD", "OPERATION_UNKNOWN");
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
 *
 * With `hold`, the phone was revoked, its member suspended or its business
 * suspended: nothing is applied, and every operation is kept for a manager
 * to accept or reject.
 */
export async function applyOps(
  device: DeviceContext,
  ops: readonly Op[],
  hold: HoldReason | null = null,
): Promise<SyncOpResult[]> {
  const results: SyncOpResult[] = [];
  for (const op of [...ops].sort((a, b) => a.seq - b.seq))
    results.push(
      hold
        ? ((await decided(device, op.opId)) ??
            (await settle(device, op, "HELD", hold)))
        : await applyOne(device, op),
    );
  return results;
}

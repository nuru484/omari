import {
  AppError,
  newId,
  newToken,
  type PayCodeView,
  type PayerNetwork,
  type ShopPayView,
} from "@omari/core";
import { randomInt } from "node:crypto";

import type { DeviceContext } from "../devices";

import { writeAudit } from "../../platform/audit";
import { authorize, requireApproved, withActor } from "../../platform/authz";
import { opsDb, type Tx, withTenant } from "../../platform/db";
import { currentContext } from "../../platform/logging";
import { setting } from "../../platform/settings";
import { createCustomerSale } from "../sales";
import { guardPrompts, startAttempt } from "./start-attempt.usecase";

/*
 * A branch's own QR for the counter (design 7.13): the customer scans it,
 * types what they are paying, and pays. The sale that makes is nobody's
 * until it is paid; then staff say what it was for (S7).
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** The least a customer may pay from a shop's QR: one cedi. */
const MIN_PESEWAS = 100n;
const TEN_MINUTES_MS = 10 * 60_000;

/** Letters and digits nobody mistakes for one another on a small sticker. */
const SERIAL_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newSerial = () =>
  Array.from(
    { length: 6 },
    () => SERIAL_ALPHABET[randomInt(SERIAL_ALPHABET.length)],
  ).join("");

const toView = (code: {
  branch: { business: { name: string }; name: string };
  branchId: string;
  createdAt: Date;
  serial: string;
  token: string;
}): PayCodeView => ({
  branchId: code.branchId,
  branchName: code.branch.name,
  businessName: code.branch.business.name,
  path: `/shop/${code.token}`,
  serial: code.serial,
  since: code.createdAt.toISOString(),
});

const CODE = {
  branch: { select: { business: { select: { name: true } }, name: true } },
  branchId: true,
  createdAt: true,
  serial: true,
  token: true,
} as const;

/** The code in use at a branch, made the first time anyone asks for it. */
async function codeOf(
  tx: Tx,
  businessId: string,
  branchId: string,
  createdBy: string,
): Promise<PayCodeView> {
  const found = await tx.staticPayCode.findFirst({
    select: CODE,
    where: { branchId, businessId, status: "ACTIVE" },
  });
  if (found) return toView(found);
  const branch = await tx.branch.findFirst({
    select: { status: true },
    where: { businessId, id: branchId },
  });
  if (!branch) throw new AppError("NOT_FOUND", "no such branch");
  if (branch.status !== "OPEN")
    throw new AppError("CONFLICT", "a closed branch has no pay code");
  return toView(
    await tx.staticPayCode.create({
      data: {
        branchId,
        businessId,
        createdBy,
        id: newId(),
        serial: newSerial(),
        token: newToken(),
      },
      select: CODE,
    }),
  );
}

/** A branch's own QR, for whoever takes payments there. */
export const payCode = (
  session: Session,
  businessId: string,
  branchId: string,
): Promise<PayCodeView> =>
  withActor(session, businessId, "sale.collect_digital", (tx, actor) => {
    authorize(actor, "sale.collect_digital", { branchId, businessId });
    return codeOf(tx, businessId, branchId, actor.membershipId);
  });

/** The QR of the branch a counter phone is at. */
export const payCodeAtCounter = (device: DeviceContext): Promise<PayCodeView> =>
  withTenant(device.businessId, (tx) =>
    codeOf(tx, device.businessId, device.branchId, device.membershipId),
  );

/**
 * Replaces a branch's QR: the old sticker stops working at once, and a new
 * one must be printed. For a sticker that was lost, copied or pasted over
 * (design 7.13). The owner's alone.
 */
export const rotatePayCode = (
  session: Session,
  businessId: string,
  branchId: string,
): Promise<PayCodeView> =>
  withActor(session, businessId, "branch.manage", async (tx, actor) => {
    // Role and branch, then a business in good standing, before anything changes.
    authorize(actor, "branch.manage", { branchId, businessId });
    requireApproved(actor);
    const old = await tx.staticPayCode.updateMany({
      data: { rotatedAt: new Date(), status: "ROTATED" },
      where: { branchId, businessId, status: "ACTIVE" },
    });
    const made = await codeOf(tx, businessId, branchId, actor.membershipId);
    await writeAudit(tx, {
      action: "pay_code.rotated",
      actor: { id: actor.personId, type: "PERSON" },
      after: { serial: made.serial },
      before: { replaced: old.count },
      realm: actor.via,
      resource: { id: branchId, type: "branch" },
    });
    return made;
  });

/** The branch a sticker's token names, while that sticker is the one in use. */
async function shopOf(token: string) {
  const code = await opsDb.staticPayCode.findUnique({
    select: {
      branch: {
        select: {
          business: { select: { name: true, status: true } },
          name: true,
          status: true,
        },
      },
      branchId: true,
      businessId: true,
      status: true,
    },
    where: { token },
  });
  // A rotated sticker opens nothing, like one that never was.
  if (code?.status !== "ACTIVE")
    throw new AppError("NOT_FOUND", "unknown shop code");
  return code;
}

/** What a shop's QR page shows: who is being paid, and what may be typed. */
export async function shopView(token: string): Promise<ShopPayView> {
  const code = await shopOf(token);
  return {
    branch: code.branch.name,
    business: code.branch.business.name,
    maxAmount: String((await setting("pay.shop_code_max_cedis")) * 100),
    minAmount: MIN_PESEWAS.toString(),
  };
}

/**
 * A customer pays a shop from its QR: the amount they typed becomes a sale
 * of that amount and a payment is started on it at once. Returns the pay
 * token, whose page shows the customer what happens next.
 *
 * The limits come first, before anything is made: so many prompts to one
 * number and from one address across every shop, and so many payments from
 * one sticker, in ten minutes. A sticker on a wall is open to anyone.
 */
export async function payShop(
  token: string,
  input: {
    amount: bigint;
    msisdn: string;
    network: PayerNetwork;
    optIn?: boolean | undefined;
  },
): Promise<{ payToken: string }> {
  const code = await shopOf(token);
  const { branchId, businessId } = code;
  // INV-15: only an approved business, at an open branch, takes a payment.
  if (
    code.branch.business.status !== "APPROVED" ||
    code.branch.status !== "OPEN"
  )
    throw new AppError("NO_ACTIVE_SETTLEMENT_ACCOUNT", `shop ${businessId}`);
  const max = BigInt(await setting("pay.shop_code_max_cedis")) * 100n;
  if (input.amount < MIN_PESEWAS || input.amount > max)
    throw new AppError("VALIDATION_FAILED", "amount outside what a QR takes");

  await guardPrompts(null, input.msisdn, currentContext()?.ip ?? null);
  const recent = await opsDb.sale.count({
    where: {
      branchId,
      businessId,
      occurredAt: { gte: new Date(Date.now() - TEN_MINUTES_MS) },
      source: "CUSTOMER_INITIATED",
    },
  });
  if (recent >= (await setting("pay.prompts_per_10_minutes.shop_code")))
    throw new AppError("PAYMENT_RATE_LIMITED", `shop code of ${branchId}`);

  const [waitMinutes, capMinutes] = [
    await setting("sale.digital_expiry_minutes"),
    await setting("sale.digital_hard_cap_minutes"),
  ];
  const { payToken } = await withTenant(businessId, async (tx) => {
    const wallet = await tx.settlementAccount.count({
      where: { businessId, status: "ACTIVE" },
    });
    if (wallet === 0)
      throw new AppError("NO_ACTIVE_SETTLEMENT_ACCOUNT", `shop ${businessId}`);
    return createCustomerSale(tx, {
      amount: input.amount,
      branchId,
      businessId,
      capMinutes,
      waitMinutes,
    });
  });
  await startAttempt(
    payToken,
    { msisdn: input.msisdn, network: input.network, optIn: input.optIn },
    "QR_STATIC",
  );
  return { payToken };
}

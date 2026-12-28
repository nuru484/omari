import {
  AppError,
  businessStanding,
  newId,
  newToken,
  type PayCodeView,
  type PayerNetwork,
  type ShopBasketLine,
  type ShopBasketView,
  type ShopItems,
  type ShopPayView,
  type UssdDial,
} from "@omari/core";
import { randomInt } from "node:crypto";

import type { DeviceContext } from "../devices";

import { takesMobileMoney } from "../../platform/collection";
import { writeAudit } from "../../platform/audit";
import { pictureUrl } from "../../platform/brand";
import { authorize, requireTrading, withActor } from "../../platform/authz";
import { opsDb, type Tx, withTenant } from "../../platform/db";
import { currentContext } from "../../platform/logging";
import { setting } from "../../platform/settings";
import { refuseWhileSuspended } from "../plans";
import {
  basketView,
  createCustomerSale,
  hasShopItems,
  priceShopBasket,
  shopItems,
} from "../sales";
import { claim } from "../../platform/rate-limit";
import { dialOf } from "./pay-view.usecase";
import {
  guardPrompts,
  providerPaused,
  refuseWhilePaused,
  startAttempt,
} from "./start-attempt.usecase";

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

const toView = (
  code: {
    branch: { business: { name: string }; name: string };
    branchId: string;
    createdAt: Date;
    serial: string;
    token: string;
  },
  ussd: null | UssdDial,
): PayCodeView => ({
  branchId: code.branchId,
  branchName: code.branch.name,
  businessName: code.branch.business.name,
  path: `/shop/${code.token}`,
  serial: code.serial,
  since: code.createdAt.toISOString(),
  ussd,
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
  const ussd = await dialOf(tx, businessId);
  if (found) return toView(found, ussd);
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
    ussd,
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
    requireTrading(actor);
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
          business: { select: { logoKey: true, name: true, status: true } },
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
    hasItems: await withTenant(code.businessId, (tx) => hasShopItems(tx, code)),
    logoUrl: pictureUrl(code.branch.business.logoKey),
    maxAmount: String((await setting("pay.shop_code_max_cedis")) * 100),
    minAmount: MIN_PESEWAS.toString(),
    paused: await providerPaused(),
  };
}

/** Reading a shop's list is free, but not for a script to copy every shop's. */
async function guardReads(): Promise<void> {
  const address = currentContext()?.ip ?? "";
  if (!(await claim(`shop-items:${address}`, 240, 60)))
    throw new AppError("RATE_LIMITED", "shop items from one address");
}

/** What a customer can pick at a shop: what they typed for, or what was bought lately. */
export async function findShopItems(
  token: string,
  search?: string,
): Promise<ShopItems> {
  await guardReads();
  const code = await shopOf(token);
  return withTenant(code.businessId, (tx) => shopItems(tx, code, search));
}

/** What the things a customer picked come to. */
export async function quoteShopBasket(
  token: string,
  items: readonly ShopBasketLine[],
): Promise<ShopBasketView> {
  await guardReads();
  const code = await shopOf(token);
  return withTenant(code.businessId, async (tx) =>
    basketView(await priceShopBasket(tx, code, items)),
  );
}

/** The least and the most, in pesewas, a customer may pay a shop in one go by typing an amount. */
export async function shopAmountLimits(): Promise<{
  least: bigint;
  most: bigint;
}> {
  return {
    least: MIN_PESEWAS,
    most: BigInt(await setting("pay.shop_code_max_cedis")) * 100n,
  };
}

/**
 * Makes the sale behind an amount a customer typed for a branch, on the
 * shop's QR page or on USSD: an amount within the limits, at a business
 * with a wallet in use, and no more of them from one branch in ten minutes
 * than the platform allows. Nothing is charged here.
 */
export async function openCustomerSale(
  businessId: string,
  branchId: string,
  amount: bigint,
  items?: readonly ShopBasketLine[],
): Promise<{ payToken: string; saleId: string }> {
  const { least, most } = await shopAmountLimits();
  if (amount < least || amount > most)
    throw new AppError("VALIDATION_FAILED", "amount outside what is taken");
  const recent = await opsDb.sale.count({
    where: {
      branchId,
      businessId,
      occurredAt: { gte: new Date(Date.now() - TEN_MINUTES_MS) },
      source: "CUSTOMER_INITIATED",
    },
  });
  if (recent >= (await setting("pay.prompts_per_10_minutes.shop_code")))
    throw new AppError("PAYMENT_RATE_LIMITED", `branch ${branchId}`);

  const [waitMinutes, capMinutes] = [
    await setting("sale.digital_expiry_minutes"),
    await setting("sale.digital_hard_cap_minutes"),
  ];
  return withTenant(businessId, async (tx) => {
    // INV-15: only an approved business, at an open branch, takes a payment.
    const branch = await tx.branch.findFirst({
      select: {
        business: { select: { status: true, verificationDueAt: true } },
        status: true,
      },
      where: { businessId, id: branchId },
    });
    if (
      branch?.status !== "OPEN" ||
      businessStanding(
        branch.business.status,
        branch.business.verificationDueAt,
      ) !== "OPEN" ||
      !(await takesMobileMoney(tx, businessId))
    )
      throw new AppError("NO_ACTIVE_SETTLEMENT_ACCOUNT", `shop ${businessId}`);
    // Before a sale is made that nothing could then pay.
    await refuseWhileSuspended(tx, businessId);
    const basket =
      items && (await priceShopBasket(tx, { branchId, businessId }, items));
    // They agreed to what they were shown, and to nothing else.
    if (basket && basket.total !== amount)
      throw new AppError("AMOUNT_MISMATCH", "a price or a tax has changed");
    return createCustomerSale(tx, {
      amount,
      basket,
      branchId,
      businessId,
      capMinutes,
      waitMinutes,
    });
  });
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
    items?: readonly ShopBasketLine[] | undefined;
    msisdn: string;
    network: PayerNetwork;
    optIn?: boolean | undefined;
  },
): Promise<{ payToken: string }> {
  const code = await shopOf(token);
  // Before a sale is made that nothing could then pay.
  await refuseWhilePaused();
  await guardPrompts(null, input.msisdn, currentContext()?.ip ?? null);
  const { payToken } = await openCustomerSale(
    code.businessId,
    code.branchId,
    input.amount,
    input.items,
  );
  await startAttempt(
    payToken,
    { msisdn: input.msisdn, network: input.network, optIn: input.optIn },
    "QR_STATIC",
  );
  return { payToken };
}

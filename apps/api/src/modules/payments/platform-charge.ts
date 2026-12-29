import {
  AppError,
  type ChargePaper,
  maskWallet,
  newToken,
  type PayView,
  receiptPaper,
  type SmsPurchaseView,
} from "@omari/core";
import { randomInt } from "node:crypto";

import type { PlatformChargeKind } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { requireTrading, withActor } from "../../platform/authz";
import { opsDb, type Tx, withTenant } from "../../platform/db";
import { setting } from "../../platform/settings";
import { addCredits, senderNamePaid } from "../messaging";
import { siteContact } from "../../platform/site-contact";
import { coversOf, paySubscription } from "../plans";
import { type AttemptStatus, payState } from "./domain/pay-state";
import { appendEvent } from "../../platform/outbox";

/*
 * What a business pays Omari itself for (design 7.21, 7.25): SMS credits,
 * its plan, a sender name of its own, and sending through its own SMS
 * account. It is paid on the web, by mobile money, on
 * the same page and through the same confirmation as a sale, but into
 * Omari's own account at the provider: it is never part of the business's
 * takings or its payouts.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/**
 * The payee a payment to Omari itself names: no business's wallet. A
 * provider's adapter reads it as "no split, the platform's own account".
 */
export const PLATFORM_PAYEE = "omari_platform";

/** How long a purchase waits to be paid before it lapses. */
const OPEN_FOR_MS = 24 * 3_600_000;

/** The charge a pay token opens, when it opens one: only what scopes the request. */
export async function chargeByToken(
  payToken: string,
): Promise<{ businessId: string; platformChargeId: string } | null> {
  const charge = await opsDb.platformCharge.findUnique({
    select: { businessId: true, id: true },
    where: { payToken },
  });
  return (
    charge && { businessId: charge.businessId, platformChargeId: charge.id }
  );
}

const stateOf = (
  charge: { expiresAt: Date; status: "CANCELLED" | "OPEN" | "PAID" },
  last: AttemptStatus | null,
  now: Date,
) =>
  payState(
    {
      expiresAt: charge.expiresAt,
      status:
        charge.status === "OPEN"
          ? "AWAITING_PAYMENT"
          : charge.status === "PAID"
            ? "COMPLETED"
            : "CANCELLED",
    },
    last,
    now,
  );

/** What was bought, as the payment page lists it. */
function wordOf(charge: {
  credits: null | number;
  kind: PlatformChargeKind;
  plan: { name: string } | null;
  senderName: null | string;
}): string {
  switch (charge.kind) {
    case "OWN_SMS":
      return "Sending through your own SMS account";
    case "SENDER_NAME":
      return `Sender name ${charge.senderName ?? ""}`.trim();
    case "SMS_CREDITS":
      return `${(charge.credits ?? 0).toLocaleString("en-GH")} SMS credits`;
    case "SUBSCRIPTION":
      return `${charge.plan?.name ?? "Omari"} plan, one month`;
  }
}

/** A charge with where its payment stands, for the payment page. */
export async function readCharge(
  tx: Tx,
  platformChargeId: string,
  now: Date = new Date(),
): Promise<{ amount: bigint; view: PayView } | null> {
  const charge = await tx.platformCharge.findFirst({
    include: { plan: { select: { name: true } } },
    where: { id: platformChargeId },
  });
  if (!charge) return null;
  const last = await tx.paymentAttempt.findFirst({
    orderBy: { initiatedAt: "desc" },
    select: { awaitingCode: true, status: true },
    where: { platformChargeId },
  });
  return {
    amount: charge.amount,
    view: {
      amount: charge.amount.toString(),
      // The money goes to Omari, and the page says so.
      business: "Omari",
      logoUrl: null,
      items: [
        {
          count: "1000",
          lineTotal: charge.amount.toString(),
          name: wordOf(charge),
        },
      ],
      ...(last?.awaitingCode ? { needsCode: true as const } : {}),
      number: charge.number,
      paused: (await setting("pay.provider_paused")) === 1,
      purpose: "PLATFORM",
      receiptPath:
        charge.status === "PAID"
          ? receiptPaper(`/pay/${charge.payToken}`)
          : null,
      saleTotal: charge.amount.toString(),
      state: stateOf(charge, last?.status ?? null, now),
    },
  };
}

/**
 * What a charge's invoice and receipt print, for whoever holds its link.
 * A token that opens anything else, such as a shop's sale, has none.
 */
export async function chargePaper(payToken: string): Promise<ChargePaper> {
  const found = await chargeByToken(payToken);
  if (!found) throw new AppError("NOT_FOUND", "no such invoice");
  const contact = await siteContact(opsDb);
  return withTenant(found.businessId, async (tx) => {
    const charge = await tx.platformCharge.findFirstOrThrow({
      include: { plan: { select: { name: true } } },
      where: { id: found.platformChargeId },
    });
    const business = await tx.business.findUniqueOrThrow({
      select: { name: true, tin: true },
      where: { id: found.businessId },
    });
    const paid = await tx.paymentAttempt.findFirst({
      orderBy: { confirmedAt: "desc" },
      select: {
        payerMsisdn: true,
        payerNetwork: true,
        providerReference: true,
      },
      where: { platformChargeId: charge.id, status: "SUCCEEDED" },
    });
    return {
      amount: charge.amount.toString(),
      business,
      contact,
      covers: coversOf(charge),
      createdAt: charge.createdAt.toISOString(),
      item: wordOf(charge),
      number: charge.number,
      paidAt: charge.paidAt?.toISOString() ?? null,
      paidBy:
        charge.status === "PAID" && paid
          ? {
              from: maskWallet(paid.payerMsisdn),
              network: paid.payerNetwork,
              reference: paid.providerReference,
            }
          : null,
      state:
        charge.status === "OPEN" && charge.expiresAt <= new Date()
          ? "EXPIRED"
          : charge.status,
    };
  });
}

/**
 * Marks a charge paid and gives what it bought, once, in the caller's
 * transaction. Returns false, changing nothing, when the charge is not
 * open any more: money that still arrives for it is for a person to look at.
 * One started in time and confirmed after it lapsed is still taken.
 */
export async function completeCharge(
  tx: Tx,
  platformChargeId: string,
  now: Date,
): Promise<boolean> {
  const claimed = await tx.platformCharge.updateMany({
    data: { paidAt: now, status: "PAID" },
    where: { id: platformChargeId, status: "OPEN" },
  });
  if (claimed.count === 0) return false;
  const charge = await tx.platformCharge.findFirstOrThrow({
    where: { id: platformChargeId },
  });
  // Said with the business named: a payment is confirmed across businesses.
  await tx.$executeRaw`SELECT set_config('app.business_id', ${charge.businessId}, true)`;
  await appendEvent(tx, {
    aggregateId: charge.id,
    aggregateType: "platform_charge",
    payload: { businessId: charge.businessId },
    type: "charge.paid",
  });
  if (charge.kind === "SUBSCRIPTION") {
    await paySubscription(tx, charge, now);
    return true;
  }
  if (charge.kind === "SENDER_NAME") {
    await senderNamePaid(tx, charge);
    return true;
  }
  // The paid charge is itself what opens it.
  if (charge.kind === "OWN_SMS") return true;
  await addCredits(tx, "PURCHASE", {
    actorId: charge.createdBy,
    businessId: charge.businessId,
    credits: BigInt(charge.credits ?? 0),
    note: `Purchase ${charge.number}`,
    reference: charge.id,
  });
  return true;
}

const toView = (
  charge: {
    amount: bigint;
    credits: null | number;
    expiresAt: Date;
    id: string;
    number: string;
    payToken: string;
    status: "CANCELLED" | "OPEN" | "PAID";
  },
  now: Date,
): SmsPurchaseView => ({
  amount: charge.amount.toString(),
  credits: charge.credits ?? 0,
  id: charge.id,
  number: charge.number,
  payPath: `/pay/${charge.payToken}`,
  state:
    charge.status === "OPEN" && charge.expiresAt <= now
      ? "EXPIRED"
      : charge.status,
});

/**
 * Starts the purchase of a pack of SMS credits (design 7.21). It makes
 * something to pay, at the pack's price as it stands now, and answers with
 * where to pay it: nothing is given until the payment is confirmed. The
 * same id sent twice is one purchase.
 */
export const buySmsCredits = (
  session: Session,
  businessId: string,
  input: { id: string; packId: string },
): Promise<SmsPurchaseView> =>
  withActor(session, businessId, "sms_credits.buy", async (tx, actor) => {
    requireTrading(actor);
    const now = new Date();
    const again = await tx.platformCharge.findFirst({
      where: { businessId, id: input.id },
    });
    if (again) return toView(again, now);
    const pack = await tx.smsCreditPack.findFirst({
      where: { active: true, id: input.packId },
    });
    if (!pack) throw new AppError("NOT_FOUND", "no such pack on sale");
    const charge = await tx.platformCharge.create({
      data: {
        amount: pack.price,
        businessId,
        createdBy: actor.membershipId,
        credits: pack.credits,
        expiresAt: new Date(now.getTime() + OPEN_FOR_MS),
        id: input.id,
        kind: "SMS_CREDITS",
        number: `P-${String(randomInt(1_000_000)).padStart(6, "0")}`,
        packId: pack.id,
        payToken: newToken(),
      },
    });
    await writeAudit(tx, {
      action: "sms_credits.purchase_started",
      actor: { id: actor.personId, type: "PERSON" },
      after: { amount: pack.price.toString(), credits: pack.credits },
      realm: actor.via,
      resource: { id: charge.id, type: "platform_charge" },
    });
    return toView(charge, now);
  });

/** A purchase, as it stands: for the screen that waits for it to be paid. */
export const smsPurchase = (
  session: Session,
  businessId: string,
  chargeId: string,
): Promise<SmsPurchaseView> =>
  withActor(session, businessId, "sms_credits.buy", async (tx) => {
    const charge = await tx.platformCharge.findFirst({
      where: { businessId, id: chargeId },
    });
    if (!charge) throw new AppError("NOT_FOUND", "no such purchase");
    return toView(charge, new Date());
  });

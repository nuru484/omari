import { AppError, newId, newToken, type RepaymentView } from "@omari/core";
import { randomInt } from "node:crypto";

import { takesMobileMoney } from "../../platform/collection";
import { writeAudit } from "../../platform/audit";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { setting } from "../../platform/settings";
import { LIVE_ATTEMPT } from "./domain/pay-state";
import { lastAttemptOf } from "./repayment-link";

/*
 * Links for paying what a customer owes (design 7.17, scenario S11). A
 * member who may collect credit makes a link for a customer's balance, or
 * part of it, and passes it on; the customer pays on the payment page, and
 * the provider's confirmation writes a verified payment in their credit
 * book. One link a customer is in use at a time.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const DAY_MS = 24 * 3_600_000;

/** The customer's credit and the link in use, if one is. */
async function viewOf(
  tx: Tx,
  businessId: string,
  customerId: string,
  now: Date,
): Promise<RepaymentView> {
  const customer = await tx.customer.findFirst({
    select: { balance: true, id: true, name: true },
    where: { businessId, id: customerId },
  });
  if (!customer) throw new AppError("NOT_FOUND", "no such customer");
  const link = await tx.creditRepayment.findFirst({
    where: { businessId, customerId, expiresAt: { gt: now }, status: "OPEN" },
  });
  const last = link ? await lastAttemptOf(tx, link.id) : null;
  return {
    balance: customer.balance.toString(),
    customer: { id: customer.id, name: customer.name },
    link: link && {
      amount: link.amount.toString(),
      expiresAt: link.expiresAt.toISOString(),
      number: link.number,
      path: `/pay/${link.payToken}`,
      state: last && LIVE_ATTEMPT.includes(last.status) ? "PAYING" : "WAITING",
    },
  };
}

/**
 * Ends the customer's open link, if they have one. Refused while a payment
 * for it is in progress: the customer may be approving it this second.
 */
async function endOpenLink(
  tx: Tx,
  businessId: string,
  customerId: string,
): Promise<boolean> {
  const open = await tx.creditRepayment.findFirst({
    select: { id: true },
    where: { businessId, customerId, status: "OPEN" },
  });
  if (!open) return false;
  const last = await lastAttemptOf(tx, open.id);
  if (last && LIVE_ATTEMPT.includes(last.status))
    throw new AppError("ATTEMPT_IN_PROGRESS");
  await tx.creditRepayment.updateMany({
    data: { status: "CANCELLED" },
    where: { businessId, id: open.id, status: "OPEN" },
  });
  return true;
}

/** What a customer owes, and their repayment link if one is in use. */
export const repaymentOf = (
  session: Session,
  businessId: string,
  customerId: string,
): Promise<RepaymentView> =>
  withActor(session, businessId, "credit.collect", (tx) =>
    viewOf(tx, businessId, customerId, new Date()),
  );

/**
 * Makes a link for what a customer owes, or for `amount` of it, replacing
 * any link they had. Never for more than they owe, and only where the
 * business has a wallet in use for the money to go to.
 */
export const askRepayment = (
  session: Session,
  businessId: string,
  customerId: string,
  amount: bigint | undefined,
): Promise<RepaymentView> =>
  withActor(session, businessId, "credit.collect", async (tx, actor) => {
    requireTrading(actor);
    const now = new Date();
    // The customer's row is locked: two members asking at once make one link.
    const [customer] = await tx.$queryRaw<{ balance: bigint }[]>`
      SELECT balance FROM customer
      WHERE business_id = ${businessId}::uuid AND id = ${customerId}::uuid
      FOR UPDATE`;
    if (!customer) throw new AppError("NOT_FOUND", "no such customer");
    if (customer.balance <= 0n)
      throw new AppError("CONFLICT", "the customer owes nothing");
    const asked = amount ?? customer.balance;
    if (asked <= 0n || asked > customer.balance)
      throw new AppError("VALIDATION_FAILED", "more than the customer owes");
    if (!(await takesMobileMoney(tx, businessId)))
      throw new AppError("NO_ACTIVE_SETTLEMENT_ACCOUNT", `shop ${businessId}`);

    await makeLink(tx, actor, customerId, asked, now);
    return viewOf(tx, businessId, customerId, now);
  });

/** Ends the customer's link, if any, and makes one for `amount`. Returns its pay token. */
async function makeLink(
  tx: Tx,
  actor: Pick<Actor, "businessId" | "membershipId" | "personId" | "via">,
  customerId: string,
  amount: bigint,
  now: Date,
  invoiceId: null | string = null,
): Promise<string> {
  const { businessId } = actor;
  await endOpenLink(tx, businessId, customerId);
  const id = newId();
  const number = `R-${String(randomInt(1_000_000)).padStart(6, "0")}`;
  const payToken = newToken();
  await tx.creditRepayment.create({
    data: {
      amount,
      businessId,
      createdBy: actor.membershipId,
      customerId,
      expiresAt: new Date(
        now.getTime() + (await setting("credit.link_days")) * DAY_MS,
      ),
      id,
      invoiceId,
      number,
      payToken,
    },
  });
  await writeAudit(tx, {
    action: "credit.repayment_link_made",
    actor: { id: actor.personId, type: "PERSON" },
    after: { amount: amount.toString(), customerId, number },
    realm: actor.via,
    resource: { id, type: "credit_repayment" },
  });
  return payToken;
}

/** The link in use for a customer that a reminder can carry: one that asks for no more than they owe. */
export async function linkInUse(
  tx: Tx,
  businessId: string,
  customerId: string,
  balance: bigint,
  now: Date,
): Promise<null | string> {
  const open = await tx.creditRepayment.findFirst({
    select: { amount: true, payToken: true },
    where: { businessId, customerId, expiresAt: { gt: now }, status: "OPEN" },
  });
  return open && open.amount <= balance ? open.payToken : null;
}

/**
 * The pay token a reminder carries: the link in use where it still fits
 * what is owed, a new one for all of it where the business has a wallet,
 * and none where it takes no mobile money. A link someone is paying this
 * second is left alone and carried as it is.
 */
export async function linkForReminder(
  tx: Tx,
  actor: Pick<Actor, "businessId" | "membershipId" | "personId" | "via">,
  customerId: string,
  balance: bigint,
  now: Date,
): Promise<null | string> {
  const { businessId } = actor;
  const inUse = await linkInUse(tx, businessId, customerId, balance, now);
  if (inUse) return inUse;
  if (!(await takesMobileMoney(tx, businessId))) return null;
  try {
    return await makeLink(tx, actor, customerId, balance, now);
  } catch (error) {
    if (error instanceof AppError && error.code === "ATTEMPT_IN_PROGRESS") {
      const paying = await tx.creditRepayment.findFirst({
        select: { payToken: true },
        where: { businessId, customerId, status: "OPEN" },
      });
      return paying?.payToken ?? null;
    }
    throw error;
  }
}

/** Ends the customer's link: it opens nothing from now on. */
export const cancelRepayment = (
  session: Session,
  businessId: string,
  customerId: string,
): Promise<RepaymentView> =>
  withActor(session, businessId, "credit.collect", async (tx, actor) => {
    requireTrading(actor);
    if (await endOpenLink(tx, businessId, customerId))
      await writeAudit(tx, {
        action: "credit.repayment_link_cancelled",
        actor: { id: actor.personId, type: "PERSON" },
        after: { customerId },
        realm: actor.via,
        resource: { id: customerId, type: "customer" },
      });
    return viewOf(tx, businessId, customerId, new Date());
  });

/**
 * The pay token of a link for what is left on an invoice, made as its
 * customer presses Pay: the one in use while it still asks for that, a new
 * one otherwise. One somebody is paying this second is given back as it is.
 */
export async function linkForInvoice(
  tx: Tx,
  invoice: {
    businessId: string;
    /** Who made the invoice, and so asked for its money. */
    createdBy: string;
    customerId: string;
    invoiceId: string;
    left: bigint;
  },
  now: Date = new Date(),
): Promise<string> {
  const { businessId, customerId, invoiceId } = invoice;
  // Two presses at once make one link.
  const [customer] = await tx.$queryRaw<{ balance: bigint }[]>`
    SELECT balance FROM customer
    WHERE business_id = ${businessId}::uuid AND id = ${customerId}::uuid
    FOR UPDATE`;
  const owed = customer?.balance ?? 0n;
  const amount = invoice.left < owed ? invoice.left : owed;
  if (amount <= 0n) throw new AppError("CONFLICT", "nothing is owed");
  const open = await tx.creditRepayment.findFirst({
    select: { amount: true, id: true, invoiceId: true, payToken: true },
    where: { businessId, customerId, expiresAt: { gt: now }, status: "OPEN" },
  });
  if (open) {
    const last = await lastAttemptOf(tx, open.id);
    if (
      (open.invoiceId === invoiceId && open.amount === amount) ||
      (last && LIVE_ATTEMPT.includes(last.status))
    )
      return open.payToken;
  }
  const member = await tx.membership.findUniqueOrThrow({
    select: { personId: true },
    where: { businessId_id: { businessId, id: invoice.createdBy } },
  });
  return makeLink(
    tx,
    {
      businessId,
      membershipId: invoice.createdBy,
      personId: member.personId,
      via: "WEB",
    },
    customerId,
    amount,
    now,
    invoiceId,
  );
}

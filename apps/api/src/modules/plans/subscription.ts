import {
  AppError,
  type InvoiceView,
  Money,
  newId,
  newToken,
  type SubscriptionStatus,
  type SubscriptionView,
} from "@omari/core";
import { randomInt } from "node:crypto";

import { writeAudit } from "../../platform/audit";
import { withActor } from "../../platform/authz";
import { env } from "../../platform/config";
import { opsDb, type Tx } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { setting } from "../../platform/settings";
import { type Sms, sendSms } from "../../platform/sms";
import { appendEvent } from "../../platform/outbox";

/*
 * Subscriptions (design 4.6, 7.25, build plan 8.2): a trial from sign-up,
 * then a month at a time, paid on the web. TRIAL and ACTIVE run to the day
 * paid through; PAST_DUE keeps everything for the grace days; SUSPENDED
 * turns off mobile money and messages to customers, and nothing else.
 */

const DAY_MS = 86_400_000;
/** How long an invoice can be paid before a new one is raised in its place. */
const INVOICE_OPEN_DAYS = 45;

/** The same day of the next month, or that month's last day where it has none. */
export function monthAfter(from: Date): Date {
  const next = new Date(from);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const last = new Date(
    Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0),
  ).getUTCDate();
  next.setUTCDate(Math.min(from.getUTCDate(), last));
  return next;
}

interface Held {
  paid_through: Date | null;
  plan_id: string;
  status: SubscriptionStatus;
}

/**
 * The business's subscription, held for this transaction: a payment and the
 * cycle take turns. A business made before subscriptions, or a test shop,
 * gets its row here, on the plan new businesses start on.
 */
async function held(tx: Tx, businessId: string): Promise<Held> {
  await tx.$executeRaw`
    INSERT INTO subscription (business_id, plan_id)
    SELECT ${businessId}::uuid, id FROM plan WHERE is_default
    ON CONFLICT DO NOTHING`;
  const [row] = await tx.$queryRaw<Held[]>`
    SELECT status::text AS status, paid_through, plan_id FROM subscription
    WHERE business_id = ${businessId}::uuid FOR UPDATE`;
  if (!row) throw new Error("subscription vanished under its lock");
  return row;
}

/** A person at Omari who caused a change, and why. */
export interface ByOperator {
  operatorId: string;
  reason: string;
}

async function move(
  tx: Tx,
  businessId: string,
  from: Held,
  to: { paidThrough: Date | null; status: SubscriptionStatus },
  why: string,
  by?: ByOperator,
): Promise<void> {
  await tx.subscription.update({
    data: { paidThrough: to.paidThrough, status: to.status },
    where: { businessId },
  });
  await writeAudit(tx, {
    action: `subscription.${why}`,
    actor: by
      ? { id: by.operatorId, type: "OPERATOR" }
      : { id: null, type: "SYSTEM" },
    after: {
      paidThrough: to.paidThrough?.toISOString() ?? null,
      status: to.status,
    },
    before: {
      paidThrough: from.paid_through?.toISOString() ?? null,
      status: from.status,
    },
    ...(by ? { reason: by.reason } : {}),
    realm: by ? "CONSOLE" : "SYSTEM",
    resource: { id: businessId, type: "business" },
  });
}

const payLink = (token: string) =>
  `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/pay/${token}`;

const dayWords = (day: Date) =>
  day.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "Africa/Accra",
    year: "numeric",
  });

/** The owner's number and the business's name, for a notice. */
async function ownerOf(tx: Tx, businessId: string) {
  const owner = await tx.membership.findFirst({
    select: { business: { select: { name: true } }, person: true },
    where: { businessId, role: "OWNER", status: "ACTIVE" },
  });
  return owner && { business: owner.business.name, phone: owner.person.phone };
}

/** An event of the subscription, which the owner is told about. */
async function tell(
  tx: Tx,
  businessId: string,
  aggregateId: string,
  what: "invoiced" | "past_due" | "suspended",
): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
  await appendEvent(tx, {
    aggregateId,
    aggregateType: "subscription",
    payload: { businessId },
    type: `subscription.${what}`,
  });
}

/** Raises the next month's invoice at the plan's price as it stands now. */
const raiseInvoice = (
  tx: Tx,
  businessId: string,
  plan: { id: string; price: bigint },
  /** When the month it is for starts, which is the day it is due. */
  from: Date,
  now: Date,
) =>
  tx.platformCharge.create({
    data: {
      amount: plan.price,
      businessId,
      coversFrom: from,
      coversTo: monthAfter(from),
      createdBy: null,
      expiresAt: new Date(now.getTime() + INVOICE_OPEN_DAYS * DAY_MS),
      id: newId(),
      kind: "SUBSCRIPTION",
      number: `P-${String(randomInt(1_000_000)).padStart(6, "0")}`,
      payToken: newToken(),
      planId: plan.id,
    },
  });

/** The invoice that can be paid now, if there is one. */
export const openInvoice = (tx: Tx, businessId: string, now: Date) =>
  tx.platformCharge.findFirst({
    orderBy: { createdAt: "desc" },
    where: {
      businessId,
      expiresAt: { gt: now },
      kind: "SUBSCRIPTION",
      status: "OPEN",
    },
  });

interface Terms {
  graceDays: number;
  invoiceDays: number;
  trialDays: number;
}

/**
 * Moves one business's subscription on to where today leaves it, and says
 * what the owner should be texted. Run again, it changes nothing more.
 */
async function step(
  tx: Tx,
  businessId: string,
  now: Date,
  terms: Terms,
): Promise<Sms[]> {
  const sub = await held(tx, businessId);
  if (sub.status === "CANCELLED") return [];
  if (!sub.paid_through) {
    await move(
      tx,
      businessId,
      sub,
      {
        paidThrough: new Date(now.getTime() + terms.trialDays * DAY_MS),
        status: "TRIAL",
      },
      "trial_started",
    );
    return [];
  }
  const plan = await tx.plan.findUniqueOrThrow({
    select: { id: true, name: true, price: true },
    where: { id: sub.plan_id },
  });
  const paidThrough = sub.paid_through;

  // A free plan renews itself, and an invoice raised under a plan that
  // cost something is no longer owed.
  if (plan.price === 0n) {
    await tx.platformCharge.updateMany({
      data: { status: "CANCELLED" },
      where: { businessId, kind: "SUBSCRIPTION", status: "OPEN" },
    });
    if (
      paidThrough > now &&
      sub.status !== "PAST_DUE" &&
      sub.status !== "SUSPENDED"
    )
      return [];
    await move(
      tx,
      businessId,
      sub,
      {
        paidThrough: monthAfter(paidThrough > now ? paidThrough : now),
        status: "ACTIVE",
      },
      "renewed_free",
    );
    return [];
  }

  const sms: Sms[] = [];
  const owner = await ownerOf(tx, businessId);
  let invoice = await openInvoice(tx, businessId, now);
  if (
    !invoice &&
    paidThrough.getTime() - terms.invoiceDays * DAY_MS <= now.getTime()
  ) {
    invoice = await raiseInvoice(
      tx,
      businessId,
      plan,
      paidThrough > now ? paidThrough : now,
      now,
    );
    await tell(tx, businessId, invoice.id, "invoiced");
    if (owner)
      sms.push({
        text: `Omari: ${owner.business}'s ${plan.name} plan ${paidThrough > now ? `is due on ${dayWords(paidThrough)}` : "is due"}: ${Money.format(Money.of(plan.price))}. Pay at ${payLink(invoice.payToken)}`,
        to: owner.phone,
      });
  }
  let status = sub.status;
  if ((status === "TRIAL" || status === "ACTIVE") && paidThrough <= now) {
    await move(
      tx,
      businessId,
      sub,
      { paidThrough, status: "PAST_DUE" },
      "past_due",
    );
    status = "PAST_DUE";
    await tell(tx, businessId, businessId, "past_due");
  }
  if (
    status === "PAST_DUE" &&
    paidThrough.getTime() + terms.graceDays * DAY_MS <= now.getTime()
  ) {
    await move(
      tx,
      businessId,
      { ...sub, status },
      { paidThrough, status: "SUSPENDED" },
      "suspended",
    );
    await tell(tx, businessId, businessId, "suspended");
    if (owner && invoice)
      sms.push({
        text: `Omari: mobile money and messages to customers are off for ${owner.business} until its plan is paid at ${payLink(invoice.payToken)}. Cash and credit still work.`,
        to: owner.phone,
      });
  }
  return sms;
}

/**
 * Moves on every subscription that has something due: a trial to start, an
 * invoice to raise, paid time that has run out, grace that has. Run every
 * hour. A suspended business whose invoice is still open is left alone.
 */
export async function cycleSubscriptions(
  scope?: { businessId: string },
  now: Date = new Date(),
): Promise<{ businesses: number }> {
  const terms: Terms = {
    graceDays: await setting("subscription.grace_days"),
    invoiceDays: await setting("subscription.invoice_days"),
    trialDays: await setting("subscription.trial_days"),
  };
  const only = scope?.businessId ?? null;
  const soon = new Date(now.getTime() + terms.invoiceDays * DAY_MS);
  // ponytail: 500 an hour, the longest overdue first; page through them in
  // one run when more than that fall due in an hour.
  const due = await opsDb.$queryRaw<{ id: string }[]>`
    SELECT b.id FROM business b
    LEFT JOIN subscription s ON s.business_id = b.id
    WHERE b.status NOT IN ('REJECTED', 'CLOSED')
      AND (${only}::uuid IS NULL OR b.id = ${only}::uuid)
      AND (s.status IS NULL OR s.status <> 'CANCELLED')
      AND (s.paid_through IS NULL OR s.paid_through <= ${soon})
      AND NOT (s.status = 'SUSPENDED' AND EXISTS (
        SELECT 1 FROM platform_charge c
        WHERE c.business_id = b.id AND c.kind = 'SUBSCRIPTION'
          AND c.status = 'OPEN' AND c.expires_at > ${now}))
    ORDER BY s.paid_through NULLS FIRST, b.id
    LIMIT 500`;
  for (const { id } of due) {
    const notices = await opsDb.$transaction((tx) => step(tx, id, now, terms));
    // Texted after the change is kept. A text that fails is not tried
    // again: the owner sees the invoice on the web all the same.
    for (const notice of notices)
      await sendSms(notice).catch((error: unknown) => {
        reportError(error, { businessId: id }, "subscription notice not sent");
      });
  }
  return { businesses: due.length };
}

/**
 * A month paid: from the end of the time it had, or from now for a business
 * that had been suspended, so a month paid is a month of use. In the
 * transaction that marked the invoice paid.
 */
export async function paySubscription(
  tx: Tx,
  /** The invoice paid. */
  { businessId, id }: { businessId: string; id: string },
  now: Date,
  by?: ByOperator,
): Promise<void> {
  const sub = await held(tx, businessId);
  // ponytail: a payment that lands after the business closed is kept and
  // changes nothing; a refund waits for refunds (design 8.2).
  if (sub.status === "CANCELLED") return;
  const from =
    sub.status === "SUSPENDED" || !sub.paid_through ? now : sub.paid_through;
  let paidThrough = monthAfter(from);
  let coversFrom = from;
  if (paidThrough <= now) {
    paidThrough = monthAfter(now);
    coversFrom = now;
  }
  // The month it bought, which a late payment moved from the one invoiced.
  await tx.platformCharge.updateMany({
    data: { coversFrom, coversTo: paidThrough },
    where: { businessId, id },
  });
  await move(
    tx,
    businessId,
    sub,
    { paidThrough, status: "ACTIVE" },
    by ? "payment_recorded" : "paid",
    by,
  );
}

/**
 * A month paid some other way, recorded by a person at Omari with how: the
 * open invoice is marked paid, or one is raised at the plan's price and
 * marked paid, so the month is on the record like any other.
 */
export async function recordPayment(
  tx: Tx,
  businessId: string,
  now: Date,
  by: ByOperator,
): Promise<void> {
  const sub = await held(tx, businessId);
  if (sub.status === "CANCELLED")
    throw new AppError("CONFLICT", "the business is closed");
  const plan = await tx.plan.findUniqueOrThrow({
    select: { id: true, price: true },
    where: { id: sub.plan_id },
  });
  if (plan.price === 0n)
    throw new AppError("CONFLICT", "the business's plan is free");
  const invoice =
    (await openInvoice(tx, businessId, now)) ??
    (await raiseInvoice(tx, businessId, plan, now, now));
  await tx.platformCharge.updateMany({
    data: { paidAt: now, status: "PAID" },
    where: { businessId, id: invoice.id, status: "OPEN" },
  });
  await paySubscription(tx, { businessId, id: invoice.id }, now, by);
}

/**
 * Days given, by a person at Omari: added to the time the business has, or
 * from now where that has run out. A trial stays a trial.
 */
export async function giveTime(
  tx: Tx,
  businessId: string,
  days: number,
  now: Date,
  by: ByOperator,
): Promise<void> {
  const sub = await held(tx, businessId);
  if (sub.status === "CANCELLED")
    throw new AppError("CONFLICT", "the business is closed");
  const from =
    sub.paid_through && sub.paid_through > now ? sub.paid_through : now;
  await move(
    tx,
    businessId,
    sub,
    {
      paidThrough: new Date(from.getTime() + days * DAY_MS),
      status: sub.status === "TRIAL" ? "TRIAL" : "ACTIVE",
    },
    "time_given",
    by,
  );
}

/** The month an invoice is for, where it is for one. */
export const coversOf = (charge: {
  coversFrom: Date | null;
  coversTo: Date | null;
}): InvoiceView["covers"] =>
  charge.coversFrom && charge.coversTo
    ? {
        from: charge.coversFrom.toISOString(),
        to: charge.coversTo.toISOString(),
      }
    : null;

const invoiceView = (
  charge: {
    amount: bigint;
    coversFrom: Date | null;
    coversTo: Date | null;
    createdAt: Date;
    expiresAt: Date;
    id: string;
    number: string;
    paidAt: Date | null;
    payToken: string;
    plan: { name: string } | null;
    status: "CANCELLED" | "OPEN" | "PAID";
  },
  now: Date,
): InvoiceView => ({
  amount: charge.amount.toString(),
  covers: coversOf(charge),
  createdAt: charge.createdAt.toISOString(),
  id: charge.id,
  number: charge.number,
  paidAt: charge.paidAt?.toISOString() ?? null,
  payPath: `/pay/${charge.payToken}`,
  plan: charge.plan?.name ?? "",
  state:
    charge.status === "OPEN" && charge.expiresAt <= now
      ? "EXPIRED"
      : charge.status,
});

/** The plan, where paying stands, and the last twelve invoices: for the owner. */
export const subscriptionView = (
  session: { personId: string; via: "APP" | "WEB" },
  businessId: string,
): Promise<SubscriptionView> =>
  withActor(session, businessId, "subscription.manage", async (tx) => {
    const now = new Date();
    const sub = await tx.subscription.findUnique({ where: { businessId } });
    const plan = await tx.plan.findFirstOrThrow({
      where: sub ? { id: sub.planId } : { isDefault: true },
    });
    const graceDays = await setting("subscription.grace_days");
    const invoices = await tx.platformCharge.findMany({
      include: { plan: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 12,
      where: { businessId, kind: "SUBSCRIPTION" },
    });
    const paidThrough = sub?.paidThrough ?? null;
    return {
      invoices: invoices.map((charge) => invoiceView(charge, now)),
      paidThrough: paidThrough?.toISOString() ?? null,
      plan: {
        feeBasisPoints: plan.feeBasisPoints,
        maxBranches: plan.maxBranches,
        maxStaff: plan.maxStaff,
        name: plan.name,
        price: plan.price.toString(),
        smsAllowance: sub?.smsAllowance ?? plan.smsAllowance,
      },
      status: sub?.status ?? "TRIAL",
      suspendsAt:
        sub?.status === "PAST_DUE" && paidThrough
          ? new Date(paidThrough.getTime() + graceDays * DAY_MS).toISOString()
          : null,
    };
  });

/** Refuses what a suspended subscription turns off: a new mobile money payment. */
export async function refuseWhileSuspended(
  tx: Tx,
  businessId: string,
): Promise<void> {
  const sub = await tx.subscription.findUnique({
    select: { status: true },
    where: { businessId },
  });
  if (sub?.status === "SUSPENDED") throw new AppError("SUBSCRIPTION_SUSPENDED");
}

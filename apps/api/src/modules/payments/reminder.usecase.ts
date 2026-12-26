import {
  AppError,
  type BulkReminderPreview,
  isSmsDaytime,
  Money,
  newToken,
  nextSmsDaytime,
  type ReminderPreview,
  type RemindersSent,
  reminderSmsText,
  smsStats,
  tidySms,
} from "@omari/core";

import { takesMobileMoney } from "../../platform/collection";
import { writeAudit } from "../../platform/audit";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import { env } from "../../platform/config";
import type { Tx } from "../../platform/db";
import { queueSms } from "../messaging";
import { linkForReminder, linkInUse } from "./repayment.usecase";

/*
 * Reminders of what is owed (design 7.17). The shop chooses to send one,
 * to a customer or to everyone who owes. It is a service message: it
 * needs no agreement to offers, it uses SMS credits, and it carries the
 * link to pay where the shop takes mobile money. A customer is reminded
 * at most once a day, and one written at night goes at 8 in the morning.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const DAY_MS = 24 * 3_600_000;
/** How many one press reminds: the largest debts first. */
const MOST = 200;

interface Debtor {
  balance: bigint;
  creditDueOn: Date | null;
  id: string;
  phone: string;
}

const payUrl = (token: string): string =>
  `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/pay/${token}`;

const textFor = (business: string, debtor: Debtor, token: null | string) =>
  tidySms(
    reminderSmsText({
      amount: Money.format(Money.of(debtor.balance)),
      business,
      dueOn: debtor.creditDueOn?.toISOString().slice(0, 10) ?? null,
      url: token ? payUrl(token) : null,
    }),
  );

const nameOf = async (tx: Tx, businessId: string): Promise<string> =>
  (
    await tx.business.findFirstOrThrow({
      select: { name: true },
      where: { id: businessId },
    })
  ).name;

/** When each of these customers was last reminded, if within the last day. */
async function remindedLately(
  tx: Tx,
  businessId: string,
  customerIds: string[],
  now: Date,
): Promise<Map<string, Date>> {
  const rows = await tx.smsMessage.findMany({
    orderBy: { createdAt: "asc" },
    select: { createdAt: true, customerId: true },
    where: {
      businessId,
      createdAt: { gte: new Date(now.getTime() - DAY_MS) },
      customerId: { in: customerIds },
      kind: "REMINDER",
      // One that was never sent did not reach them: it does not count.
      NOT: { sentAt: null, status: "FAILED" },
    },
  });
  return new Map(rows.map((row) => [row.customerId ?? "", row.createdAt]));
}

const available = async (tx: Tx, businessId: string): Promise<bigint> => {
  const account = await tx.smsCreditAccount.findUnique({
    where: { businessId },
  });
  return (account?.balance ?? 0n) - (account?.held ?? 0n);
};

/**
 * The text a reminder would be, without making anything, and the parts it
 * would take. It carries the link in use; where a link would be made on
 * sending, it is counted at its real length and shown as "...".
 */
async function drafted(
  tx: Tx,
  businessId: string,
  business: string,
  debtor: Debtor,
  takesMoney: boolean,
  now: Date,
): Promise<{ segments: number; text: string }> {
  const inUse = await linkInUse(tx, businessId, debtor.id, debtor.balance, now);
  const toCome = !inUse && takesMoney;
  return {
    segments: smsStats(
      textFor(business, debtor, inUse ?? (toCome ? newToken() : null)),
    ).segments,
    text: textFor(business, debtor, inUse ?? (toCome ? "..." : null)),
  };
}

const owing = (tx: Tx, businessId: string, customerId: string) =>
  tx.customer.findFirst({
    select: { balance: true, creditDueOn: true, id: true, phone: true },
    where: { anonymisedAt: null, businessId, id: customerId },
  });

/** What reminding one customer would send and cost. Nothing is made or sent. */
export const reminderPreview = (
  session: Session,
  businessId: string,
  customerId: string,
): Promise<ReminderPreview> =>
  withActor(session, businessId, "credit.collect", async (tx) => {
    const now = new Date();
    const debtor = await owing(tx, businessId, customerId);
    if (!debtor) throw new AppError("NOT_FOUND", "no such customer");
    if (debtor.balance <= 0n)
      throw new AppError("CONFLICT", "the customer owes nothing");
    const { segments, text } = await drafted(
      tx,
      businessId,
      await nameOf(tx, businessId),
      debtor,
      await takesMobileMoney(tx, businessId),
      now,
    );
    const lately = await remindedLately(tx, businessId, [customerId], now);
    return {
      available: (await available(tx, businessId)).toString(),
      credits: segments,
      remindedAt: lately.get(customerId)?.toISOString() ?? null,
      sendsAt: nextSmsDaytime(now).toISOString(),
      text,
    };
  });

/** Writes one reminder to be sent, with its link, and says so in the audit trail. */
async function remind(
  tx: Tx,
  actor: Actor,
  business: string,
  debtor: Debtor,
  now: Date,
): Promise<void> {
  const { businessId } = actor;
  const token = await linkForReminder(
    tx,
    actor,
    debtor.id,
    debtor.balance,
    now,
  );
  const message = await queueSms(tx, {
    businessId,
    customerId: debtor.id,
    kind: "REMINDER",
    notBefore: isSmsDaytime(now) ? null : nextSmsDaytime(now),
    text: textFor(business, debtor, token),
    to: debtor.phone,
  });
  await writeAudit(tx, {
    action: "credit.reminder_sent",
    actor: { id: actor.personId, type: "PERSON" },
    after: { balance: debtor.balance.toString(), customerId: debtor.id },
    realm: actor.via,
    resource: { id: message.id, type: "sms_message" },
  });
}

/**
 * Reminds one customer of what they owe. Refused for one who owes
 * nothing, one reminded in the last day, and without the credit; then
 * nothing is written, not even a link.
 */
export const sendReminder = (
  session: Session,
  businessId: string,
  customerId: string,
): Promise<RemindersSent> =>
  withActor(session, businessId, "credit.collect", async (tx, actor) => {
    requireTrading(actor);
    const now = new Date();
    // The customer's row is held: two members reminding at once remind once.
    await tx.$queryRaw`
      SELECT 1 FROM customer
      WHERE business_id = ${businessId}::uuid AND id = ${customerId}::uuid
      FOR UPDATE`;
    const debtor = await owing(tx, businessId, customerId);
    if (!debtor) throw new AppError("NOT_FOUND", "no such customer");
    if (debtor.balance <= 0n)
      throw new AppError("CONFLICT", "the customer owes nothing");
    if ((await remindedLately(tx, businessId, [customerId], now)).size > 0)
      throw new AppError("ALREADY_REMINDED");
    await remind(tx, actor, await nameOf(tx, businessId), debtor, now);
    return {
      reminded: 0,
      sendsAt: nextSmsDaytime(now).toISOString(),
      sent: 1,
    };
  });

/** Everyone who owes, the largest debts first, split by whether they were reminded today. */
async function round(tx: Tx, businessId: string, now: Date) {
  const rows = await tx.customer.findMany({
    orderBy: [{ balance: "desc" }, { id: "asc" }],
    select: { balance: true, creditDueOn: true, id: true, phone: true },
    take: MOST + 1,
    where: { anonymisedAt: null, balance: { gt: 0n }, businessId },
  });
  const page = rows.slice(0, MOST);
  const lately = await remindedLately(
    tx,
    businessId,
    page.map((row) => row.id),
    now,
  );
  return {
    due: page.filter((row) => !lately.has(row.id)),
    more: rows.length > MOST,
    reminded: lately.size,
  };
}

/** What reminding everyone who owes would come to. Nothing is made or sent. */
export const remindersPreview = (
  session: Session,
  businessId: string,
): Promise<BulkReminderPreview> =>
  withActor(session, businessId, "credit.collect", async (tx) => {
    const now = new Date();
    const { due, more, reminded } = await round(tx, businessId, now);
    const business = await nameOf(tx, businessId);
    const takesMoney = await takesMobileMoney(tx, businessId);
    let credits = 0n;
    for (const debtor of due)
      credits += BigInt(
        (await drafted(tx, businessId, business, debtor, takesMoney, now))
          .segments,
      );
    const have = await available(tx, businessId);
    return {
      available: have.toString(),
      credits: credits.toString(),
      customers: due.length,
      more,
      reminded,
      sendsAt: nextSmsDaytime(now).toISOString(),
      short: (credits > have ? credits - have : 0n).toString(),
    };
  });

/**
 * Reminds everyone who owes and was not reminded in the last day, the
 * largest debts first. All of them or none: without the credits for every
 * one, nothing is sent.
 */
export const sendReminders = (
  session: Session,
  businessId: string,
): Promise<RemindersSent> =>
  withActor(
    session,
    businessId,
    "credit.collect",
    async (tx, actor) => {
      requireTrading(actor);
      const now = new Date();
      const { due, reminded } = await round(tx, businessId, now);
      const business = await nameOf(tx, businessId);
      for (const debtor of due) await remind(tx, actor, business, debtor, now);
      return {
        reminded,
        sendsAt: nextSmsDaytime(now).toISOString(),
        sent: due.length,
      };
    },
    60_000,
  );

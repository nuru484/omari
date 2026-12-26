import {
  AppError,
  newId,
  type SmsCreditEntryType,
  type SmsCreditsView,
  type SmsMonthView,
  type SmsPackView,
} from "@omari/core";

import { withActor } from "../../platform/authz";
import { pageSize } from "../../platform/page-size";
import { type Tx } from "../../platform/db";

/*
 * The SMS credit ledger (design 7.21). One credit sends one part of one
 * message. Every change is an entry that is only ever added, and the
 * account moves with it in the same transaction, under the account's row
 * lock: two things that spend at once take their turn, and the balance
 * never goes below nothing (INV-14). The database refuses it too.
 *
 * A plan's monthly texts are part of the same balance, marked as the
 * month's: they are used before what was bought, and lapse at its end.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

interface Account {
  allowanceGiven: bigint;
  /** What is unused of the month's allowance: part of the balance, used first. */
  allowanceLeft: bigint;
  allowanceMonth: null | string;
  balance: bigint;
  held: bigint;
}

/** The business's account, held for this transaction. It is made the first time it is needed. */
async function lock(tx: Tx, businessId: string): Promise<Account> {
  await tx.$executeRaw`
    INSERT INTO sms_credit_account (business_id) VALUES (${businessId}::uuid)
    ON CONFLICT DO NOTHING`;
  const [account] = await tx.$queryRaw<Account[]>`
    SELECT balance, held, allowance_month AS "allowanceMonth",
      allowance_given AS "allowanceGiven", allowance_left AS "allowanceLeft"
    FROM sms_credit_account
    WHERE business_id = ${businessId}::uuid FOR UPDATE`;
  if (!account) throw new Error("sms credit account vanished under its lock");
  return account;
}

interface Change {
  /** The member or operator who caused it, where a person did. */
  actorId?: null | string;
  businessId: string;
  credits: bigint;
  note?: null | string;
  /** What caused it. One entry of a type a reference: the same thing twice is once. */
  reference?: null | string;
}

/** Writes an entry and moves the account to where it leaves it. */
async function write(
  tx: Tx,
  type: SmsCreditEntryType,
  change: Change,
  next: Account,
): Promise<void> {
  await tx.smsCreditAccount.update({
    data: { ...next, updatedAt: new Date() },
    where: { businessId: change.businessId },
  });
  await tx.smsCreditEntry.create({
    data: {
      actorId: change.actorId ?? null,
      balanceAfter: next.balance,
      businessId: change.businessId,
      credits: change.credits,
      heldAfter: next.held,
      id: newId(),
      note: change.note ?? null,
      reference: change.reference ?? null,
      type,
    },
  });
}

/** Whether what caused this was already written: the lock is held, so the answer stands. */
const written = async (
  tx: Tx,
  type: SmsCreditEntryType,
  change: Change,
): Promise<boolean> =>
  change.reference != null &&
  (await tx.smsCreditEntry.count({
    where: { businessId: change.businessId, reference: change.reference, type },
  })) > 0;

/**
 * Adds credits: bought, given, or given back for a message that was
 * charged and then not sent. Returns false, changing nothing, when the
 * same thing was already added.
 */
export async function addCredits(
  tx: Tx,
  type: "GRANT" | "PURCHASE" | "REFUND",
  change: Change,
): Promise<boolean> {
  const account = await lock(tx, change.businessId);
  if (await written(tx, type, change)) return false;
  await write(tx, type, change, {
    ...account,
    balance: account.balance + change.credits,
  });
  return true;
}

/**
 * Sets credits aside for a campaign that is starting. Refused when the
 * business cannot cover it: what is owned, less what is already set aside.
 */
export async function holdCredits(tx: Tx, change: Change): Promise<void> {
  const account = await lock(tx, change.businessId);
  if (await written(tx, "HOLD", change)) return;
  if (account.balance - account.held < change.credits)
    throw new AppError("INSUFFICIENT_SMS_CREDITS");
  await write(tx, "HOLD", change, {
    ...account,
    held: account.held + change.credits,
  });
}

/** Frees what a campaign set aside and did not use. Never more than is held. */
export async function releaseCredits(tx: Tx, change: Change): Promise<void> {
  const account = await lock(tx, change.businessId);
  if (await written(tx, "RELEASE", change)) return;
  const credits = change.credits < account.held ? change.credits : account.held;
  if (credits <= 0n) return;
  await write(
    tx,
    "RELEASE",
    { ...change, credits },
    { ...account, held: account.held - credits },
  );
}

/**
 * Uses credits for a message. From what a campaign set aside, or from what
 * is free. Returns false, changing nothing, when there is not enough; true
 * when it was used now or had been for this message already.
 */
export async function consumeCredits(
  tx: Tx,
  change: Change,
  from: "FREE" | "HOLD",
): Promise<boolean> {
  const account = await lock(tx, change.businessId);
  if (await written(tx, "CONSUME", change)) return true;
  const enough =
    from === "HOLD"
      ? account.held >= change.credits && account.balance >= change.credits
      : account.balance - account.held >= change.credits;
  if (!enough) return false;
  await write(tx, "CONSUME", change, {
    ...account,
    allowanceLeft:
      account.allowanceLeft > change.credits
        ? account.allowanceLeft - change.credits
        : 0n,
    balance: account.balance - change.credits,
    held: from === "HOLD" ? account.held - change.credits : account.held,
  });
  return true;
}

/**
 * Brings a business's month up to date: on a new month what was left of the
 * last one lapses, and the plan's number for this one is given; when that
 * number has changed since, only the difference is. What campaigns have set
 * aside is never taken. Run again with nothing changed, it does nothing.
 * Returns whether anything moved.
 */
export async function settleAllowance(
  tx: Tx,
  due: { allowance: number; businessId: string; month: string; note: string },
): Promise<boolean> {
  const { businessId, month, note } = due;
  const allowance = BigInt(due.allowance);
  let account = await lock(tx, businessId);
  if (account.allowanceMonth === month && account.allowanceGiven === allowance)
    return false;
  const take = async (most: bigint, why: string) => {
    const free = account.balance - account.held;
    const credits = most < free ? most : free;
    if (credits <= 0n) return;
    account = { ...account, balance: account.balance - credits };
    await write(
      tx,
      "EXPIRE",
      { businessId, credits, note: why },
      { ...account, allowanceLeft: 0n },
    );
  };
  if (account.allowanceMonth !== month) {
    await take(account.allowanceLeft, "Left over from the month before");
    account = {
      ...account,
      allowanceGiven: 0n,
      allowanceLeft: 0n,
      allowanceMonth: month,
    };
  }
  const more = allowance - account.allowanceGiven;
  if (more > 0n) {
    account = {
      ...account,
      allowanceGiven: allowance,
      allowanceLeft: account.allowanceLeft + more,
      balance: account.balance + more,
    };
    await write(tx, "GRANT", { businessId, credits: more, note }, account);
    return true;
  }
  const less = account.allowanceLeft < -more ? account.allowanceLeft : -more;
  await take(less, "The monthly number was made smaller");
  await tx.smsCreditAccount.update({
    data: {
      ...account,
      allowanceGiven: allowance,
      allowanceLeft: account.allowanceLeft - less,
      updatedAt: new Date(),
    },
    where: { businessId },
  });
  return true;
}

/** The month a moment falls in, as the account keeps it. Accra keeps UTC. */
export const smsMonth = (now = new Date()): string =>
  now.toISOString().slice(0, 7);

/** What is left of this month's texts; null when the plan gives none. */
export function monthOf(
  account: null | Pick<
    Account,
    "allowanceGiven" | "allowanceLeft" | "allowanceMonth"
  >,
): null | SmsMonthView {
  if (!account || account.allowanceGiven === 0n) return null;
  const [year = 0, month = 1] = smsMonth().split("-").map(Number);
  return {
    allowance: Number(account.allowanceGiven),
    left: Number(account.allowanceLeft),
    renewsOn: new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10),
  };
}

/** The packs Omari sells now, in the order it shows them. */
export const listPacks = async (tx: Tx): Promise<SmsPackView[]> =>
  (
    await tx.smsCreditPack.findMany({
      orderBy: [{ position: "asc" }, { id: "asc" }],
      where: { active: true },
    })
  ).map((pack) => ({
    credits: pack.credits,
    id: pack.id,
    name: pack.name,
    price: pack.price.toString(),
  }));

/** A business's SMS credits: what it can use, the latest entries, and what it can buy. */
export const creditsOf = (
  session: Session,
  businessId: string,
  after?: string,
): Promise<SmsCreditsView> =>
  withActor(session, businessId, "campaign.manage", async (tx) => {
    const account = await tx.smsCreditAccount.findUnique({
      where: { businessId },
    });
    const rows = await tx.smsCreditEntry.findMany({
      orderBy: { id: "desc" },
      take: pageSize() + 1,
      where: { businessId, ...(after ? { id: { lt: after } } : {}) },
    });
    const page = rows.slice(0, pageSize());
    const [balance, held] = [account?.balance ?? 0n, account?.held ?? 0n];
    return {
      available: (balance - held).toString(),
      entries: page.map((row) => ({
        at: row.createdAt.toISOString(),
        availableAfter: (row.balanceAfter - row.heldAfter).toString(),
        credits: row.credits.toString(),
        id: row.id,
        note: row.note,
        type: row.type,
      })),
      held: held.toString(),
      month: monthOf(account),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      packs: await listPacks(tx),
    };
  });

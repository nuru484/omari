import {
  AppError,
  newId,
  type SmsCreditEntryType,
  type SmsCreditsView,
  type SmsPackView,
} from "@omari/core";

import { withActor } from "../../platform/authz";
import { type Tx } from "../../platform/db";

/*
 * The SMS credit ledger (design 7.21). One credit sends one part of one
 * message. Every change is an entry that is only ever added, and the
 * account moves with it in the same transaction, under the account's row
 * lock: two things that spend at once take their turn, and the balance
 * never goes below nothing (INV-14). The database refuses it too.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

interface Account {
  balance: bigint;
  held: bigint;
}

/** The business's account, held for this transaction. It is made the first time it is needed. */
async function lock(tx: Tx, businessId: string): Promise<Account> {
  await tx.$executeRaw`
    INSERT INTO sms_credit_account (business_id) VALUES (${businessId}::uuid)
    ON CONFLICT DO NOTHING`;
  const [account] = await tx.$queryRaw<Account[]>`
    SELECT balance, held FROM sms_credit_account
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
    data: { balance: next.balance, held: next.held, updatedAt: new Date() },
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
    balance: account.balance + change.credits,
    held: account.held,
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
    balance: account.balance,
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
    { balance: account.balance, held: account.held - credits },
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
    balance: account.balance - change.credits,
    held: from === "HOLD" ? account.held - change.credits : account.held,
  });
  return true;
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
      take: 51,
      where: { businessId, ...(after ? { id: { lt: after } } : {}) },
    });
    const page = rows.slice(0, 50);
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
      next: rows.length > 50 ? (page.at(-1)?.id ?? null) : null,
      packs: await listPacks(tx),
    };
  });

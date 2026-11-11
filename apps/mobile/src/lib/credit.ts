import {
  type CreditEntryView,
  creditEntryWord,
  Money,
  newId,
  type RepaymentView,
  zCreditRepaymentOp,
} from "@omari/core";

import type { Db } from "./db/db";

/*
 * What a customer owes, and the link they pay it by (design 7.17, S11), in
 * the words the phone shows and sends.
 */

const cedis = (pesewas: bigint) => Money.format(Money.of(pesewas));

/** What the customer owes, or is owed, in one line. */
export function owesLine(balance: string): string {
  const owed = BigInt(balance);
  if (owed > 0n) return `Owes ${cedis(owed)}`;
  if (owed < 0n) return `Is owed ${cedis(0n - owed)} by the shop`;
  return "Owes nothing";
}

/** The link's whole address: the web app's own, with the link's path. */
export const repaymentUrl = (payUrl: string, path: string): string =>
  `${payUrl.replace(/\/pay\/?$/, "")}${path}`;

/** The message that carries a link to a customer, by whatever they use. */
export const repaymentMessage = (
  business: string,
  link: NonNullable<RepaymentView["link"]>,
  url: string,
): string =>
  `${business}: you can pay ${cedis(BigInt(link.amount))} of what you owe by mobile money here: ${url} (reference ${link.number}). Omari never asks for your PIN.`;

/**
 * The amount typed for a link, in pesewas on the wire: undefined for all
 * that is owed, or null when what was typed is not an amount they owe.
 */
export function linkAmount(
  typed: string,
  balance: string,
): null | string | undefined {
  if (typed.trim() === "") return undefined;
  try {
    const amount = Money.parse(typed.trim().replaceAll(",", ""));
    return amount > 0n && amount <= BigInt(balance)
      ? Money.toWire(amount)
      : null;
  } catch {
    return null;
  }
}

/** An amount in cedis as typed, in pesewas on the wire; null when it is not more than nothing. */
export function typedCedis(typed: string): null | string {
  try {
    const amount = Money.parse(typed.trim().replaceAll(",", ""));
    return amount > 0n ? Money.toWire(amount) : null;
  } catch {
    return null;
  }
}

/**
 * Records cash a customer paid towards what they owe, online or not
 * (design 7.17): queued for the server like a sale, so a payment taken
 * with no network is never lost. The id is made here, once, so the server
 * writes it once however often it is sent.
 */
export async function recordRepayment(
  db: Db,
  payment: { amount: string; customerId: string },
  now: Date = new Date(),
): Promise<void> {
  const op = zCreditRepaymentOp.parse({
    ...payment,
    id: newId(now.getTime()),
  });
  await db.run(
    "INSERT INTO ops (op_id, type, schema_version, occurred_at, payload) VALUES (?, 'credit.repayment', 1, ?, ?)",
    [
      newId(now.getTime()),
      now.toISOString(),
      JSON.stringify({ ...op, amount: Money.toWire(op.amount) }),
    ],
  );
}

/** One line of a credit book: "Paid, GHS 60.00 off" with when and why. */
export const entryLine = (entry: CreditEntryView): string =>
  `${creditEntryWord(entry.type)}${entry.verified ? " (confirmed)" : ""}: ${
    entry.amount.startsWith("-")
      ? `${cedis(BigInt(entry.amount.slice(1)))} off`
      : `${cedis(BigInt(entry.amount))} added`
  }${entry.sale ? `, sale ${entry.sale.number}` : ""}${entry.note ? `. ${entry.note}` : ""}`;

import { z } from "zod";

import { Money } from "./amounts";
import { zId, zMoney } from "./schemas";

/*
 * The credit book (design 7.17): what a customer owes, entry by entry.
 * Entries are only ever added (INV-11): a sale on credit charges, a payment
 * or a return takes off, a write-off forgives, and what was already owed
 * when the book came into Omari opens it. The balance is their sum.
 */

export const CREDIT_ENTRY_TYPES = [
  "CHARGE",
  "PAYMENT",
  "RETURN",
  "WRITE_OFF",
  "OPENING",
] as const;
export type CreditEntryType = (typeof CREDIT_ENTRY_TYPES)[number];

const ENTRY_WORDS: Record<CreditEntryType, string> = {
  CHARGE: "Bought on credit",
  OPENING: "Owed before Omari",
  PAYMENT: "Paid",
  RETURN: "Returned goods",
  WRITE_OFF: "Written off",
};
export const creditEntryWord = (type: CreditEntryType): string =>
  ENTRY_WORDS[type];

const zAmount = zMoney.refine((n) => n > 0n, "Must be more than nothing");
const zNote = z
  .string()
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(z.string().max(300));

/**
 * Cash a customer paid towards what they owe, as the shop records it. `id`
 * is made by whoever records it, on a phone or in a browser, so recording
 * it twice is one payment.
 */
export const zCreditPayment = z.strictObject({
  amount: zAmount,
  id: zId,
  note: zNote.nullable().default(null),
});
export type CreditPayment = z.infer<typeof zCreditPayment>;

/** The same, as a phone sends it when it had no network at the time. */
export const zCreditRepaymentOp = z.strictObject({
  amount: zAmount,
  customerId: zId,
  id: zId,
});
export type CreditRepaymentOp = z.infer<typeof zCreditRepaymentOp>;

/** Forgiving some or all of what a customer owes, saying why. */
export const zCreditWriteOff = z.strictObject({
  amount: zAmount,
  id: zId,
  reason: z.string().trim().min(3).max(300),
});
export type CreditWriteOff = z.infer<typeof zCreditWriteOff>;

/** The most a customer may owe, and the day it is due; either may be none. */
export const zCreditTerms = z.strictObject({
  dueOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((day) => !Number.isNaN(Date.parse(`${day}T00:00:00Z`)))
    .nullable(),
  limit: zMoney.refine((n) => n >= 0n, "Cannot be below nothing").nullable(),
});
export type CreditTerms = z.infer<typeof zCreditTerms>;

export const zCreditAfter = z.strictObject({ after: zId.optional() });

/** Who to list in the credit book: who owes the shop, or whom the shop owes. */
export const zCreditBookFilter = z.strictObject({
  show: z.enum(["OWING", "OWED"]).default("OWING"),
});

/** One line of a customer's credit book. Amounts in pesewas, signed: a charge adds, a payment takes off. */
export interface CreditEntryView {
  amount: string;
  at: string;
  by: null | string;
  id: string;
  note: null | string;
  sale: null | { id: string; number: string };
  type: CreditEntryType;
  /** A mobile money provider confirmed it, not only the shop's word. */
  verified: boolean;
}

/** What the shop agreed with a customer, and where they stand against it. */
export interface CreditStanding {
  /** What they owe; below nothing when the shop owes them. */
  balance: string;
  /** YYYY-MM-DD. */
  dueOn: null | string;
  /** Pesewas. */
  limit: null | string;
  /**
   * When what they still owe was first owed: payments settle the oldest
   * credit first. Null when they owe nothing.
   */
  owingSince: null | string;
}

/** A customer's credit account: where they stand, and the latest entries. */
export interface CreditAccount extends CreditStanding {
  /** Newest first, 50 at a time. */
  entries: CreditEntryView[];
  next: null | string;
}

/** A customer in the credit book. */
export interface CreditBookRow extends CreditStanding {
  id: string;
  name: string;
  phone: string;
}

/** The credit book: who owes, the largest first, and what they owe in all. */
export interface CreditBook {
  /** The first 200. */
  customers: CreditBookRow[];
  more: boolean;
  /** Pesewas, over everyone listed and not listed. */
  total: string;
}

const DAY_MS = 86_400_000;

/** The day a moment falls on in Ghana, which keeps UTC, as a count of days. */
const dayNumber = (at: number): number => Math.floor(at / DAY_MS);

/**
 * How many days something has been owed, by the calendar: a debt from
 * yesterday evening is a day old this morning.
 */
export const daysOwing = (owingSince: string, now: Date): number =>
  Math.max(0, dayNumber(now.getTime()) - dayNumber(Date.parse(owingSince)));

/** "Owing 45 days", "Owing since today": how old a debt is, in words. */
export function ageWord(owingSince: null | string, now: Date): string {
  if (!owingSince) return "";
  const days = daysOwing(owingSince, now);
  return days === 0
    ? "Owing since today"
    : `Owing ${String(days)} ${days === 1 ? "day" : "days"}`;
}

/** Where a customer stands against what was agreed, in a line; empty when nothing was. */
export function termsWord(
  standing: Pick<CreditStanding, "balance" | "dueOn" | "limit">,
  today: string,
): string {
  const owes = BigInt(standing.balance);
  const parts: string[] = [];
  if (standing.limit !== null) {
    const limit = BigInt(standing.limit);
    parts.push(
      owes > limit
        ? `Over their limit of ${Money.format(Money.of(limit))}`
        : `Limit ${Money.format(Money.of(limit))}`,
    );
  }
  if (standing.dueOn !== null && owes > 0n)
    parts.push(
      standing.dueOn < today
        ? `Was due ${standing.dueOn}`
        : `Due ${standing.dueOn}`,
    );
  return parts.join(". ");
}

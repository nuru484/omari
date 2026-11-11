import { z } from "zod";

import { Money, type Quantity } from "./amounts";
import type { ErrorCode } from "./errors";
import type { MemberRole } from "./onboarding";
import { zId, zMoney, zQuantity } from "./schemas";
import { can } from "./staff";

/*
 * Returns and refunds (design 7.16). A return points at lines of a sale
 * and never changes the sale: what came back and what was given back are
 * rows of their own. The phone and the server both run this file, so the
 * refund a cashier is shown is the refund the server records.
 */

export const RETURN_REASONS = [
  "DAMAGED",
  "WRONG_ITEM",
  "CHANGED_MIND",
  "MISTAKE",
  "OTHER",
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

const REASON_WORDS: Record<ReturnReason, string> = {
  CHANGED_MIND: "The customer changed their mind",
  DAMAGED: "Damaged or faulty",
  MISTAKE: "The sale was a mistake",
  OTHER: "Another reason",
  WRONG_ITEM: "The wrong item was sold",
};
export const returnReasonWord = (reason: ReturnReason): string =>
  REASON_WORDS[reason];

/**
 * How the customer gets their money back (design 7.16, A3): cash from the
 * till, mobile money the merchant sends, or less owed on their credit.
 * Every one is the merchant's word.
 */
export const REFUND_METHODS = [
  "CASH",
  "MOMO_SENT",
  "CREDIT_REDUCTION",
] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];

const REFUND_WORDS: Record<RefundMethod, string> = {
  CASH: "Cash given back",
  CREDIT_REDUCTION: "Taken off what the customer owes",
  MOMO_SENT: "Mobile money sent by the shop",
};
export const refundWord = (method: RefundMethod): string =>
  REFUND_WORDS[method];

const zText = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max));

export const zReturnInput = z.strictObject({
  /** Made by whoever records the return, so sending it twice returns once. */
  id: zId,
  lines: z
    .array(
      z.strictObject({
        /** How many of the selling unit come back, in thousandths. */
        count: zQuantity,
        id: zId,
        /**
         * For a made-to-order item only: true puts the ingredients its
         * recipe took back in stock, for one that was never made. A
         * manager's choice (design 7.7); it is never the default.
         */
        ingredientsBack: z.boolean().default(false),
        /** True puts it back on the shelf; false marks it damaged, and no stock moves. A made-to-order item has no shelf: this does nothing for one. */
        restock: z.boolean(),
        saleLineId: zId,
      }),
    )
    // None for a sale that was an amount alone: it comes back whole.
    .max(200),
  note: zText(300).nullable(),
  /** A manager's approval by PIN, when the seller may not return this alone (design 6.4). */
  overrideId: zId.nullable(),
  reason: z.enum(RETURN_REASONS),
  refunds: z
    .array(
      z.strictObject({
        amount: zMoney,
        id: zId,
        method: z.enum(REFUND_METHODS),
      }),
    )
    .max(3),
});
export type ReturnInput = z.output<typeof zReturnInput>;
export type ReturnInputWire = z.input<typeof zReturnInput>;

/** A line of a sale, as far as returning it goes. */
export interface ReturnableLine {
  /** How many of the unit were sold, in thousandths. */
  count: Quantity;
  /** What the customer paid for the line, after its discount. */
  lineTotal: Money;
  /** How many have already come back. */
  returned: Quantity;
}

/** How many of a line can still come back. */
export const returnableCount = (line: ReturnableLine): Quantity =>
  (line.count - line.returned) as Quantity;

/**
 * What so many of a line are worth coming back: their share of what the
 * line cost, to the pesewa. The shares of every return of a line add up to
 * the line exactly, however it comes back, because each is the difference
 * between two rounded running totals.
 */
export function returnValue(line: ReturnableLine, count: Quantity): Money {
  if (count <= 0n || count > returnableCount(line))
    throw new RangeError("more than can still be returned");
  const upTo = (n: bigint) =>
    (line.lineTotal * n * 2n + line.count) / (line.count * 2n);
  return Money.of(upTo(line.returned + count) - upTo(line.returned));
}

/** Where a sale's money stands, as far as giving it back goes. */
export interface RefundRoom {
  /** What the sale put on the customer's credit, less what returns have taken off. */
  credit: Money;
  /** What was paid in money, less what returns have given back. */
  paid: Money;
}

/**
 * Shares a refund the way a sale was paid: what is still owed on credit
 * comes off first, since no money changed hands for it, and the rest goes
 * back by the method chosen.
 */
export function splitRefund(
  total: Money,
  room: RefundRoom,
  method: Exclude<RefundMethod, "CREDIT_REDUCTION">,
): { amount: Money; method: RefundMethod }[] {
  const offCredit = total < room.credit ? total : room.credit;
  const back = Money.of(total - offCredit);
  return [
    ...(offCredit > 0n
      ? [{ amount: offCredit, method: "CREDIT_REDUCTION" as const }]
      : []),
    ...(back > 0n ? [{ amount: back, method }] : []),
  ];
}

/**
 * Whether the refunds give back exactly what came back, and no more of
 * each kind than the sale took: nobody is handed cash for goods they never
 * paid for, and credit never drops by more than the sale put on it.
 */
export function checkRefunds(
  total: Money,
  refunds: readonly { amount: Money; method: RefundMethod }[],
  room: RefundRoom,
): ErrorCode | null {
  if (refunds.some((refund) => refund.amount <= 0n)) return "AMOUNT_MISMATCH";
  const sum = (credit: boolean) =>
    Money.sum(
      refunds
        .filter((refund) => (refund.method === "CREDIT_REDUCTION") === credit)
        .map((refund) => refund.amount),
    );
  if (sum(true) + sum(false) !== total) return "AMOUNT_MISMATCH";
  if (sum(true) > room.credit || sum(false) > room.paid)
    return "AMOUNT_MISMATCH";
  return null;
}

/**
 * Whether a return needs a manager (design 6.4): a role that may return
 * anything never does; one that returns within limits does once the sale
 * is older than the business's return window or the return is worth more
 * than its limit.
 */
export function returnNeedsApproval(
  role: MemberRole,
  input: {
    limit: Money;
    now: Date;
    soldAt: Date;
    total: Money;
    windowDays: number;
  },
): boolean {
  if (can(role, "sale.return_any")) return false;
  if (!can(role, "sale.return_within_limit")) return true;
  const age = input.now.getTime() - input.soldAt.getTime();
  return age > input.windowDays * 24 * 60 * 60_000 || input.total > input.limit;
}

/**
 * A sale as the server shows it, as far as returning it goes: wire
 * strings. One with no lines is an amount alone that nobody has attached
 * products to: it comes back whole.
 */
export interface ReturnableSale {
  lines: readonly {
    count: string;
    id: string;
    lineTotal: string;
    returned: string;
  }[];
  refundRoom: { credit: string; paid: string };
  returns: readonly { total: string }[];
  total: string;
}

/**
 * What a return of these parts of a sale is worth and how it is given
 * back, worked out from the sale as the server shows it: the same sums the
 * server makes, so the screen and the record agree. A sale that was an
 * amount alone comes back whole. Throws a RangeError for more than is left.
 */
export function returnWorth(
  sale: ReturnableSale,
  picks: readonly { count: Quantity; saleLineId: string }[],
  method: Exclude<RefundMethod, "CREDIT_REDUCTION">,
): { refunds: { amount: Money; method: RefundMethod }[]; total: Money } {
  const total =
    sale.lines.length === 0
      ? Money.of(
          BigInt(sale.total) -
            sale.returns.reduce((sum, one) => sum + BigInt(one.total), 0n),
        )
      : Money.sum(
          picks.map((pick) => {
            const line = sale.lines.find((one) => one.id === pick.saleLineId);
            if (!line) throw new RangeError("not a line of this sale");
            return returnValue(
              {
                count: BigInt(line.count) as Quantity,
                lineTotal: Money.fromWire(line.lineTotal),
                returned: BigInt(line.returned) as Quantity,
              },
              pick.count,
            );
          }),
        );
  if (total < 0n) throw new RangeError("nothing is left to return");
  return {
    refunds: splitRefund(
      total,
      {
        credit: Money.fromWire(sale.refundRoom.credit),
        paid: Money.fromWire(sale.refundRoom.paid),
      },
      method,
    ),
    total,
  };
}

/** Whether anything of a sale can still come back. */
export const canStillReturn = (
  sale: Omit<ReturnableSale, "refundRoom"> & { status: string },
): boolean =>
  sale.status === "COMPLETED" &&
  (sale.lines.length === 0
    ? sale.returns.length === 0 && sale.total !== "0"
    : sale.lines.some((line) => BigInt(line.returned) < BigInt(line.count)));

/** A return, as a sale's record shows it. Amounts in pesewas. */
export interface ReturnView {
  at: string;
  by: null | string;
  id: string;
  lines: {
    amount: string;
    count: string;
    /** The item is made to order: `restocked` then says whether its ingredients went back. */
    made?: true;
    name: string;
    restocked: boolean;
    saleLineId: string;
  }[];
  note: null | string;
  reason: ReturnReason;
  refunds: { amount: string; method: RefundMethod }[];
  total: string;
}

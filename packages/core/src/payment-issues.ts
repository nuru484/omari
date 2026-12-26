import { z } from "zod";

import { zReason } from "./console";
import { zId } from "./schemas";

/*
 * Payments a person must put right, and payouts (design 7.15): what the
 * merchant, the operator and the screens agree on. Being paid and being
 * paid out are two facts, and every word here keeps them apart.
 */

export const EXCEPTION_KINDS = [
  "AMOUNT_MISMATCH",
  "LATE_SUCCESS",
  "DUPLICATE_PAYMENT",
  "ORPHAN_PROVIDER_TXN",
  "UNRESOLVED_PENDING",
  "SETTLEMENT_MISMATCH",
  "PROVIDER_REVERSAL",
] as const;
export type ExceptionKind = (typeof EXCEPTION_KINDS)[number];

/** Who must act: the business decides a late payment; Omari sees to the rest. */
export type ExceptionOwner = "MERCHANT" | "OPERATOR";
export const exceptionOwner = (kind: ExceptionKind): ExceptionOwner =>
  kind === "LATE_SUCCESS" ? "MERCHANT" : "OPERATOR";

export const EXCEPTION_RESOLUTIONS = [
  /** The business took the late payment as payment for the sale. */
  "SALE_COMPLETED",
  /** The business gave the customer the money back itself. */
  "REFUND_RECORDED",
  /** A person at Omari sent the money back through the provider. */
  "PROVIDER_REFUND",
  /** The payout came in a later one, and closed this by itself. */
  "PAID_OUT_LATER",
  /** A person at Omari settled it with the provider. */
  "SETTLED_WITH_PROVIDER",
  /** Looked at, and nothing was wrong or left to do. */
  "NO_ACTION_NEEDED",
] as const;
export type ExceptionResolution = (typeof EXCEPTION_RESOLUTIONS)[number];

/** What an operator may close an exception as, by their own decision. */
export const OPERATOR_RESOLUTIONS = [
  "SETTLED_WITH_PROVIDER",
  "NO_ACTION_NEEDED",
] as const;

/** A kind, as a shopkeeper with no payment knowledge reads it. */
const ISSUE_WORDS: Record<ExceptionKind, { means: string; title: string }> = {
  AMOUNT_MISMATCH: {
    means:
      "The customer's mobile money paid a different amount from the sale, so the sale was not completed. Omari is checking it with the payment provider. You do not need to do anything.",
    title: "Paid a different amount",
  },
  DUPLICATE_PAYMENT: {
    means:
      "The customer paid for a sale that was already paid. Omari is arranging for the extra payment to go back to them. You do not need to do anything.",
    title: "Paid twice",
  },
  LATE_SUCCESS: {
    means:
      "The customer approved the payment after the sale had run out of time, so the money came in but the sale was not completed. You decide what happens to it.",
    title: "Paid late",
  },
  ORPHAN_PROVIDER_TXN: {
    means:
      "The payment provider shows a payment to you that Omari has no sale for. Omari is finding out what it is. You do not need to do anything.",
    title: "Payment with no sale",
  },
  PROVIDER_REVERSAL: {
    means:
      "The payment provider took back a payment it had confirmed. Omari is checking why. The sale is not counted as paid by mobile money until it is settled.",
    title: "Payment taken back",
  },
  SETTLEMENT_MISMATCH: {
    means:
      "The customer paid, and the sale stands. The payout to your wallet is late or short, and Omari is checking it with the payment provider. You do not need to do anything.",
    title: "Paid, payout being checked",
  },
  UNRESOLVED_PENDING: {
    means:
      "A payment has waited a long time with no answer from the payment provider. Omari is finding out whether the customer paid. Do not hand over goods for it until it shows Paid.",
    title: "Payment not answered",
  },
};
export const issueWords = (kind: ExceptionKind) => ISSUE_WORDS[kind];

const RESOLUTION_WORDS: Record<ExceptionResolution, string> = {
  NO_ACTION_NEEDED: "Checked: nothing to put right",
  PAID_OUT_LATER: "Paid out in a later payout",
  PROVIDER_REFUND: "Refunded to the customer through the provider",
  REFUND_RECORDED: "Refunded to the customer by the business",
  SALE_COMPLETED: "Taken as payment for the sale",
  SETTLED_WITH_PROVIDER: "Settled with the payment provider",
};
export const resolutionWord = (resolution: string): string =>
  (RESOLUTION_WORDS as Record<string, string | undefined>)[resolution] ??
  resolution;

/** A payment issue, as the business sees it. Amounts in pesewas. */
export interface PaymentIssueView {
  /** What the customer paid, when a payment of Omari's is involved. */
  amount: null | string;
  /**
   * For a late payment: whether it can still be taken as payment for the
   * sale. Not when part of the sale was paid at the counter and handed
   * back, when the sale then has nothing left to complete.
   */
  canComplete: boolean;
  createdAt: string;
  id: string;
  kind: ExceptionKind;
  owner: ExceptionOwner;
  /** The payer's number, masked. */
  payer: null | string;
  resolution: null | string;
  resolvedAt: null | string;
  /** The sale it concerns, when there is one. */
  sale: null | { id: string; number: string; total: string };
  status: "OPEN" | "RESOLVED";
}

export const zIssueFilter = z.strictObject({
  after: zId.optional(),
  status: z.enum(["OPEN", "RESOLVED"]).optional(),
});

/** How the business gave a late payment back, when it chose to. */
export const LATE_REFUND_METHODS = ["CASH", "MOMO"] as const;

/** The business's choice for a late payment (S5). */
export const zLateChoice = z.discriminatedUnion("choice", [
  z.strictObject({ choice: z.literal("COMPLETE") }),
  z.strictObject({
    choice: z.literal("REFUND"),
    method: z.enum(LATE_REFUND_METHODS),
    note: z.string().trim().max(300).optional(),
  }),
]);
export type LateChoice = z.output<typeof zLateChoice>;

/** Whether a payment has reached the merchant's wallet. */
export type PayoutState = "CHECKING" | "PAID_OUT" | "PENDING";
export const payoutWord = (state: PayoutState): string =>
  state === "PAID_OUT"
    ? "Paid out"
    : state === "CHECKING"
      ? "Payout being checked"
      : "Payout pending";

/** One payout to the wallet. Amounts in pesewas. */
export interface PayoutRow {
  /** What reached the wallet. */
  amount: string;
  /** What the payments it covers come to after fees. */
  expected: string;
  /** Both fees on the payments it covers. */
  fees: string;
  /** What customers paid, before fees. */
  gross: string;
  id: string;
  paidAt: string;
  payments: number;
}

/** A payment a payout covered. */
export interface PayoutPayment {
  confirmedAt: null | string;
  fees: string;
  gross: string;
  net: string;
  /** The sale it paid for; null for a payment of what a customer owed. */
  sale: null | { id: string; number: string };
}

export interface PayoutView extends PayoutRow {
  covered: PayoutPayment[];
  /** The wallet it went to, masked. */
  wallet: string;
}

/** Money paid by customers and not yet in the wallet. */
export interface PayoutsPending {
  /** Late or short: Omari is checking with the provider. */
  checking: { amount: string; payments: number };
  /** On its way: the provider has not paid it out yet. */
  pending: { amount: string; payments: number };
}

/** An exception in the operator's queue. */
export interface ExceptionQueueRow {
  amount: null | string;
  businessId: string;
  businessName: string;
  id: string;
  kind: ExceptionKind;
  owner: ExceptionOwner;
  since: string;
  status: "OPEN" | "RESOLVED";
}

export const zExceptionFilter = z.strictObject({
  after: zId.optional(),
  kind: z.enum(EXCEPTION_KINDS).optional(),
  owner: z.enum(["MERCHANT", "OPERATOR"]).optional(),
  status: z.enum(["OPEN", "RESOLVED"]).optional(),
});

/** An exception, whole, for whoever resolves it: the evidence. */
export interface ExceptionCaseView extends ExceptionQueueRow {
  attempt: null | {
    amount: string;
    channel: string;
    confirmedAt: null | string;
    confirmedVia: null | string;
    initiatedAt: string;
    net: null | string;
    network: string;
    /** Taken by the shop's own account: only the shop can send it back. */
    ownAccount: boolean;
    /** The payer's whole number: the case is opened against a reason. */
    payer: string;
    platformFee: string;
    provider: string;
    providerFee: null | string;
    providerReference: null | string;
    reference: string;
    settlementStatus: string;
    status: string;
  };
  /** What was found, as recorded when it was raised. */
  detail: Record<string, unknown>;
  note: null | string;
  refunds: {
    amount: string;
    at: string;
    method: "CASH" | "MOMO" | "PROVIDER";
    providerReference: null | string;
  }[];
  resolution: null | string;
  resolvedAt: null | string;
  sale: null | { id: string; number: string; status: string; total: string };
}

/** An operator closes an exception by their own decision, saying why. */
export const zExceptionResolve = z.strictObject({
  reason: zReason,
  resolution: z.enum(OPERATOR_RESOLUTIONS),
});

/** An operator sends a payment back through the provider, saying why. */
export const zProviderRefund = z.strictObject({ reason: zReason });

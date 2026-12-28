import { z } from "zod";

import { zId, zMoney, zPhone } from "./schemas";

/** The mobile money networks a customer can pay from. */
export const PAYER_NETWORKS = ["MTN", "TELECEL", "AT"] as const;
export type PayerNetwork = (typeof PAYER_NETWORKS)[number];

const NETWORK_PREFIXES: Record<PayerNetwork, readonly string[]> = {
  AT: ["26", "27", "56", "57"],
  MTN: ["24", "25", "53", "54", "55", "59"],
  TELECEL: ["20", "50"],
};

/**
 * The network a Ghana number (E.164) was given out on. A provider must be
 * told the network with each charge, so it is read from the number rather
 * than asked. A few people have moved network and kept their number: for
 * them the payment page asks, after a try that did not go through.
 */
export const networkOf = (msisdn: string): PayerNetwork =>
  PAYER_NETWORKS.find((network) =>
    NETWORK_PREFIXES[network].includes(msisdn.replace("+233", "").slice(0, 2)),
  ) ?? "MTN";

const withNetwork = <
  T extends { msisdn: string; network?: PayerNetwork | undefined },
>(
  payer: T,
) => ({ ...payer, network: payer.network ?? networkOf(payer.msisdn) });

/** What the customer gives the payment page to start a payment. */
export const zPayStart = z
  .strictObject({
    msisdn: zPhone,
    /** Only where the customer chose one; else it is read from the number. */
    network: z.enum(PAYER_NETWORKS).optional(),
    /**
     * The customer ticked the box to hear from this business by SMS. Never
     * ticked for them (design 7.18).
     */
    optIn: z.boolean().optional(),
  })
  .transform(withNetwork);

/** The most different things one payment at a shop's QR may be for. */
export const SHOP_BASKET_MAX = 30;
/** What a customer picked on a shop's QR page: whole things, each once. */
export const zShopBasket = z
  .array(z.strictObject({ count: z.int().min(1).max(999), unitId: zId }))
  .min(1)
  .max(SHOP_BASKET_MAX)
  .refine(
    (lines) => new Set(lines.map((line) => line.unitId)).size === lines.length,
    "Each thing is named once",
  );
export type ShopBasketLine = z.output<typeof zShopBasket>[number];

/** One thing a customer can pick. */
export interface ShopItem {
  imageUrl: null | string;
  name: string;
  /** Pesewas for one. */
  price: string;
  /** "piece", "carton": what one is. */
  unit: string;
  unitId: string;
}
export interface ShopItems {
  items: ShopItem[];
  /** These are what was bought here lately, and not the answer to a search. */
  recent: boolean;
}
/** What a picked basket comes to. */
export interface ShopBasketView {
  lines: { count: number; name: string; total: string; unitId: string }[];
  /** Tax put on top of the prices; "0" where they hold it. */
  taxAdded: string;
  total: string;
}

/**
 * What a customer gives a shop's own QR page: the amount they are paying,
 * and the wallet it comes from (design 7.13). With `items`, the amount is
 * what they were shown those come to.
 */
export const zShopPay = z
  .strictObject({
    amount: zMoney,
    items: zShopBasket.optional(),
    msisdn: zPhone,
    network: z.enum(PAYER_NETWORKS).optional(),
    optIn: z.boolean().optional(),
  })
  .transform(withNetwork);

/** All a shop's QR page may know of the shop. Amounts in pesewas. */
export interface ShopPayView {
  branch: string;
  business: string;
  /** Whether there are products here to pick from; else only an amount is typed. */
  hasItems: boolean;
  /** The shop's own logo, under the API's address; null while it has none. */
  logoUrl: null | string;
  maxAmount: string;
  minAmount: string;
  /** Mobile money is paused across Omari: the page says so instead of asking. */
  paused: boolean;
}

/**
 * How a customer with no smartphone pays the business: the code to dial,
 * and the shop code to type. Absent where no USSD code is in service.
 */
export interface UssdDial {
  /** Such as *920*77#. */
  dial: string;
  /** The business's seven digits. */
  shopCode: string;
}

/** A branch's own QR, as its staff see it. */
export interface PayCodeView {
  branchId: string;
  branchName: string;
  /** The business, as the sticker names it. */
  businessName: string;
  ussd: null | UssdDial;
  /** The path its QR opens on the web: /shop/<token>. */
  path: string;
  /** Printed small on the sticker, to tell which one is on the wall. */
  serial: string;
  since: string;
}

/**
 * Where a sale's payment stands, as the payment page shows it. WAITING
 * covers every case where money may be moving: the page never offers
 * another try while one could still succeed (INV-6).
 */
export type PayState = "PAYABLE" | "WAITING" | "PAID" | "FAILED" | "EXPIRED";

/** All the payment page may know of a sale: no lines, no customer, no ids. */
export interface PayView {
  /** Pesewas to pay here, as a string of digits. */
  amount: string;
  business: string;
  /** What is being bought, as the cashier rang it up. Empty for an amount alone. */
  items: { count: string; lineTotal: string; name: string }[];
  /** The shop's own logo, under the API's address; null while it has none. */
  logoUrl: null | string;
  /** The payment waits for a code the customer's network texted them, to be typed here. */
  needsCode?: true;
  number: string;
  /**
   * Mobile money is paused across Omari (design 7.11): nothing new can be
   * paid here for now, and the page says so instead of asking.
   */
  paused: boolean;
  /** A sale, or what a customer owes the business (design 7.17). */
  purpose: "CREDIT_REPAYMENT" | "PLATFORM" | "SALE";
  /** Once paid: the path of the sale's receipt. */
  receiptPath: null | string;
  /** The whole sale in pesewas, when some of it was paid another way. */
  saleTotal: string;
  state: PayState;
}

/**
 * What the cashier's phone shows while a sale waits to be paid: the page's
 * view, and what only staff may know.
 */
export interface SalePaymentView extends PayView {
  /**
   * Money already in the cashier's hand for a sale that was not paid in
   * time or was cancelled: it goes back to the customer.
   */
  giveBack: { amount: string; method: "CASH" | "CREDIT" | "EXTERNAL" }[];
  /** When the sale stops waiting. Null once it no longer waits. */
  expiresAt: null | string;
  /** Six digits the customer can pay the sale by. */
  saleCode: null | string;
  ussd: null | UssdDial;
}

/** What one reconciliation run read and did (design 7.15). */
export interface ReconciliationCounts {
  /** Payments moved on by what the provider's records say. */
  applied: number;
  /** Exceptions raised for a person. */
  exceptions: number;
  /** Payments whose payout is short, missing or late. */
  mismatched: number;
  /** Provider payments or payouts Omari knows nothing of. */
  orphans: number;
  /** Payments marked paid out. */
  settled: number;
  /** Payouts read from the provider. */
  settlements: number;
  /** Payments read from the provider. */
  transactions: number;
}

export const RECONCILIATION_FINDINGS = [
  "APPLIED_SUCCESS",
  "APPLIED_FAILURE",
  "AMOUNT_MISMATCH",
  "ORPHAN_PROVIDER_TXN",
  "UNRESOLVED_PENDING",
  "PAYOUT_MATCHED",
  "PAYOUT_SHORT",
  "SETTLEMENT_MISMATCH",
  "PAYOUT_UNKNOWN",
  "PAYOUT_OVER",
  "OMARI_PAYOUT_MATCHED",
  "OMARI_PAYOUT_SHORT",
  "OMARI_PAYOUT_OVER",
] as const;
export type ReconciliationFinding = (typeof RECONCILIATION_FINDINGS)[number];

const FINDING_WORDS: Record<ReconciliationFinding, string> = {
  AMOUNT_MISMATCH: "Amount differs from what was asked",
  APPLIED_FAILURE: "Marked failed from the provider's records",
  APPLIED_SUCCESS: "Marked paid from the provider's records",
  OMARI_PAYOUT_MATCHED: "Payout to Omari matched",
  OMARI_PAYOUT_OVER:
    "Payout to Omari more than its payments come to, or naming payments Omari cannot place",
  OMARI_PAYOUT_SHORT: "Payout to Omari less than its payments come to",
  ORPHAN_PROVIDER_TXN: "Provider payment Omari has no record of",
  PAYOUT_MATCHED: "Payout matched",
  PAYOUT_OVER: "Payout more than expected",
  PAYOUT_SHORT: "Payout less than expected",
  PAYOUT_UNKNOWN: "Payout Omari cannot place",
  SETTLEMENT_MISMATCH: "Payment not paid out in full",
  UNRESOLVED_PENDING: "Payment unanswered too long",
};
export const findingWord = (finding: string): string =>
  (FINDING_WORDS as Record<string, string | undefined>)[finding] ?? finding;

/** A reconciliation run, as the console lists it. */
export interface ReconciliationRunView {
  counts: ReconciliationCounts;
  error: null | string;
  finishedAt: null | string;
  id: string;
  provider: string;
  startedAt: string;
  /** The operator who asked for it, or null for the nightly run. */
  startedBy: null | string;
  status: "COMPLETED" | "FAILED" | "RUNNING";
  trigger: "ON_DEMAND" | "SCHEDULED";
  windowFrom: string;
  windowTo: string;
}

/** One thing a run found or did. */
export interface ReconciliationItemView {
  /** The business it concerns, when one is known. */
  business: null | string;
  /** Amounts in pesewas as strings, and the like. */
  detail: Record<string, unknown>;
  finding: string;
  id: string;
  reference: string;
}

/** What a member asks for when making a repayment link: all that is owed, unless an amount is given. */
export const zRepaymentAsk = z.strictObject({ amount: zMoney.optional() });

/**
 * A customer's credit, and the link they can pay it by (S11). Amounts in
 * pesewas. A balance below nothing means the business owes the customer.
 */
export interface RepaymentView {
  balance: string;
  customer: { id: string; name: string };
  link: null | {
    amount: string;
    expiresAt: string;
    number: string;
    /** The path the link opens on the web: /pay/<token>. */
    path: string;
    /** Whether a payment for it is in progress, or it waits to be opened. */
    state: "PAYING" | "WAITING";
  };
}

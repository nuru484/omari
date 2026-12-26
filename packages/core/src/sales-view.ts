import type { BrandingView } from "./branding";
import { z } from "zod";

import {
  type SaleStatus,
  TENDER_METHODS,
  type TenderMethod,
  type TenderStatus,
} from "./sale-rules";
import type { PayoutState } from "./payment-issues";
import type { ReturnView } from "./returns";
import { zId } from "./schemas";
import { shortName } from "./sms";
import { zPin } from "./staff";

/** A manager's PIN, typed at the counter to approve what a seller may not do alone (design 6.4). */
export const zOverrideRequest = z.strictObject({
  pin: zPin,
  /** The member it is for: whoever is active on the phone. Left out, the person signed in. */
  staffId: zId.optional(),
});

/** An approval: good for one sale by the seller it was given to, for ten minutes. */
export interface OverrideGiven {
  /** Who approved, as the business knows them. */
  by: string;
  overrideId: string;
}

export const zSalesFilter = z.strictObject({
  after: zId.optional(),
  branchId: zId.optional(),
  /** A day in Ghana, as YYYY-MM-DD. */
  date: z.iso.date().optional(),
  /** "1" lists only sales a person should look at. */
  flagged: z.literal("1").optional(),
  /** Only sales paid, in whole or in part, this way. */
  method: z.enum(TENDER_METHODS).optional(),
  /** "1" lists only sales recorded as an amount that still have no products. */
  needsDetails: z.literal("1").optional(),
});

export const zSummaryFilter = z.strictObject({
  branchId: zId.optional(),
  date: z.iso.date().optional(),
});

/** A sale in a list. */
export interface SaleRow {
  branchId: string;
  /** Started by the customer, from the shop's own QR: no member of staff sold it. */
  byCustomer: boolean;
  customer: null | string;
  /** What a person should look at: "NEGATIVE_STOCK", "DISCOUNT_UNAPPROVED", "CLOCK_AHEAD", "CLOCK_BEHIND". */
  flags: string[];
  id: string;
  /** The first thing on it, and how many more there are; null for an amount alone. Absent from an older server. */
  items?: { first: string; more: number } | null;
  kind: "AMOUNT_ONLY" | "BASKET";
  methods: TenderMethod[];
  /** An amount alone, with no products attached yet and nothing returned. */
  needsDetails: boolean;
  number: string;
  occurredAt: string;
  seller: null | string;
  status: SaleStatus;
  total: string;
}

export interface SaleLineView {
  /** Only for who may see cost: what one base unit cost on average, in thousandths of a pesewa. */
  costSnapshot?: null | string;
  count: string;
  discount: string;
  id: string;
  lineTotal: string;
  /** The item is made to order: it holds no stock, and its recipe's ingredients left instead. */
  made?: true;
  name: string;
  /** How many have come back so far, in thousandths of the unit. */
  returned: string;
  unitPrice: string;
}

export interface SaleTenderView {
  amount: string;
  id: string;
  method: TenderMethod;
  reference: null | string;
  status: TenderStatus;
  /** Whether the provider confirmed the money, or the shop recorded it. */
  verified: boolean;
  /**
   * For a payment a provider confirmed: whether it has reached the wallet
   * yet. Paid never means paid out. Null for every other tender.
   */
  payout: null | { at: null | string; state: PayoutState };
}

/** The tax a sale carried, by rule (design 7.23). Amounts in pesewas. */
export interface SaleTaxView {
  /** True when the prices held the tax; false when it was added on top of them. */
  inclusive: boolean;
  parts: { amount: string; name: string; rateBp: number }[];
  total: string;
}

/** A sale, whole. */
export interface SaleView extends SaleRow {
  /** When products were attached to a sale recorded as an amount, and by whom. */
  details: { at: string; by: null | string } | null;
  lines: SaleLineView[];
  note: null | string;
  /** The path of its receipt page, to share with the customer. */
  receiptPath: null | string;
  /** What became of texting the receipt; null when no text was due. */
  receiptSms: null | ReceiptSmsState;
  /** What can still be given back of each kind: off credit, and in money. */
  refundRoom: { credit: string; paid: string };
  /** What has come back, oldest first. */
  returns: ReturnView[];
  /** The tax it carried; null when it carried none. */
  tax: null | SaleTaxView;
  tenders: SaleTenderView[];
}

/** A day's sales at a glance. Amounts in pesewas. */
export interface DaySummary {
  /** Returns recorded that day, whenever their sales were made. */
  returned: { amount: string; returns: number };
  /** Per way of paying: how many sales used it, and how much it took. */
  byMethod: { amount: string; method: TenderMethod; sales: number }[];
  date: string;
  discount: string;
  flagged: number;
  sales: number;
  total: string;
}

/**
 * A receipt's text message (design 7.19): written to be sent, or skipped
 * because the business had no SMS credit left.
 */
export const RECEIPT_SMS_STATES = ["QUEUED", "NO_CREDITS"] as const;
export type ReceiptSmsState = (typeof RECEIPT_SMS_STATES)[number];

const RECEIPT_SMS_WORDS: Record<ReceiptSmsState, string> = {
  NO_CREDITS: "The receipt was not texted: there were no SMS credits left",
  QUEUED: "The receipt was texted to the customer",
};
export const receiptSmsWord = (state: ReceiptSmsState): string =>
  RECEIPT_SMS_WORDS[state];

/** How much of a business's name a receipt's text carries: it stays one part. */
const RECEIPT_NAME_MAX = 30;

/** The text of a receipt: who from, how much, which sale, and the link. */
export const receiptSmsText = (receipt: {
  business: string;
  number: string;
  /** "GHS 45.00". */
  total: string;
  url: string;
}): string =>
  `Receipt from ${shortName(receipt.business, RECEIPT_NAME_MAX)}: ${receipt.total}, sale ${receipt.number}. ${receipt.url}`;

/** Whether receipts are texted, and the line a business adds at the foot of each. */
export const zReceiptSettings = z.strictObject({
  footer: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(160))
    .nullable()
    .transform((text) => (text === "" ? null : text)),
  sms: z.boolean(),
});
export type ReceiptSettings = z.infer<typeof zReceiptSettings>;

/** What anyone holding a receipt's link sees (design 7.19): the sale, and nothing of who bought beyond part of their number. */
export interface SaleReceiptView {
  branch: string;
  /** The business's logo, number and line, as it has set them. */
  brand: BrandingView;
  business: string;
  /** The line the business adds at the foot of its receipts. */
  footer: null | string;
  /** Part of the customer's number, where the sale has one: "024 *** 4567". */
  phone: null | string;
  /** The tax it carried; null when it carried none. */
  tax: null | SaleTaxView;
  /** The business's TIN, on a sale that carried tax. */
  tin: null | string;
  lines: { count: string; lineTotal: string; name: string }[];
  number: string;
  occurredAt: string;
  tenders: { amount: string; method: TenderMethod; verified: boolean }[];
  total: string;
}

const FLAG_WORDS: Record<string, string> = {
  BATCH_SHORT: "Sold more than the batches on record held",
  CLOCK_AHEAD: "The phone's clock was ahead",
  CLOCK_BEHIND: "Sold long before the phone sent it",
  CREDIT_NOT_ALLOWED: "Sold on credit by someone who may not",
  CREDIT_OVER_LIMIT: "Took the customer over their credit limit",
  DISCOUNT_UNAPPROVED: "Discount over the limit, not approved",
  EXPIRED_STOCK: "Sold stock past its date",
  INGREDIENT_SHORT: "An ingredient ran short of what the book held",
  TAX_DIFFERS: "Charged tax by rules that were not the ones in force",
  LATE_AFTER_STOCKTAKE:
    "Sold before a stock count, and arrived after it was posted",
  NEGATIVE_STOCK: "Sold more than the book held",
};
/** A flag in plain words; one nobody wrote words for reads as its own name. */
export const flagWord = (flag: string): string =>
  FLAG_WORDS[flag] ?? flag.toLowerCase().replaceAll("_", " ");

const METHOD_WORDS: Record<TenderMethod, string> = {
  CASH: "Cash",
  CREDIT: "Credit",
  EXTERNAL: "Paid outside Omari",
  QR: "Mobile money (QR)",
  USSD: "Mobile money (USSD)",
};
export const methodWord = (method: TenderMethod): string =>
  METHOD_WORDS[method];

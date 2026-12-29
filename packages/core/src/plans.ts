import type { PaymentProviderName } from "./payment-accounts";
import type { PayerNetwork } from "./payments";
import { z } from "zod";

import { zId, zMoney, zPhone } from "./schemas";

/*
 * Plans (design 7.25, build plan 8.1): what a business pays Omari each
 * month and may do. Plans are data the client sets in the console (OPEN-1).
 */

/** A limit: a whole number, or null for none. */
const zLimit = (least: number) =>
  z.number().int().min(least).max(100_000).nullable();

/** A plan as the console sets it. */
export const zPlanInput = z.strictObject({
  active: z.boolean(),
  /** Omari's fee on each mobile money payment, in hundredths of a percent. */
  feeBasisPoints: z.number().int().min(0).max(1000),
  isDefault: z.boolean(),
  maxBranches: zLimit(1),
  /** People besides the owner. */
  maxStaff: zLimit(0),
  name: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(2).max(60)),
  position: z.number().int().min(0).max(1000),
  /** Pesewas a month; a free plan costs nothing. */
  price: zMoney.refine((n) => n >= 0n, "Cannot be below nothing"),
  smsAllowance: z.number().int().min(0).max(1_000_000),
});
export type PlanInput = z.infer<typeof zPlanInput>;

/** A plan as the public site offers it. */
export type PlanOffer = Omit<PlanRow, "active" | "businesses" | "position">;

/** "5.58, -0.19": a point as a map app copies it. */
export const zMapPoint = z
  .string()
  .trim()
  .regex(
    /^-?\d{1,2}(\.\d+)?,\s*-?\d{1,3}(\.\d+)?$/,
    "Use two numbers, like 5.58, -0.19",
  )
  .refine((text) => {
    const [latitude = 0, longitude = 0] = text.split(",").map(Number);
    return Math.abs(latitude) <= 85 && Math.abs(longitude) <= 180;
  }, "That is not a place on the map");

/** How the public site says to reach Omari, as an operator sets it. */
export const zSiteContact = z.strictObject({
  address: z.string().trim().min(2, "Enter the address").max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a full email address").max(254)),
  hours: z.string().trim().min(2, "Enter the opening hours").max(80),
  mapPoint: zMapPoint,
  phone: z
    .string()
    .trim()
    .regex(
      /^\+?\d[\d ]{6,18}\d$/,
      "Enter a phone number, like +233 24 123 4567",
    ),
  whatsapp: zPhone,
});
export type SiteContact = z.output<typeof zSiteContact>;

/**
 * What a visitor is told before signing up: the plans on offer and the
 * terms a new business starts on, all of them set in the console.
 */
export interface SiteOffers {
  /** How to reach Omari; null until someone sets it in the console. */
  contact: null | SiteContact;
  plans: PlanOffer[];
  /** Days free from sign-up. */
  trialDays: number;
  /** Whole cedis of mobile money a business may take before Omari verifies it. */
  unverifiedLimitGhs: number;
  /** Days a new business has to send its verification details. */
  verificationDays: number;
}

/** A plan as the console lists it, with how many businesses are on it. */
export interface PlanRow {
  active: boolean;
  businesses: number;
  feeBasisPoints: number;
  id: string;
  isDefault: boolean;
  maxBranches: null | number;
  maxStaff: null | number;
  name: string;
  position: number;
  /** Pesewas a month. */
  price: string;
  smsAllowance: number;
}

/** A person at Omari moves a business to another plan, saying why. */
export const zPlanChange = z.strictObject({
  planId: zId,
  reason: z.string().trim().min(3).max(300),
});

export type SubscriptionStatus =
  "ACTIVE" | "CANCELLED" | "PAST_DUE" | "SUSPENDED" | "TRIAL";

/** A month of a plan, to pay or paid. */
export interface InvoiceView {
  /** Pesewas. */
  amount: string;
  /** The month it is for; null on one from before months were kept. */
  covers: null | { from: string; to: string };
  createdAt: string;
  id: string;
  number: string;
  paidAt: null | string;
  /** Where it is paid: Omari's payment page, on the web. */
  payPath: string;
  plan: string;
  state: "CANCELLED" | "EXPIRED" | "OPEN" | "PAID";
}

/**
 * What a business pays Omari for, as the invoice and the receipt print it.
 * Whoever holds the payment page's link may open it, so it names the
 * business and masks the number that paid.
 */
export interface ChargePaper extends Omit<
  InvoiceView,
  "id" | "payPath" | "plan"
> {
  business: { name: string; tin: null | string };
  /** How to reach Omari; null until it is set in the console. */
  contact: null | SiteContact;
  /** What was bought: "Business Plus plan, one month". */
  item: string;
  /** How it was paid; null until it is, or where Omari recorded it by hand. */
  paidBy: null | {
    from: string;
    network: PayerNetwork;
    reference: null | string;
  };
}

/** The path of an invoice as a PDF, and of its receipt once it is paid. */
export const invoicePaper = (payPath: string): string => `${payPath}/pdf`;
export const receiptPaper = (payPath: string): string =>
  `${payPath}/pdf?of=receipt`;

/** What a business is on, where its paying stands, and its invoices. */
export interface SubscriptionView {
  /** Newest first, the last twelve. */
  invoices: InvoiceView[];
  /** The end of the trial or of the months paid; null until approved. */
  paidThrough: null | string;
  plan: Omit<
    PlanRow,
    "active" | "businesses" | "id" | "isDefault" | "position"
  >;
  status: SubscriptionStatus;
  /** While past due: when mobile money and messages to customers stop. */
  suspendsAt: null | string;
}

/** A person at Omari records a month paid some other way, saying how. */
export const zSubscriptionPayment = z.strictObject({
  reason: z.string().trim().min(3).max(300),
});

/** A person at Omari gives a business days, saying why. */
export const zSubscriptionTime = z.strictObject({
  days: z.number().int().min(1).max(366),
  reason: z.string().trim().min(3).max(300),
});

/** One month of what Omari earned, from its own records (build plan 8.3). */
export interface RevenueMonth {
  /** Omari's fee on merchants' mobile money payments confirmed that month. */
  fees: { amount: string; payments: number };
  /** "2026-11". */
  month: string;
  /**
   * Of those fees, what shops' own accounts took: Paystack or Hubtel passes
   * it on under its agreement with Omari, so it is checked against theirs.
   */
  ownFees: {
    amount: string;
    payments: number;
    provider: PaymentProviderName;
  }[];
  /** What the provider paid into Omari's own account, against what it named. */
  paidToOmari: { amount: string; expected: string; payouts: number };
  /** Parts of messages sent for businesses: what SMS credits cost Omari. */
  smsParts: number;
  smsSold: { amount: string; credits: number };
  subscriptions: { amount: string; count: number };
}

export interface RevenueView {
  /** Newest first, the last twelve months. */
  months: RevenueMonth[];
  /** Pesewas one part of a message costs Omari; null until it is set. */
  smsCostPerPart: null | number;
}

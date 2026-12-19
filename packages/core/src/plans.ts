import { z } from "zod";

import { zId, zMoney } from "./schemas";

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
  maxDevices: zLimit(1),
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

/**
 * What a visitor is told before signing up: the plans on offer and the
 * terms a new business starts on, all of them set in the console.
 */
export interface SiteOffers {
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
  maxDevices: null | number;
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
  createdAt: string;
  id: string;
  number: string;
  paidAt: null | string;
  /** Where it is paid: Omari's payment page, on the web. */
  payPath: string;
  plan: string;
  state: "CANCELLED" | "EXPIRED" | "OPEN" | "PAID";
}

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

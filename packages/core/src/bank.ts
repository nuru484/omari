import { z } from "zod";

import { zId } from "./schemas";

/*
 * Bank assessment access (design 7.28): a bank's people sign in to their
 * own realm and read only what a business authorised their bank to see.
 * Omari shows evidence; it gives no score, rating or recommendation (D22).
 */

const zEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** A bank, as an operator adds it. */
export const zBankInput = z.strictObject({
  name: z.string().trim().min(2).max(120),
});

/** A person at a bank, as an operator adds them. */
export const zBankUserInput = z.strictObject({
  email: zEmail,
  name: z.string().trim().min(2).max(80),
});

export const zActive = z.strictObject({ active: z.boolean() });

export type BankUserStatus = "ACTIVE" | "DEACTIVATED" | "INVITED";

/** A bank in the console's register. */
export interface BankRow {
  /** False once Omari stops working with it. */
  active: boolean;
  id: string;
  name: string;
  users: BankUserRow[];
}

export interface BankUserRow {
  email: string;
  id: string;
  name: string;
  status: BankUserStatus;
  /** Whether their authenticator is confirmed. */
  twoFactor: boolean;
}

/** The signed-in person at a bank, as their pages know them. */
export interface BankUserView {
  bank: string;
  email: string;
  id: string;
  name: string;
}

/** What a bank user's sign-in or `me` answers once there is a session. */
export interface BankSession {
  /** Sent back as X-CSRF-Token on anything that changes something. */
  csrfToken: string;
  /** Shown once, at the sign-in that confirmed the authenticator. */
  recoveryCodes?: string[];
  user: BankUserView;
}

/** What an authorised bank may see, beside the business's name and what it sells. */
export const BANK_SCOPES = ["SALES", "SALES_AND_STOCK"] as const;
export type BankScope = (typeof BANK_SCOPES)[number];

/** How far back a bank may be let see, in months. */
export const BANK_HISTORY_MONTHS = [3, 6, 12, 24] as const;
/** How long an authorisation may last, in days. */
export const BANK_ACCESS_DAYS = [30, 90, 180, 365] as const;

const oneOf = <T extends number>(choices: readonly T[]) =>
  z.number().refine((value): value is T => choices.includes(value as T));

/** An owner authorising a bank (design 7.28): which, to see what, how far back, for how long. */
export const zBankAuthorise = z.strictObject({
  bankId: zId,
  days: oneOf(BANK_ACCESS_DAYS),
  historyMonths: oneOf(BANK_HISTORY_MONTHS),
  scope: z.enum(BANK_SCOPES),
});
export type BankAuthoriseInput = z.output<typeof zBankAuthorise>;

/**
 * What a bank sees and never sees under each scope, in the words an owner
 * reads before agreeing (UI-SPEC 4.11 item 263). The same words wherever
 * the choice is shown.
 */
export const bankScopeWords = (
  scope: BankScope,
): { never: string; sees: string; title: string } => ({
  never:
    "It never sees your customers' names or numbers, your staff, your prices or what each item cost you. Omari gives it no score and no opinion of your business.",
  sees:
    scope === "SALES"
      ? "Your sales: how much, how often, and how each was paid."
      : "Your sales: how much, how often, and how each was paid. And how your stock moved: what came in and what went out.",
  title: scope === "SALES" ? "Sales only" : "Sales and stock",
});

export type BankAuthorisationState = "ACTIVE" | "ENDED" | "EXPIRED";

/** One authorisation, as the owner sees it. */
export interface BankAuthorisationView {
  bank: { id: string; name: string };
  /** When it was ended by the owner, if it was. */
  endedAt: null | string;
  expiresAt: string;
  grantedAt: string;
  historyMonths: number;
  id: string;
  scope: BankScope;
  state: BankAuthorisationState;
}

/** What the owner's bank access page shows. */
export interface BankAccessView {
  /** Newest first: what stands now, and what has ended. */
  authorisations: BankAuthorisationView[];
  /** The banks Omari works with, to choose from. */
  banks: { id: string; name: string }[];
}

/** One time a bank's person read the business's records, as the owner sees it. */
export interface BankReadView {
  at: string;
  bank: string;
  id: string;
  kind: "EXPORT" | "VIEW";
  /** The person at the bank. */
  reader: string;
  /** The bank's own reference for what it read this for, if it gave one. */
  reference: null | string;
  what: string;
}

/** A business that authorises the signed-in person's bank, as the bank sees it. */
export interface BankBusinessRow {
  businessId: string;
  expiresAt: string;
  historyMonths: number;
  name: string;
  scope: BankScope;
}

/**
 * One month of a business's sales, as a bank sees it. Money is pesewas.
 * What was paid is always shown by what stands behind it, never as one
 * figure: confirmed by the payment provider, the business's own word, or
 * sold on credit.
 */
export interface BankReportMonth {
  /** Sold on credit. */
  credit: string;
  /** The days of this month inside the period. */
  days: number;
  /** YYYY-MM. */
  month: string;
  /** The business's own record: cash, and payments made outside Omari. */
  reported: string;
  /** What returns gave back in this month. */
  returned: string;
  returns: number;
  sales: number;
  /** Days with at least one sale. */
  sellingDays: number;
  total: string;
  /** Mobile money the payment provider confirmed. */
  verified: string;
}

/** A day of the week across the whole period: Monday is 1, Sunday 7. */
export interface BankReportWeekday {
  day: number;
  sales: number;
  sellingDays: number;
  total: string;
}

/** A month of stock activity: counts of what was recorded, never quantities or costs. */
export interface BankStockMonth {
  /** Stock written off or corrected by hand. */
  adjustments: number;
  /** Stocktakes finished. */
  counts: number;
  month: string;
  /** Different items sold. */
  productsSold: number;
  /** Deliveries received. */
  receipts: number;
}

/** How many documents a business may have up for its banks at once. */
export const MAX_SUPPLIED_DOCUMENTS = 20;
/** What the business calls a document it supplies. */
export const zSuppliedTitle = z.string().trim().min(2).max(120);
/**
 * What stands beside every document a business supplied itself, wherever
 * it is shown: it is the third kind of evidence, and the weakest.
 */
export const SUPPLIED_LABEL =
  "Supplied by the business. Omari has not checked it.";

/** A document a business put up for the banks it authorises. */
export interface SuppliedDocumentView {
  contentType: string;
  id: string;
  /** In bytes. */
  size: number;
  title: string;
  uploadedAt: string;
}

/**
 * What a bank sees of a business (design 7.28, UI-SPEC 4.11 item 268):
 * evidence of how it trades, and nothing that judges it. No score, rating
 * or recommendation is here or anywhere (D22), and nothing about any
 * customer.
 */
export interface BankReport {
  /** What changed sales after they were made, each kind on its own. */
  adjustments: {
    /** Sales entered by mistake and taken back. */
    corrections: { count: number; total: string };
    /** Goods returned and money given back. */
    refunds: { count: number; total: string };
    /** Payments the provider took back after confirming them. */
    reversals: { count: number; total: string };
  };
  business: { name: string; since: string };
  /** What the business supplied itself: its own paper, not Omari's record. */
  documents: SuppliedDocumentView[];
  coverage: {
    /** The first day the business recorded a sale on Omari, ever. */
    firstSaleOn: null | string;
    /** Phones holding sales they have not sent: recent figures may rise. */
    unsyncedPhones: number;
    /** When the figures were last worked out. */
    updatedAt: null | string;
    /** Days in the period are being worked out again. */
    updating: boolean;
  };
  /** Every month of the period, oldest first, whether or not anything sold. */
  months: BankReportMonth[];
  period: { from: string; to: string };
  /** Null when the business authorised sales only. */
  stock: BankStockMonth[] | null;
  terms: { expiresAt: string; historyMonths: number; scope: BankScope };
  /** Monday to Sunday. */
  weekdays: BankReportWeekday[];
}

/** The bank's own reference for the loan application it is reading for. */
const zReference = z.string().trim().min(1).max(60);
export const zBankReportQuery = z.strictObject({
  reference: zReference.optional(),
});
export const zBankExport = z.strictObject({
  format: z.enum(["CSV", "PRINT"]),
  reference: zReference.optional(),
});

/** A copy of the report to take away, marked with who took it, of what, and when. */
export interface BankExport {
  report: BankReport;
  watermark: {
    at: string;
    bank: string;
    business: string;
    reader: string;
    reference: null | string;
  };
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
/** "13 October 2026" for "2026-10-13". */
const dayWords = (date: string): string => {
  const [year, month, day] = date.split("-");
  return `${String(Number(day))} ${MONTHS[Number(month) - 1] ?? ""} ${year ?? ""}`;
};

/** A share of a whole, in whole percent; null when there is no whole. */
const percent = (part: bigint, whole: bigint): null | number =>
  whole === 0n ? null : Number((part * 100n) / whole);

/**
 * What the report covers and what it cannot show, in sentences a reader
 * must not miss (design 7.28: a coverage statement). The same words on the
 * page and on any copy taken.
 */
export function bankCoverageNotes(report: BankReport): string[] {
  const { coverage, months, period } = report;
  const sum = (pick: (month: BankReportMonth) => string) =>
    months.reduce((total, month) => total + BigInt(pick(month)), 0n);
  const [total, verified] = [sum((m) => m.total), sum((m) => m.verified)];
  const selling = months.reduce((days, month) => days + month.sellingDays, 0);
  const days = months.reduce((all, month) => all + month.days, 0);
  const share = percent(verified, total);
  return [
    `This covers ${dayWords(period.from)} to ${dayWords(period.to)}.`,
    coverage.firstSaleOn === null
      ? "The business has recorded no sale on Omari."
      : coverage.firstSaleOn > period.from
        ? `The business first recorded a sale on Omari on ${dayWords(coverage.firstSaleOn)}. There is nothing before that to show.`
        : `The business was already recording sales on Omari before ${dayWords(period.from)}.`,
    `It recorded sales on ${String(selling)} of the ${String(days)} days.`,
    share === null
      ? "No sales value is on record for this period."
      : `${String(share)}% of the sales value was paid by mobile money that the payment provider confirmed. The rest is the business's own record of cash, credit and other payments, which Omari cannot check.`,
    "Sales the business did not record on Omari are not here.",
    ...(coverage.unsyncedPhones > 0
      ? [
          `${String(coverage.unsyncedPhones)} of its phones ${coverage.unsyncedPhones === 1 ? "holds" : "hold"} sales not yet sent to Omari. Figures for recent days may rise.`,
        ]
      : []),
    ...(coverage.updating
      ? ["Some days are being worked out again now. Figures may change."]
      : []),
    "Omari reports what was recorded. It gives no score, rating or recommendation: the assessment is the bank's own.",
  ];
}

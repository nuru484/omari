import { z } from "zod";

import type { BrandingView } from "./branding";
import type { ErrorCode } from "./errors";
import { zId } from "./schemas";
import { type Access, can } from "./staff";

/*
 * The business statement: what a business bought, sold, was paid and was not
 * paid over a period, in one document it can hand to a lender. Every payment
 * says whose word it is, the mobile money provider's or the shop's own, and
 * no total adds the two together. Each statement has a number a lender can
 * check with Omari, and once made its figures never change.
 */

/** Up to so many lines are each printed; past it the page gives days. */
export const STATEMENT_LINES = 5000;

/** A statement covers a day at the least and a year at the most: what lenders ask for. */
export const STATEMENT_MAX_DAYS = 366;
const daysIn = (period: { from: string; to: string }) =>
  (Date.parse(period.to) - Date.parse(period.from)) / 86_400_000 + 1;
/** What is wrong with the days chosen, in words; null when nothing is. */
export const statementDaysProblem = (period: {
  from: string;
  to: string;
}): null | string =>
  daysIn(period) < 1
    ? "The first day is after the last. Choose days in order."
    : daysIn(period) > STATEMENT_MAX_DAYS
      ? "A statement covers up to 12 months. Choose fewer days, or make one for each year."
      : null;
export const zStatementPeriod = z
  .strictObject({
    branchId: zId.optional(),
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine((period) => statementDaysProblem(period) === null, {
    message: "A statement covers a day to a year",
    path: ["to"],
  });
export type StatementPeriod = z.output<typeof zStatementPeriod>;

/** The stretches a lender asks for: months, not days. */
export function statementPeriods(today: string) {
  /** The first of the month so many before this one. */
  const back = (months: number) => {
    const at = new Date(`${today.slice(0, 8)}01T00:00:00.000Z`);
    at.setUTCMonth(at.getUTCMonth() - months);
    return at.toISOString().slice(0, 10);
  };
  const lastOfPrevious = new Date(Date.parse(back(0)) - 86_400_000)
    .toISOString()
    .slice(0, 10);
  return [
    { from: back(0), label: "This month", to: today },
    { from: back(1), label: "Last month", to: lastOfPrevious },
    { from: back(2), label: "Last 3 months", to: today },
    { from: back(5), label: "Last 6 months", to: today },
    { from: back(11), label: "Last 12 months", to: today },
  ];
}

/** It holds what goods cost as well as what was sold. */
export const mayMakeStatement = (who: Access): boolean =>
  can(who, "report.view_financial") && can(who, "cost.view");

export const STATEMENT_SECTIONS = [
  "purchases",
  "sales",
  "received",
  "failed",
  "returns",
  "expenses",
  "credit",
] as const;
export type StatementSection = (typeof STATEMENT_SECTIONS)[number];

/** One line of any section: which of these it uses, and what for, its headings say. */
export interface StatementLine {
  /** Pesewas; null for goods whose cost was not written down. */
  amount: null | string;
  /** When it happened. */
  at: string;
  /** The day it belongs to. */
  day: string;
  how: null | string;
  reference: null | string;
  /** Confirmed by the mobile money provider. Null where nobody was to confirm it. */
  verified: boolean | null;
  what: null | string;
  who: null | string;
}

export const STATEMENT_WORDS: Record<
  StatementSection,
  {
    /** Said in place of its lines when there are none. */
    empty: string;
    /** The headings of the parts of a line it uses. */
    heads: Partial<
      Record<"how" | "reference" | "verified" | "what" | "who", string>
    >;
    /** Said under its title. */
    note?: string;
    /** Whether its lines have a time as well as a day. */
    timed: boolean;
    title: string;
  }
> = {
  credit: {
    empty: "Nothing was put on credit or paid back.",
    heads: { reference: "Note", what: "What happened", who: "Customer" },
    note: "What customers were allowed to pay later. An amount below zero takes off what is owed.",
    timed: true,
    title: "Credit",
  },
  expenses: {
    empty: "No expense was recorded.",
    heads: { reference: "Note", what: "For" },
    timed: false,
    title: "Expenses",
  },
  failed: {
    empty: "No payment failed.",
    heads: { how: "Network", reference: "Why", what: "For" },
    note: "Mobile money that was asked for and did not arrive. A customer who tried again is here once for each try, so this is not money lost.",
    timed: true,
    title: "Payments that failed",
  },
  purchases: {
    empty: "No goods were recorded as bought.",
    heads: {
      how: "Paid on the day",
      reference: "Supplier's number",
      what: "Goods",
      who: "Supplier",
    },
    timed: false,
    title: "Purchases",
  },
  received: {
    empty: "No payment was received.",
    heads: {
      how: "How",
      reference: "Reference",
      verified: "Whose word",
      what: "For",
      who: "Customer",
    },
    note: "Confirmed: the mobile money provider told Omari the money was paid. Recorded: the shop's own word, for cash and for money sent outside Omari.",
    timed: true,
    title: "Payments received",
  },
  returns: {
    empty: "Nothing was brought back.",
    heads: { how: "Given back as", reference: "Why", what: "What came back" },
    timed: true,
    title: "Returns",
  },
  sales: {
    empty: "Nothing was sold.",
    heads: {
      how: "Paid by",
      reference: "Number",
      what: "What was sold",
      who: "Customer",
    },
    timed: true,
    title: "Sales",
  },
};

/** Whose word a payment is. */
export const proofWord = (verified: boolean): string =>
  verified ? "Confirmed by mobile money" : "Recorded by the shop";

export interface StatementSum {
  /** Pesewas. */
  amount: string;
  count: number;
}

/** The figures of a statement, fixed when it is made. */
export interface StatementSummary {
  /** Null for a statement of some branches: credit belongs to the customer, not to a branch. */
  credit: null | {
    given: string;
    /** Owed by all customers at the end of the last day. */
    owed: string;
    paidBack: string;
    returned: string;
    writtenOff: string;
  };
  expenses: StatementSum;
  failed: StatementSum;
  purchases: StatementSum & {
    /** Paid to suppliers on the day the goods came. */
    paid: string;
    /** Deliveries with goods whose cost was not written down. */
    unpriced: number;
  };
  received: {
    confirmed: StatementSum;
    recorded: StatementSum;
    ways: (StatementSum & { how: string; verified: boolean })[];
  };
  /** `moneyBack` is what was handed back; the rest came off what a customer owed. */
  returns: StatementSum & { moneyBack: string };
  sales: StatementSum & { onCredit: string; tax: string };
}

/** What anyone holding a statement's number may read: nothing of any customer. */
export interface PublicStatement {
  business: string;
  /** The branches it covers; null for the whole business. */
  covers: null | string;
  from: string;
  issuedAt: string;
  number: string;
  summary: StatementSummary;
  to: string;
  /** Whether Omari had verified the business when it was made. */
  verified: boolean;
}

export interface StatementView extends PublicStatement {
  /** The page that confirms it. */
  checkUrl: string;
  id: string;
  issuedBy: null | string;
}
export type StatementRow = Pick<
  StatementView,
  "covers" | "from" | "id" | "issuedAt" | "issuedBy" | "number" | "to"
>;

export const STATEMENT_FORMATS = ["PDF", "XLSX"] as const;
export type StatementFileFormat = (typeof STATEMENT_FORMATS)[number];
/** A statement's file as it is made: asked for, then ready or not coming. */
export interface StatementFile {
  /** Why it is not coming; null for a fault of Omari's own. */
  error: ErrorCode | null;
  format: StatementFileFormat;
  id: string;
  /** Under the API's address, for ten minutes; null until it is ready. */
  path: null | string;
  status: "FAILED" | "QUEUED" | "READY";
}

/** One day of a statement too long to give line by line. */
export interface StatementDay {
  confirmed: string;
  day: string;
  expenses: string;
  failed: string;
  purchases: string;
  recorded: string;
  returns: string;
  sales: string;
}

/** Everything the printed statement is drawn from. */
export interface StatementDocument extends StatementView {
  brand: BrandingView;
  /** In place of `lines` when there are too many of them. */
  days: null | StatementDay[];
  lines: null | Record<StatementSection, StatementLine[]>;
  location: null | string;
  tin: null | string;
}

/** Letters and figures that cannot be taken for one another. */
export const STATEMENT_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** "7K4P92QXM3TD" as it is printed: "7K4P-92QX-M3TD". */
export const statementNumber = (number: string): string =>
  number.replace(/(.{4})(?=.)/g, "$1-");

/** A number as someone typed it, or null when it cannot be one. */
export function readStatementNumber(typed: string): null | string {
  const number = typed
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replaceAll("O", "0")
    .replace(/[IL]/g, "1");
  return new RegExp(`^[${STATEMENT_LETTERS}]{12}$`).test(number)
    ? number
    : null;
}

import { z } from "zod";

import type { TenderMethod } from "./sale-rules";
import { zId } from "./schemas";
import { type Access, can, type Permission } from "./staff";

/*
 * Reports (design 7.24). Each reads a period of days, for one branch or
 * the whole business, from the rollups the worker keeps (design 5.5) or,
 * for what must never be stale, from the records themselves. Every
 * report says when its figures were last worked out, whether they are
 * being worked out again, and which phones have not yet sent their sales
 * for the period. Amounts are pesewas as strings; quantities are
 * thousandths of a base unit.
 */

/** The longest a report's period may be. */
export const REPORT_MAX_DAYS = 366;

/** A period of days in Ghana, both included, for one branch or all of them. */
export const zReportPeriod = z
  .strictObject({
    branchId: zId.optional(),
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine((period) => period.from <= period.to, {
    message: "A period ends on or after the day it starts",
    path: ["to"],
  })
  .refine(
    (period) =>
      (Date.parse(period.to) - Date.parse(period.from)) / 86_400_000 <
      REPORT_MAX_DAYS,
    { message: "A period is at most a year", path: ["to"] },
  );
export type ReportPeriod = z.infer<typeof zReportPeriod>;

/** Taking a report out of Omari, as a sheet or to print: said first, so it is on record. */
export const zReportExport = z.strictObject({
  branchId: zId.optional(),
  format: z.enum(["CSV", "PRINT"]),
  from: z.iso.date(),
  to: z.iso.date(),
});

/** The sales history as an Excel file: any stretch of days, years included. */
export const zHistoryPeriod = z
  .strictObject({
    branchId: zId.optional(),
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine((period) => period.from <= period.to, {
    message: "A period ends on or after the day it starts",
    path: ["to"],
  });
export type HistoryPeriod = z.infer<typeof zHistoryPeriod>;

/** Where a report's figures stand. */
export interface ReportState {
  /** Phones that hold sales of the period they have not sent yet. */
  unsynced: {
    deviceId: string;
    lastSeenAt: null | string;
    /** Whoever sells on it. */
    name: string;
    /** What the phone itself is called. */
    phone: null | string;
    since: string;
  }[];
  /** When the newest day in the period was last worked out; null when it has no figures yet. */
  updatedAt: null | string;
  /** Days in the period are being worked out again: the figures may move. */
  updating: boolean;
}

export const REPORTS = [
  "daily",
  "sales",
  "payments",
  "products",
  "stock",
  "customers",
  "credit",
  "profit",
  "tax",
  "staff",
  "exceptions",
] as const;
export type ReportName = (typeof REPORTS)[number];

const REPORT_INFO: Record<
  ReportName,
  { about: string; permission: Permission; title: string }
> = {
  credit: {
    about: "What customers owe, how old it is, and what was repaid.",
    permission: "report.view_financial",
    title: "Credit",
  },
  customers: {
    about:
      "New and returning customers, the biggest buyers, and who agreed to messages.",
    permission: "report.view_financial",
    title: "Customers",
  },
  daily: {
    about: "One day: sales, how they were paid, returns, and who sold.",
    permission: "report.view_operational",
    title: "Daily summary",
  },
  exceptions: {
    about: "Payments that needed a look, and sales flagged for attention.",
    permission: "report.view_financial",
    title: "Exceptions",
  },
  payments: {
    about:
      "Mobile money: tries, how many went through, fees, and what was paid out.",
    permission: "report.view_financial",
    title: "Payments",
  },
  products: {
    about: "What sold, what it brought in and what it cost, best and slowest.",
    permission: "report.view_financial",
    title: "Products",
  },
  profit: {
    about: "What you sold, what it cost, what you spent, and what is left.",
    permission: "profit.view",
    title: "Expenses and profit",
  },
  sales: {
    about: "Sales by day, confirmed by the provider or recorded by you.",
    permission: "report.view_financial",
    title: "Sales",
  },
  staff: {
    about: "What each person sold, discounted and took back.",
    permission: "report.view_financial",
    title: "Staff",
  },
  stock: {
    about:
      "What is on hand and its worth, what is low, counts and what expires soon.",
    permission: "report.view_operational",
    title: "Stock",
  },
  tax: {
    about: "Tax charged, by rule, less what went back with returns.",
    permission: "report.view_financial",
    title: "Tax",
  },
};
export const reportInfo = (name: ReportName) => REPORT_INFO[name];

/**
 * Whether someone may open a report (design Appendix A): the day's by
 * whoever sees sales, stock's by whoever works with it, and the rest by
 * whoever may see the business's money.
 */
export const mayOpenReport = (who: Access, name: ReportName): boolean =>
  can(who, REPORT_INFO[name].permission) &&
  (name !== "daily" || can(who, "sale.view_own")) &&
  (name !== "stock" ||
    can(who, "stock.receive") ||
    can(who, "stock.count") ||
    can(who, "stock.adjust"));

export interface DailyReport {
  byMethod: {
    amount: string;
    count: number;
    method: TenderMethod;
    /** Confirmed by the provider; otherwise the shop's own word. */
    verified: boolean;
  }[];
  byStaff: StaffRow[];
  day: string;
  discount: string;
  /** Sales less returns. */
  net: string;
  /** Mobile money payments started and not yet settled either way, now. */
  pending: { amount: string; count: number };
  returned: string;
  returns: number;
  sales: number;
  state: ReportState;
  tax: string;
  total: string;
}

/** What stands behind a day's money: the provider's word, the shop's own, and credit. */
export function daySplit(day: Pick<DailyReport, "byMethod">): {
  credit: string;
  reported: string;
  verified: string;
} {
  let [verified, reported, credit] = [0n, 0n, 0n];
  for (const row of day.byMethod) {
    const amount = BigInt(row.amount);
    if (row.method === "CREDIT") credit += amount;
    else if (row.verified) verified += amount;
    else reported += amount;
  }
  return {
    credit: credit.toString(),
    reported: reported.toString(),
    verified: verified.toString(),
  };
}

export interface StaffRow {
  discount: string;
  /** The member as the business knows them; null for sales customers started themselves. */
  name: null | string;
  returned: string;
  returns: number;
  sales: number;
  total: string;
}

export interface SalesDay {
  /** Put on credit. */
  credit: string;
  day: string;
  /** Sold with products named. The rest was amounts alone. */
  detailed: string;
  discount: string;
  net: string;
  /** The shop's own word: cash, or money sent outside Omari. */
  reported: string;
  returned: string;
  sales: number;
  total: string;
  /** Confirmed by the mobile money provider. */
  verified: string;
}

export interface SalesReport {
  days: SalesDay[];
  state: ReportState;
  totals: Omit<SalesDay, "day">;
}

export interface PaymentsReport {
  /** What went through, before fees. */
  amount: string;
  attempts: number;
  failed: number;
  /** Omari's and the provider's fees on what went through, where they are known. */
  fees: string;
  net: string;
  /** Of what went through: what has reached the wallet, and what has not yet. */
  paidOut: string;
  state: ReportState;
  succeeded: number;
  toPayOut: string;
  /** Still waiting for the customer or the provider. */
  waiting: number;
}

export interface ProductRow {
  baseUnit: string;
  /** Only for who may see cost; null where no cost is on record. */
  cost?: null | string;
  /** Revenue of the lines whose cost is known, less that cost. */
  margin?: null | string;
  name: string;
  quantity: string;
  returnedAmount: string;
  returnedQuantity: string;
  revenue: string;
  variantId: string;
}

export interface ProductsReport {
  /** The 100 that brought in most. */
  best: ProductRow[];
  /** Counted items in use that sold nothing in the period, the most on hand first: up to 50. */
  slow: { baseUnit: string; name: string; onHand: string; variantId: string }[];
  /** Items that sold in the period. */
  sold: number;
  state: ReportState;
}

export interface StockReport {
  /** Batches that pass their date within 30 days, soonest first: up to 50. */
  expiring: { expiresOn: string; name: string; quantity: string }[];
  /** Counted items with stock on record. */
  items: number;
  /** At or below their reorder level, the shortest first: up to 50. */
  low: { baseUnit: string; name: string; onHand: string; reorderAt: string }[];
  /** Stock that moved in the period, by kind. */
  movements: { count: number; type: string }[];
  /** Below nothing on the book. */
  negative: number;
  state: ReportState;
  /** What is on hand is worth, at average cost, where cost is known. Only for who may see cost. */
  value?: string;
  /** Counts posted in the period, and what they found, at cost. */
  variances: { counts: number; lines: number; worth?: string };
}

export interface CustomersReport {
  /** Customers who bought in the period. */
  buyers: number;
  consent: { agreed: number; none: number; stopped: number };
  /** Added in the period. */
  added: number;
  /** Bought more than once in the period. */
  repeat: number;
  state: ReportState;
  /** The 20 who bought most. */
  top: { name: string; sales: number; total: string }[];
  total: number;
}

export interface CreditReport {
  /** What is owed now, by how long it has been owing. */
  ageing: { amount: string; customers: number; label: string }[];
  /** Put on credit in the period. */
  charged: string;
  debtors: number;
  /** Owed to the business now. */
  owed: string;
  /** Paid towards credit in the period: cash recorded, and mobile money confirmed. */
  repaid: string;
  repaidVerified: string;
  state: ReportState;
  writtenOff: string;
}

export interface ProfitReport {
  /** What the goods sold cost, where the cost is known. */
  costOfGoods: string;
  /** What the report cannot see. */
  coverage: {
    /** Sales, before tax and returns, whose cost is known. */
    costed: string;
    /** Sales with their products named. */
    detailed: string;
    /** All sales of the period, for the two above to be read against. */
    sales: string;
  };
  expenses: string;
  expensesByCategory: { amount: string; name: string }[];
  /** Revenue less the cost of goods and expenses. */
  profit: string;
  returned: string;
  /** Sales less returns and tax. */
  revenue: string;
  state: ReportState;
  /** Tax charged, less tax on returns. */
  tax: string;
  total: string;
}

export interface TaxReport {
  byRule: {
    charged: string;
    name: string;
    /** Charged less what went back. */
    net: string;
    rateBp: number;
    returned: string;
  }[];
  charged: string;
  net: string;
  returned: string;
  /** Sales that carried tax, and all sales, in the period. */
  sales: { taxed: number; total: number };
  state: ReportState;
}

export interface StaffReport {
  rows: StaffRow[];
  state: ReportState;
}

export interface ExceptionsReport {
  /** Sales of the period flagged for someone to look at, by what was flagged. */
  flagged: { flag: string; sales: number }[];
  /** Payment issues raised in the period, by kind. */
  payments: { kind: string; open: number; resolved: number }[];
  /** Operations a phone sent that are held for a manager, now. */
  held: number;
  state: ReportState;
}

export interface Reports {
  credit: CreditReport;
  customers: CustomersReport;
  daily: DailyReport;
  exceptions: ExceptionsReport;
  payments: PaymentsReport;
  products: ProductsReport;
  profit: ProfitReport;
  sales: SalesReport;
  staff: StaffReport;
  stock: StockReport;
  tax: TaxReport;
}

/** The notes a profit report carries about what it could not see; none when it saw everything. */
export function coverageNotes(coverage: ProfitReport["coverage"]): string[] {
  const sales = BigInt(coverage.sales);
  if (sales <= 0n) return [];
  const share = (part: string) => Number((BigInt(part) * 1000n) / sales) / 10;
  const notes: string[] = [];
  const costed = share(coverage.costed);
  if (costed < 100)
    notes.push(
      `The cost is known for ${String(costed)}% of what was sold. The rest is counted as costing nothing, so the profit shown is higher than the real one.`,
    );
  const detailed = share(coverage.detailed);
  if (detailed < 100)
    notes.push(
      `${String(detailed)}% of what was sold had its products named. The rest was recorded as amounts alone, with no cost to take off.`,
    );
  return notes;
}

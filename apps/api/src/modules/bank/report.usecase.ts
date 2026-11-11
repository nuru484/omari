import type {
  BankExport,
  BankReport,
  BankReportMonth,
  BankStockMonth,
} from "@omari/core";

import type { Tx } from "../../platform/db";
import type { BankUserContext } from "./bank-user";

import { type Authorised, withBankAccess } from "./access";
import { liveDocuments } from "./documents.usecase";

const DAY_MS = 86_400_000;
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);
const text = (value: bigint | null | undefined): string =>
  (value ?? 0n).toString();

/** Today, and the same day `months` back: the reach a business allowed. Accra keeps UTC. */
function reach(months: number, now: Date): { from: Date; to: Date } {
  const to = new Date(`${dayOf(now)}T00:00:00Z`);
  const from = new Date(to);
  from.setUTCDate(1);
  from.setUTCMonth(from.getUTCMonth() - months);
  // The same day of that month, or its last day when it is shorter.
  const last = new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0),
  ).getUTCDate();
  from.setUTCDate(Math.min(to.getUTCDate(), last));
  return { from, to };
}

/** Every month a period touches, oldest first, with how many of its days are inside. */
function monthsOf(from: Date, to: Date): { days: number; month: string }[] {
  const months: { days: number; month: string }[] = [];
  const at = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  while (at <= to) {
    const next = new Date(
      Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1),
    );
    const first = Math.max(at.getTime(), from.getTime());
    const last = Math.min(next.getTime() - DAY_MS, to.getTime());
    months.push({
      days: Math.round((last - first) / DAY_MS) + 1,
      month: dayOf(at).slice(0, 7),
    });
    at.setTime(next.getTime());
  }
  return months;
}

/**
 * Builds what a bank may see (design 7.28): figures from the business's
 * own rollups and records, inside the reach it allowed. Nothing here reads
 * a customer, a member of staff, a price or a cost, and nothing judges:
 * there is no score to compute (D22).
 */
async function buildReport(
  tx: Tx,
  businessId: string,
  terms: Authorised,
  now: Date,
): Promise<BankReport> {
  const { from, to } = reach(terms.historyMonths, now);
  const [start, end] = [dayOf(from), dayOf(to)];
  const calendar = monthsOf(from, to);

  const sold = await tx.$queryRaw<
    {
      credit: bigint;
      month: string;
      reported: bigint;
      returned: bigint;
      returns: number;
      sales: number;
      selling: number;
      total: bigint;
      verified: bigint;
    }[]
  >`
    SELECT to_char(business_date, 'YYYY-MM') AS month,
      sum(sales)::int AS sales, sum(total) AS total, sum(verified) AS verified,
      sum(reported) AS reported, sum(credit) AS credit,
      sum(returns)::int AS returns, sum(returned) AS returned,
      (count(DISTINCT business_date) FILTER (WHERE sales > 0))::int AS selling
    FROM daily_branch_rollup
    WHERE business_id = ${businessId}::uuid
      AND business_date >= ${start}::date AND business_date <= ${end}::date
    GROUP BY 1`;
  const months: BankReportMonth[] = calendar.map(({ days, month }) => {
    const row = sold.find((found) => found.month === month);
    return {
      credit: text(row?.credit),
      days,
      month,
      reported: text(row?.reported),
      returned: text(row?.returned),
      returns: row?.returns ?? 0,
      sales: row?.sales ?? 0,
      sellingDays: row?.selling ?? 0,
      total: text(row?.total),
      verified: text(row?.verified),
    };
  });

  const week = await tx.$queryRaw<
    { day: number; sales: number; selling: number; total: bigint }[]
  >`
    SELECT extract(isodow FROM business_date)::int AS day,
      sum(sales)::int AS sales, sum(total) AS total,
      (count(DISTINCT business_date) FILTER (WHERE sales > 0))::int AS selling
    FROM daily_branch_rollup
    WHERE business_id = ${businessId}::uuid
      AND business_date >= ${start}::date AND business_date <= ${end}::date
    GROUP BY 1`;

  const returns = await tx.$queryRaw<
    { count: number; mistake: boolean; total: bigint }[]
  >`
    SELECT (reason = 'MISTAKE') AS mistake, count(*)::int AS count,
      coalesce(sum(total), 0) AS total
    FROM sale_return
    WHERE business_id = ${businessId}::uuid
      AND created_at >= ${start}::date AND created_at < ${end}::date + interval '1 day'
    GROUP BY 1`;
  const [reversed] = await tx.$queryRaw<{ count: number; total: bigint }[]>`
    SELECT count(*)::int AS count, coalesce(sum(amount), 0) AS total
    FROM payment_attempt
    WHERE business_id = ${businessId}::uuid AND status = 'REVERSED'
      AND initiated_at >= ${start}::date AND initiated_at < ${end}::date + interval '1 day'`;
  const returned = (mistake: boolean) => {
    const row = returns.find((found) => found.mistake === mistake);
    return { count: row?.count ?? 0, total: text(row?.total) };
  };

  const [first] = await tx.$queryRaw<{ on: Date | null }[]>`
    SELECT min(business_date) AS on FROM daily_branch_rollup
    WHERE business_id = ${businessId}::uuid AND sales > 0`;
  const [kept] = await tx.$queryRaw<{ at: Date | null }[]>`
    SELECT max(computed_at) AS at FROM daily_branch_rollup
    WHERE business_id = ${businessId}::uuid
      AND business_date >= ${start}::date AND business_date <= ${end}::date`;
  const [dirty] = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM rollup_dirty
    WHERE business_id = ${businessId}::uuid
      AND business_date >= ${start}::date AND business_date <= ${end}::date`;
  const behind = await tx.device.count({
    where: {
      businessId,
      oldestQueuedAt: { not: null },
      queueLength: { gt: 0 },
      status: "ACTIVE",
    },
  });
  const business = await tx.business.findUniqueOrThrow({
    select: { createdAt: true, name: true },
    where: { id: businessId },
  });

  return {
    adjustments: {
      corrections: returned(true),
      refunds: returned(false),
      reversals: { count: reversed?.count ?? 0, total: text(reversed?.total) },
    },
    business: { name: business.name, since: business.createdAt.toISOString() },
    documents: await liveDocuments(tx, businessId),
    coverage: {
      firstSaleOn: first?.on ? dayOf(first.on) : null,
      unsyncedPhones: behind,
      updatedAt: kept?.at?.toISOString() ?? null,
      updating: (dirty?.n ?? 0) > 0,
    },
    months,
    period: { from: start, to: end },
    stock:
      terms.scope === "SALES_AND_STOCK"
        ? await stockActivity(tx, businessId, start, end, calendar)
        : null,
    terms: {
      expiresAt: terms.expiresAt.toISOString(),
      historyMonths: terms.historyMonths,
      scope: terms.scope,
    },
    weekdays: [1, 2, 3, 4, 5, 6, 7].map((day) => {
      const row = week.find((found) => found.day === day);
      return {
        day,
        sales: row?.sales ?? 0,
        sellingDays: row?.selling ?? 0,
        total: text(row?.total),
      };
    }),
  };
}

/** How stock moved, month by month, as counts of what was recorded: never a quantity or a cost. */
async function stockActivity(
  tx: Tx,
  businessId: string,
  start: string,
  end: string,
  calendar: { month: string }[],
): Promise<BankStockMonth[]> {
  interface Counted {
    month: string;
    n: number;
  }
  const receipts = await tx.$queryRaw<Counted[]>`
    SELECT to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, count(*)::int AS n
    FROM stock_receipt
    WHERE business_id = ${businessId}::uuid
      AND received_at >= ${start}::date AND received_at < ${end}::date + interval '1 day'
    GROUP BY 1`;
  const adjustments = await tx.$queryRaw<Counted[]>`
    SELECT to_char(adjusted_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, count(*)::int AS n
    FROM stock_adjustment
    WHERE business_id = ${businessId}::uuid
      AND adjusted_at >= ${start}::date AND adjusted_at < ${end}::date + interval '1 day'
    GROUP BY 1`;
  const counts = await tx.$queryRaw<Counted[]>`
    SELECT to_char(closed_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, count(*)::int AS n
    FROM stocktake
    WHERE business_id = ${businessId}::uuid AND status = 'POSTED'
      AND closed_at >= ${start}::date AND closed_at < ${end}::date + interval '1 day'
    GROUP BY 1`;
  const products = await tx.$queryRaw<Counted[]>`
    SELECT to_char(business_date, 'YYYY-MM') AS month, count(DISTINCT variant_id)::int AS n
    FROM daily_product_rollup
    WHERE business_id = ${businessId}::uuid AND quantity > 0
      AND business_date >= ${start}::date AND business_date <= ${end}::date
    GROUP BY 1`;
  const of = (rows: Counted[], month: string) =>
    rows.find((row) => row.month === month)?.n ?? 0;
  return calendar.map(({ month }) => ({
    adjustments: of(adjustments, month),
    counts: of(counts, month),
    month,
    productsSold: of(products, month),
    receipts: of(receipts, month),
  }));
}

/**
 * A bank's person opens a business's report (UI-SPEC 4.11 item 268). The
 * look is written down for the owner, with the bank's own reference for
 * the application it is reading for, if it gave one.
 */
export const bankReport = (
  bankUser: BankUserContext,
  businessId: string,
  reference?: string,
): Promise<BankReport> =>
  withBankAccess(
    bankUser,
    businessId,
    { kind: "VIEW", what: "report", ...(reference ? { reference } : {}) },
    (tx, terms) => buildReport(tx, businessId, terms, new Date()),
  );

/**
 * A bank's person takes a copy of the report (item 269). It is written
 * down as a copy taken before any of it is handed over, and the copy
 * carries who took it, of which business, for which bank and when, so a
 * copy found anywhere says where it came from.
 */
export const exportBankReport = (
  bankUser: BankUserContext,
  businessId: string,
  input: { format: "CSV" | "PRINT"; reference?: string | undefined },
): Promise<BankExport> =>
  withBankAccess(
    bankUser,
    businessId,
    {
      kind: "EXPORT",
      what: "report",
      ...(input.reference ? { reference: input.reference } : {}),
    },
    async (tx, terms) => {
      const now = new Date();
      const report = await buildReport(tx, businessId, terms, now);
      return {
        report,
        watermark: {
          at: now.toISOString(),
          bank: bankUser.bank,
          business: report.business.name,
          reader: bankUser.name,
          reference: input.reference ?? null,
        },
      };
    },
  );

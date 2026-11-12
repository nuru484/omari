import type { BusinessStatus, PlatformReport, ReportPeriod } from "@omari/core";

import { type OperatorContext, withOperatorScope } from "./operator";

/*
 * The console's report on the whole of Omari for a period of days. Sales
 * come from the same rollups each business's own reports read, so the two
 * cannot differ; payments, messages and applications are counted from
 * their records. Accra keeps UTC, so a day is UTC's. A sum of whole
 * pesewas is cast back to one: Postgres adds bigints up as a numeric.
 */

const TOP = 10;

export const platformReport = (
  operator: OperatorContext,
  period: Pick<ReportPeriod, "from" | "to">,
): Promise<PlatformReport> =>
  withOperatorScope(operator, { permission: "merchant.read" }, async (tx) => {
    const from = new Date(`${period.from}T00:00:00Z`);
    const until = new Date(Date.parse(`${period.to}T00:00:00Z`) + 86_400_000);

    const days = await tx.$queryRaw<
      {
        businesses: bigint;
        credit: bigint;
        day: Date;
        reported: bigint;
        returned: bigint;
        sales: bigint;
        total: bigint;
        verified: bigint;
      }[]
    >`
      SELECT business_date AS day, sum(sales) AS sales,
        sum(total)::bigint AS total, sum(verified)::bigint AS verified,
        sum(reported)::bigint AS reported, sum(credit)::bigint AS credit,
        sum(returned)::bigint AS returned,
        count(DISTINCT business_id) FILTER (WHERE sales > 0) AS businesses
      FROM daily_branch_rollup
      WHERE business_date >= ${from}::date AND business_date < ${until}::date
      GROUP BY 1
      HAVING sum(sales) > 0 OR sum(returned) > 0
      ORDER BY 1`;
    const top = await tx.$queryRaw<
      { business_id: string; name: string; sales: bigint; total: bigint }[]
    >`
      SELECT r.business_id, b.name, sum(r.sales) AS sales,
        sum(r.total)::bigint AS total
      FROM daily_branch_rollup r JOIN business b ON b.id = r.business_id
      WHERE r.business_date >= ${from}::date AND r.business_date < ${until}::date
      GROUP BY 1, 2
      HAVING sum(r.sales) > 0
      ORDER BY sum(r.total) DESC, r.business_id
      LIMIT ${TOP}`;
    const [selling] = await tx.$queryRaw<{ count: bigint }[]>`
      SELECT count(DISTINCT business_id) AS count
      FROM daily_branch_rollup
      WHERE business_date >= ${from}::date AND business_date < ${until}::date
        AND sales > 0`;
    const payments = await tx.$queryRaw<
      {
        amount: bigint;
        attempts: bigint;
        failed: bigint;
        fees: bigint;
        network: string;
        succeeded: bigint;
        waiting: bigint;
      }[]
    >`
      SELECT payer_network::text AS network, count(*) AS attempts,
        count(*) FILTER (WHERE status = 'SUCCEEDED') AS succeeded,
        count(*) FILTER (WHERE status = 'FAILED') AS failed,
        count(*) FILTER (WHERE status IN ('CREATED', 'PENDING', 'UNKNOWN')) AS waiting,
        coalesce(sum(amount) FILTER (WHERE status = 'SUCCEEDED'), 0)::bigint AS amount,
        coalesce(sum(platform_fee) FILTER (WHERE status = 'SUCCEEDED'), 0)::bigint AS fees
      FROM payment_attempt
      WHERE platform_charge_id IS NULL
        AND initiated_at >= ${from} AND initiated_at < ${until}
      GROUP BY 1
      ORDER BY 1`;
    // Sent is "a provider took it", whatever it said afterwards.
    const [messages] = await tx.$queryRaw<
      { delivered: bigint; failed: bigint; sent: bigint }[]
    >`
      SELECT count(*) AS sent,
        count(*) FILTER (WHERE status = 'DELIVERED') AS delivered,
        count(*) FILTER (WHERE status = 'FAILED') AS failed
      FROM sms_message
      WHERE created_at >= ${from} AND created_at < ${until}
        AND sent_at IS NOT NULL AND status IN ('SENT', 'DELIVERED', 'FAILED')`;
    const [cases] = await tx.$queryRaw<
      { decided: bigint; submitted: bigint }[]
    >`
      SELECT
        count(*) FILTER (WHERE submitted_at >= ${from} AND submitted_at < ${until}) AS submitted,
        count(*) FILTER (WHERE decided_at >= ${from} AND decided_at < ${until}) AS decided
      FROM verification_case`;
    const byStatus = await tx.business.groupBy({
      _count: true,
      by: ["status"],
      orderBy: { status: "asc" },
    });

    const sum = <T>(rows: T[], pick: (row: T) => bigint) =>
      rows.reduce((total, row) => total + pick(row), 0n);
    return {
      businesses: {
        byStatus: byStatus.map((row) => ({
          count: row._count,
          status: row.status satisfies BusinessStatus,
        })),
        decided: Number(cases?.decided ?? 0n),
        selling: Number(selling?.count ?? 0n),
        submitted: Number(cases?.submitted ?? 0n),
      },
      days: days.map((row) => ({
        businesses: Number(row.businesses),
        credit: row.credit.toString(),
        day: row.day.toISOString().slice(0, 10),
        reported: row.reported.toString(),
        sales: Number(row.sales),
        total: row.total.toString(),
        verified: row.verified.toString(),
      })),
      messages: {
        delivered: Number(messages?.delivered ?? 0n),
        failed: Number(messages?.failed ?? 0n),
        sent: Number(messages?.sent ?? 0n),
      },
      payments: {
        amount: sum(payments, (row) => row.amount).toString(),
        attempts: Number(sum(payments, (row) => row.attempts)),
        byNetwork: payments.map((row) => ({
          failed: Number(row.failed),
          network: row.network,
          succeeded: Number(row.succeeded),
        })),
        failed: Number(sum(payments, (row) => row.failed)),
        fees: sum(payments, (row) => row.fees).toString(),
        succeeded: Number(sum(payments, (row) => row.succeeded)),
        waiting: Number(sum(payments, (row) => row.waiting)),
      },
      top: top.map((row) => ({
        businessId: row.business_id,
        name: row.name,
        sales: Number(row.sales),
        total: row.total.toString(),
      })),
      totals: {
        credit: sum(days, (row) => row.credit).toString(),
        reported: sum(days, (row) => row.reported).toString(),
        returned: sum(days, (row) => row.returned).toString(),
        sales: Number(sum(days, (row) => row.sales)),
        total: sum(days, (row) => row.total).toString(),
        verified: sum(days, (row) => row.verified).toString(),
      },
    };
  });

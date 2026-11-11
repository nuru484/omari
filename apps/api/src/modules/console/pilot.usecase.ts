import type { PilotMeasuresView, PilotWeek, StalePhoneRow } from "@omari/core";

import { type OperatorContext, withOperatorScope } from "./operator";

const DAY_MS = 24 * 60 * 60_000;
const WEEKS = 8;

/**
 * The phones that have held something unsent for more than a day, the
 * longest-waiting first, 50 at a time (UI-SPEC 4.10 item 262). A sale on
 * such a phone exists nowhere else. No number is here: whom to call is on
 * the business's record, which asks for a reason.
 */
export const stalePhones = (
  operator: OperatorContext,
  after?: { deviceId: string; since: string },
): Promise<{ next: null | StalePhoneRow; phones: StalePhoneRow[] }> =>
  withOperatorScope(operator, { permission: "merchant.read" }, async (tx) => {
    const rows = await tx.device.findMany({
      orderBy: [{ oldestQueuedAt: "asc" }, { id: "asc" }],
      select: {
        appVersion: true,
        branch: {
          select: { business: { select: { name: true } }, name: true },
        },
        businessId: true,
        code: true,
        id: true,
        lastSeenAt: true,
        name: true,
        oldestQueuedAt: true,
        queueLength: true,
      },
      take: 51,
      where: {
        status: "ACTIVE",
        ...(after
          ? {
              AND: [
                { oldestQueuedAt: { lt: new Date(Date.now() - DAY_MS) } },
                {
                  OR: [
                    { oldestQueuedAt: { gt: new Date(after.since) } },
                    {
                      id: { gt: after.deviceId },
                      oldestQueuedAt: new Date(after.since),
                    },
                  ],
                },
              ],
            }
          : { oldestQueuedAt: { lt: new Date(Date.now() - DAY_MS) } }),
      },
    });
    const phones = rows.slice(0, 50).map((row) => ({
      appVersion: row.appVersion,
      branch: row.branch.name,
      businessId: row.businessId,
      businessName: row.branch.business.name,
      code: row.code,
      deviceId: row.id,
      lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
      name: row.name,
      oldestQueuedAt: (row.oldestQueuedAt ?? new Date(0)).toISOString(),
      queued: row.queueLength,
    }));
    return { next: rows.length > 50 ? (phones.at(-1) ?? null) : null, phones };
  });

interface Counted {
  week: Date;
}

/**
 * The pilot's measures (design 1.7, UI-SPEC 4.10 item 261), a week at a
 * time for the last eight, from Omari's own records. A week is Monday to
 * Sunday; Accra keeps UTC, so it is UTC's.
 *
 * Two of the design's six are not here: whether an opt-out is honoured
 * within one send is a rule the sender keeps and its tests prove, and a
 * bank officer's review is something a person records.
 *
 * ponytail: the design's stock target is "within tolerance", and no
 * tolerance is agreed yet (OPEN-3): a line counts here only when it
 * matched the book exactly, which is the strictest reading.
 */
export const pilotMeasures = (
  operator: OperatorContext,
): Promise<PilotMeasuresView> =>
  withOperatorScope(operator, { permission: "merchant.read" }, async (tx) => {
    const monday = new Date();
    monday.setUTCHours(0, 0, 0, 0);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const since = new Date(monday.getTime() - (WEEKS - 1) * 7 * DAY_MS);

    const payments = await tx.$queryRaw<
      (Counted & { approved: bigint; within: bigint })[]
    >`
      SELECT date_trunc('week', initiated_at AT TIME ZONE 'UTC') AS week,
        count(*) AS approved,
        count(*) FILTER (WHERE confirmed_at - initiated_at <= interval '5 minutes') AS within
      FROM payment_attempt
      WHERE status = 'SUCCEEDED' AND initiated_at >= ${since}
      GROUP BY 1`;
    const unmatched = await tx.$queryRaw<
      (Counted & { duplicates: bigint; orphans: bigint })[]
    >`
      SELECT date_trunc('week', created_at AT TIME ZONE 'UTC') AS week,
        count(*) FILTER (WHERE kind = 'DUPLICATE_PAYMENT') AS duplicates,
        count(*) FILTER (WHERE kind = 'ORPHAN_PROVIDER_TXN') AS orphans
      FROM payment_exception
      WHERE created_at >= ${since}
        AND kind IN ('DUPLICATE_PAYMENT', 'ORPHAN_PROVIDER_TXN')
      GROUP BY 1`;
    const stock = await tx.$queryRaw<
      (Counted & { counted: bigint; matched: bigint })[]
    >`
      SELECT date_trunc('week', counted_at AT TIME ZONE 'UTC') AS week,
        count(*) AS counted,
        count(*) FILTER (WHERE counted = book) AS matched
      FROM stocktake_line
      WHERE counted_at >= ${since}
      GROUP BY 1`;
    const usage = await tx.$queryRaw<(Counted & { five: bigint })[]>`
      SELECT week, count(*) FILTER (WHERE days >= 5) AS five
      FROM (
        SELECT business_id, date_trunc('week', business_date) AS week,
          count(DISTINCT business_date) AS days
        FROM daily_branch_rollup
        WHERE business_date >= ${since}::date AND sales > 0
        GROUP BY 1, 2
      ) AS selling
      GROUP BY 1`;
    // Accepted is "a provider took it", whatever it said afterwards.
    const sms = await tx.$queryRaw<
      (Counted & { accepted: bigint; delivered: bigint })[]
    >`
      SELECT date_trunc('week', created_at AT TIME ZONE 'UTC') AS week,
        count(*) AS accepted,
        count(*) FILTER (WHERE status = 'DELIVERED') AS delivered
      FROM sms_message
      WHERE created_at >= ${since} AND sent_at IS NOT NULL
        AND status IN ('SENT', 'DELIVERED', 'FAILED')
      GROUP BY 1`;

    const weeks: PilotWeek[] = [];
    for (let back = 0; back < WEEKS; back++) {
      const start = new Date(monday.getTime() - back * 7 * DAY_MS);
      const weekStart = start.toISOString().slice(0, 10);
      const of = <T extends Counted>(rows: T[]) =>
        rows.find((row) => row.week.toISOString().slice(0, 10) === weekStart);
      const [paid, lost, counts, sold, texts] = [
        of(payments),
        of(unmatched),
        of(stock),
        of(usage),
        of(sms),
      ];
      weeks.push({
        payments: {
          approved: Number(paid?.approved ?? 0),
          withinFiveMinutes: Number(paid?.within ?? 0),
        },
        sms: {
          accepted: Number(texts?.accepted ?? 0),
          delivered: Number(texts?.delivered ?? 0),
        },
        stock: {
          counted: Number(counts?.counted ?? 0),
          matched: Number(counts?.matched ?? 0),
        },
        unmatched: {
          duplicates: Number(lost?.duplicates ?? 0),
          orphans: Number(lost?.orphans ?? 0),
        },
        usage: { sellingFiveDays: Number(sold?.five ?? 0) },
        weekStart,
      });
    }
    return {
      approvedBusinesses: await tx.business.count({
        where: { status: "APPROVED" },
      }),
      weeks,
    };
  });

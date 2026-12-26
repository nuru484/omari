import type {
  PaymentProviderName,
  RevenueMonth,
  RevenueView,
} from "@omari/core";

import { setting } from "../../platform/settings";
import { type OperatorContext, withOperatorScope } from "./operator";

/*
 * What Omari earned, month by month, from its own records (design 7.25,
 * build plan 8.3): subscriptions and SMS credits paid to it, its fee on
 * merchants' mobile money, the parts of messages it sent, and what the
 * provider paid into its own account. Accra keeps UTC, so a month is UTC's.
 */

interface Row {
  month: string;
}

const MONTHS = 12;

export const revenue = (operator: OperatorContext): Promise<RevenueView> =>
  withOperatorScope(
    operator,
    { permission: "payment.reconcile" },
    async (tx) => {
      const since = new Date();
      since.setUTCDate(1);
      since.setUTCHours(0, 0, 0, 0);
      since.setUTCMonth(since.getUTCMonth() - (MONTHS - 1));

      const charges = await tx.$queryRaw<
        (Row & {
          amount: bigint;
          count: bigint;
          credits: bigint;
          kind: string;
        })[]
      >`
      SELECT to_char(paid_at, 'YYYY-MM') AS month, kind::text AS kind,
        sum(amount) AS amount, count(*) AS count, coalesce(sum(credits), 0) AS credits
      FROM platform_charge
      WHERE status = 'PAID' AND paid_at >= ${since}
      GROUP BY 1, 2`;
      const fees = await tx.$queryRaw<
        (Row & { amount: bigint; count: bigint })[]
      >`
      SELECT to_char(confirmed_at, 'YYYY-MM') AS month,
        sum(platform_fee) AS amount, count(*) AS count
      FROM payment_attempt
      WHERE status = 'SUCCEEDED' AND platform_charge_id IS NULL
        AND confirmed_at >= ${since}
      GROUP BY 1`;
      const own = await tx.$queryRaw<
        (Row & {
          amount: bigint;
          count: bigint;
          provider: PaymentProviderName;
        })[]
      >`
      SELECT to_char(confirmed_at, 'YYYY-MM') AS month, provider,
        sum(platform_fee) AS amount, count(*) AS count
      FROM payment_attempt
      WHERE status = 'SUCCEEDED' AND own_account AND confirmed_at >= ${since}
      GROUP BY 1, 2 ORDER BY 2`;
      const parts = await tx.$queryRaw<(Row & { parts: bigint })[]>`
      SELECT to_char(created_at, 'YYYY-MM') AS month,
        sum(CASE WHEN type = 'CONSUME' THEN credits ELSE -credits END) AS parts
      FROM sms_credit_entry
      WHERE type IN ('CONSUME', 'REFUND') AND created_at >= ${since}
      GROUP BY 1`;
      const payouts = await tx.$queryRaw<
        (Row & { amount: bigint; count: bigint; expected: bigint })[]
      >`
      SELECT to_char(paid_at, 'YYYY-MM') AS month,
        sum(amount) AS amount, sum(expected) AS expected, count(*) AS count
      FROM platform_payout
      WHERE paid_at >= ${since}
      GROUP BY 1`;

      const months: RevenueMonth[] = [];
      for (let back = 0; back < MONTHS; back++) {
        const at = new Date(since);
        at.setUTCMonth(at.getUTCMonth() + MONTHS - 1 - back);
        const month = at.toISOString().slice(0, 7);
        const charge = (kind: string) =>
          charges.find((row) => row.month === month && row.kind === kind);
        const sold = charge("SMS_CREDITS");
        const subs = charge("SUBSCRIPTION");
        const fee = fees.find((row) => row.month === month);
        const sent = parts.find((row) => row.month === month);
        const paid = payouts.find((row) => row.month === month);
        months.push({
          fees: {
            amount: (fee?.amount ?? 0n).toString(),
            payments: Number(fee?.count ?? 0n),
          },
          month,
          ownFees: own
            .filter((row) => row.month === month)
            .map((row) => ({
              amount: row.amount.toString(),
              payments: Number(row.count),
              provider: row.provider,
            })),
          paidToOmari: {
            amount: (paid?.amount ?? 0n).toString(),
            expected: (paid?.expected ?? 0n).toString(),
            payouts: Number(paid?.count ?? 0n),
          },
          smsParts: Number(sent?.parts ?? 0n),
          smsSold: {
            amount: (sold?.amount ?? 0n).toString(),
            credits: Number(sold?.credits ?? 0n),
          },
          subscriptions: {
            amount: (subs?.amount ?? 0n).toString(),
            count: Number(subs?.count ?? 0n),
          },
        });
      }
      const cost = await setting("sms.cost_per_part_pesewas");
      return { months, smsCostPerPart: cost === 0 ? null : cost };
    },
  );

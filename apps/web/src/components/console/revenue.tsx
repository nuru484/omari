"use client";

import { PageBody } from "@/components/page-skeletons";
import { PAYMENT_PROVIDER_WORDS, type RevenueMonth } from "@omari/core";

import { ListState } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { useRevenueQuery } from "@/redux/console-api";

const count = (n: number) => n.toLocaleString("en-GH");

const MONTH_WORDS = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  timeZone: "UTC",
  year: "numeric",
});

/** "November 2026" for "2026-11". */
const monthWords = (month: string) =>
  MONTH_WORDS.format(new Date(`${month}-01T00:00:00Z`));

const plural = (n: number, one: string, many: string) =>
  `${count(n)} ${n === 1 ? one : many}`;

/** One month's figures, each with what stands behind it. */
function Month({
  costPerPart,
  month,
}: {
  costPerPart: null | number;
  month: RevenueMonth;
}) {
  const short =
    BigInt(month.paidToOmari.expected) - BigInt(month.paidToOmari.amount);
  const facts: [string, string, string][] = [
    [
      "Subscriptions",
      money(month.subscriptions.amount),
      plural(month.subscriptions.count, "month paid", "months paid"),
    ],
    [
      "SMS credits sold",
      money(month.smsSold.amount),
      plural(month.smsSold.credits, "credit", "credits"),
    ],
    [
      "SMS sent",
      plural(month.smsParts, "part", "parts"),
      costPerPart === null
        ? "Cost per part not set, under Settings"
        : `About ${money(String(month.smsParts * costPerPart))} at the provider`,
    ],
    [
      "Fees on mobile money",
      money(month.fees.amount),
      plural(month.fees.payments, "payment", "payments"),
    ],
    ...month.ownFees.map((one): [string, string, string] => [
      `Of those, for ${PAYMENT_PROVIDER_WORDS[one.provider]} to pass on`,
      money(one.amount),
      `${plural(one.payments, "payment", "payments")} on shops' own accounts`,
    ]),
    [
      "Paid to Omari by the provider",
      money(month.paidToOmari.amount),
      month.paidToOmari.payouts === 0
        ? "No payout"
        : short === 0n
          ? `${plural(month.paidToOmari.payouts, "payout", "payouts")}, as expected`
          : short > 0n
            ? `${money(String(short))} less than its payments come to`
            : `${money(String(-short))} more than its payments come to`,
    ],
  ];
  return (
    <section className="grid gap-3 panel">
      <h2 className="type-section-title">{monthWords(month.month)}</h2>
      <dl className="grid gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
        {facts.map(([label, value, behind]) => (
          <div key={label} className="grid min-w-0 gap-0.5">
            <dt className="type-help">{label}</dt>
            <dd className="type-body font-semibold">{value}</dd>
            <dd className="type-help [overflow-wrap:anywhere]">{behind}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * What Omari earned, month by month (build plan 8.3), from its own records:
 * what businesses paid it, its fee on their mobile money, the messages it
 * sent for them, and what the provider paid into its own account.
 */
export function Revenue() {
  const found = useRevenueQuery();
  const view = found.data;
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Revenue</h1>
        <p className="type-help max-w-prose">
          Each month from Omari&apos;s own records, newest first. A payout to
          Omari that differs from its payments is also kept under
          Reconciliation.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<PageBody of="revenue" side="console" />}
      />
      {view ? (
        <div className="grid gap-3">
          {view.months.map((month) => (
            <Month
              key={month.month}
              costPerPart={view.smsCostPerPart}
              month={month}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}

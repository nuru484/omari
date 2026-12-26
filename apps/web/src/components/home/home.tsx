"use client";

import {
  can,
  daySplit,
  flagWord,
  mayOpenReport,
  type MembershipView,
  Money,
  Quantity,
  type ReportName,
  type Reports,
} from "@omari/core";
import Link from "next/link";
import type { ReactNode } from "react";

import { FactsSkeleton, Loading } from "@/components/skeletons";
import { ChartCardSkeleton, HomeFigures } from "@/components/page-skeletons";
import { ShopQrCard } from "@/components/business/shop-qr";
import { ListState } from "@/components/business/shared";
import { Panel, Trend } from "@/components/reports/charts";
import { Figures, State } from "@/components/reports/reports";
import { shownError } from "@/lib/api-error";
import { columns } from "@/lib/chart";
import { useDevicesQuery } from "@/redux/business-api";
import { useIssuesQuery, usePayoutsQuery } from "@/redux/payments-api";
import { useReportQuery } from "@/redux/reports-api";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));
const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-GH")} ${n === 1 ? one : many}`;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const dayWord = (day: string) =>
  `${String(Number(day.slice(8, 10)))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ""}`;
/** A list a report cuts at fifty holds fifty or more. */
const upTo = (n: number) => (n >= 50 ? "50 or more" : String(n));

/** One report for the home page, read only by a role that may open it. */
function useReport<K extends ReportName>(
  me: MembershipView,
  name: K,
  from: string,
  to: string,
) {
  const allowed = mayOpenReport(me, name);
  const found = useReportQuery(
    { businessId: me.businessId, from, name, to },
    { skip: !allowed },
  );
  return {
    allowed,
    data: found.data as Reports[K] | undefined,
    error: found.error,
    loading: found.isLoading,
    retry: () => void found.refetch(),
  };
}

/** A part of the home page: what it is, the figures, and where the rest is. */
function Card({
  children,
  href,
  more,
  read,
  title,
}: {
  children: ReactNode;
  href: string;
  more: string;
  read: {
    error: Parameters<typeof ListState>[0]["error"];
    loading: boolean;
    retry: () => void;
  };
  title: string;
}) {
  return (
    <section className="panel grid content-start gap-3">
      <h2 className="type-section-title">{title}</h2>
      {read.error || read.loading ? (
        <ListState
          error={read.error}
          loading={read.loading}
          onRetry={read.retry}
          skeleton={
            <Loading>
              <FactsSkeleton rows={5} />
            </Loading>
          }
        />
      ) : (
        children
      )}
      <p>
        <Link
          href={href}
          className="type-body font-semibold text-link underline-offset-4 hover:underline"
        >
          {more}
        </Link>
      </p>
    </section>
  );
}

const SERIES = [
  { label: "Confirmed by the provider", tone: "s1" },
  { label: "Recorded by you", tone: "s2" },
  { label: "On credit", tone: "s3" },
] as const;

/** The day across the top of the page, each figure large in a cell of its own. */
function FigureRow({
  label,
  rows,
}: {
  label: string;
  rows: [string, string][];
}) {
  return (
    <dl
      aria-label={label}
      className="figure-row grid-cols-2 @3xl:grid-cols-3 @6xl:grid-cols-6"
    >
      {rows.map(([name, figure]) => (
        <div key={name} className="flex flex-col gap-1">
          <dt className="type-help">{name}</dt>
          <dd className="mt-auto text-xl font-medium tabular-nums [overflow-wrap:anywhere] sm:text-2xl">
            {figure}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Names with a figure each: the name wraps, the figure is never cut. */
function Named({ rows }: { rows: [string, string][] }) {
  return (
    <ul className="grid gap-2">
      {rows.map(([name, figure], at) => (
        <li key={at} className="flex items-baseline justify-between gap-4">
          <span className="type-body min-w-0 [overflow-wrap:anywhere]">
            {name}
          </span>
          <span className="type-body flex-none tabular-nums">{figure}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * UI-SPEC item 230: where the business stands now. Today and the month
 * so far, what needs a look, money not paid out yet, stock that is low or
 * near its date, and phones waiting on someone. Every figure is the one
 * its report gives, and each part leads to the page that has the rest. A
 * role sees the parts it may open.
 */
export function Home({ me }: { me: MembershipView }) {
  const base = `/app/b/${me.businessId}`;
  const today = new Date().toISOString().slice(0, 10);
  const first = `${today.slice(0, 8)}01`;
  const financial = can(me, "report.view_financial");
  const phones = can(me, "device.manage");

  const day = useReport(me, "daily", today, today);
  const month = useReport(me, "sales", first, today);
  const stock = useReport(me, "stock", today, today);
  const flagged = useReport(me, "exceptions", first, today);
  const issues = useIssuesQuery(
    { businessId: me.businessId, status: "OPEN" },
    { skip: !financial },
  );
  const payouts = usePayoutsQuery(
    { businessId: me.businessId },
    { skip: !financial },
  );
  const devices = useDevicesQuery(me.businessId, { skip: !phones });
  // Payouts belong to the whole business: a member of some branches has none to see.
  const noPayouts = shownError(payouts.error).code === "FORBIDDEN";

  const own = !can(me, "sale.view_all");
  const money = day.data ? daySplit(day.data) : null;
  const open = issues.data?.issues.length ?? 0;
  const flags = flagged.data?.flagged.reduce((n, row) => n + row.sales, 0) ?? 0;
  const held = flagged.data?.held ?? 0;
  const waiting =
    devices.data?.filter((device) => device.status === "PENDING").length ?? 0;
  const late = day.data?.state.unsynced.length ?? 0;

  return (
    <section className="@container grid gap-4">
      <div className="grid gap-2">
        <h1 className="sr-only">Home</h1>
        {day.data ? <State live={false} state={day.data.state} /> : null}
      </div>
      {day.allowed ? (
        day.data && money ? (
          <div className="grid gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="type-section-title">
                {own ? "Your day" : "Today"}
              </h2>
              <Link
                href={`${base}/reports/daily`}
                className="type-body font-semibold text-link underline-offset-4 hover:underline"
              >
                Open the daily summary
              </Link>
            </div>
            <FigureRow
              label={own ? "Your day" : "Today"}
              rows={[
                [
                  `Sold, ${count(day.data.sales, "sale")}`,
                  cedis(day.data.total),
                ],
                [
                  `Returned, ${count(day.data.returns, "return")}`,
                  cedis(day.data.returned),
                ],
                ...(own
                  ? []
                  : ([
                      ["Confirmed by the provider", cedis(money.verified)],
                      ["Recorded by you", cedis(money.reported)],
                      ["On credit", cedis(money.credit)],
                    ] as [string, string][])),
                [
                  `Mobile money waiting, ${count(day.data.pending.count, "payment")}`,
                  cedis(day.data.pending.amount),
                ],
              ]}
            />
          </div>
        ) : (
          <ListState
            error={day.error}
            loading={day.loading}
            onRetry={day.retry}
            skeleton={
              <Loading className="@container">
                <HomeFigures />
              </Loading>
            }
          />
        )
      ) : null}
      {can(me, "sale.collect_digital") ? <ShopQrCard me={me} /> : null}
      {month.loading ? <ChartCardSkeleton /> : null}
      {month.allowed && month.data && month.data.days.length > 0 ? (
        <Panel title="Sales this month">
          <Trend
            label="What was sold each day this month, by what stands behind the money"
            empty="Nothing was sold this month."
            format={(pesewas) => cedis(String(Math.round(pesewas)))}
            series={SERIES}
            columns={columns(
              month.data.days.map((one) => ({
                day: one.day,
                values: [
                  Number(one.verified),
                  Number(one.reported),
                  Number(one.credit),
                ],
              })),
              first,
              today,
            )}
          />
        </Panel>
      ) : null}
      <div className="grid gap-4 @3xl:grid-cols-2">
        {month.allowed ? (
          <Card
            title="This month so far"
            href={`${base}/reports/sales`}
            more="Open the sales report"
            read={month}
          >
            {month.data ? (
              <Figures
                rows={[
                  [
                    `Sold, ${count(month.data.totals.sales, "sale")}`,
                    cedis(month.data.totals.total),
                  ],
                  ["Returned", cedis(month.data.totals.returned)],
                  [
                    "Confirmed by the provider",
                    cedis(month.data.totals.verified),
                  ],
                  ["Recorded by you", cedis(month.data.totals.reported)],
                  ["On credit", cedis(month.data.totals.credit)],
                  ["Discount given", cedis(month.data.totals.discount)],
                ]}
              />
            ) : null}
          </Card>
        ) : null}

        {flagged.allowed ? (
          <Card
            title="Needs a look"
            href={`${base}/reports/exceptions`}
            more="Open the exceptions report"
            read={{
              error: flagged.error ?? issues.error,
              loading: flagged.loading || issues.isLoading,
              retry: () => {
                flagged.retry();
                void issues.refetch();
              },
            }}
          >
            {open + flags + held === 0 ? (
              <p className="type-body">Nothing needs a look.</p>
            ) : (
              <ul className="grid gap-2">
                {open > 0 ? (
                  <li>
                    <Link
                      href={`${base}/issues`}
                      className="type-body underline underline-offset-4"
                    >
                      {issues.data?.next
                        ? `More than ${count(open, "payment issue")} open`
                        : `${count(open, "payment issue")} open`}
                    </Link>
                  </li>
                ) : null}
                {flagged.data?.flagged.slice(0, 3).map((row) => (
                  <li key={row.flag} className="type-body">
                    {flagWord(row.flag)}: {count(row.sales, "sale")} this month
                  </li>
                ))}
                {held > 0 ? (
                  <li className="type-body">
                    {held === 1
                      ? "1 thing a phone sent is held for a manager"
                      : `${String(held)} things phones sent are held for a manager`}
                  </li>
                ) : null}
              </ul>
            )}
          </Card>
        ) : null}

        {financial && !noPayouts ? (
          <Card
            title="Not paid out yet"
            href={`${base}/payouts`}
            more="Open payouts"
            read={{
              error: payouts.error,
              loading: payouts.isLoading,
              retry: () => void payouts.refetch(),
            }}
          >
            {payouts.data ? (
              <>
                <Figures
                  rows={[
                    [
                      `On its way, ${count(payouts.data.pending.payments, "payment")}`,
                      cedis(payouts.data.pending.amount),
                    ],
                    [
                      `Being checked, ${count(payouts.data.checking.payments, "payment")}`,
                      cedis(payouts.data.checking.amount),
                    ],
                  ]}
                />
                <p className="type-help max-w-prose">
                  Customers paid this by mobile money. It reaches your wallet in
                  a payout.
                </p>
              </>
            ) : null}
          </Card>
        ) : null}

        {stock.allowed ? (
          <Card
            title="Stock"
            href={`${base}/reports/stock`}
            more="Open the stock report"
            read={stock}
          >
            {stock.data ? (
              <>
                <Figures
                  rows={[
                    ["At or below reorder level", upTo(stock.data.low.length)],
                    [
                      "Past their date, or within 30 days",
                      upTo(stock.data.expiring.length),
                    ],
                    ["Below nothing on the book", String(stock.data.negative)],
                  ]}
                />
                {stock.data.low.length > 0 ? (
                  <div className="grid gap-2">
                    <h3 className="type-help">Lowest first</h3>
                    <Named
                      rows={stock.data.low
                        .slice(0, 5)
                        .map((row) => [
                          row.name,
                          `${Quantity.format(Quantity.fromWire(row.onHand))} ${row.baseUnit}`,
                        ])}
                    />
                  </div>
                ) : null}
                {stock.data.expiring.length > 0 ? (
                  <div className="grid gap-2">
                    <h3 className="type-help">Soonest date first</h3>
                    <Named
                      rows={stock.data.expiring
                        .slice(0, 5)
                        .map((row) => [
                          row.name,
                          row.expiresOn < today
                            ? `Passed ${dayWord(row.expiresOn)}`
                            : dayWord(row.expiresOn),
                        ])}
                    />
                  </div>
                ) : null}
              </>
            ) : null}
          </Card>
        ) : null}

        {phones ? (
          <Card
            title="Phones"
            href={`${base}/devices`}
            more="Open phones"
            read={{
              error: devices.error,
              loading: devices.isLoading,
              retry: () => void devices.refetch(),
            }}
          >
            {waiting + late === 0 ? (
              <p className="type-body">No phone is waiting on you.</p>
            ) : (
              <ul className="grid gap-2">
                {waiting > 0 ? (
                  <li className="type-body">
                    {waiting === 1
                      ? "1 phone is waiting for you to approve it"
                      : `${String(waiting)} phones are waiting for you to approve them`}
                  </li>
                ) : null}
                {late > 0 ? (
                  <li className="type-body">
                    {late === 1
                      ? "1 phone has not sent all its sales"
                      : `${String(late)} phones have not sent all their sales`}
                  </li>
                ) : null}
              </ul>
            )}
          </Card>
        ) : null}
      </div>
    </section>
  );
}

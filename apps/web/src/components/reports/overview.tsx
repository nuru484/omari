"use client";

import {
  mayOpenReport,
  type MembershipView,
  reportInfo,
  type ReportName,
  REPORTS,
  type Reports,
} from "@omari/core";
import {
  Boxes,
  CalendarDays,
  ChevronRight,
  HandCoins,
  type LucideIcon,
  Package,
  Percent,
  PiggyBank,
  Receipt,
  Scale,
  Smartphone,
  TriangleAlert,
  UserCog,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ListState } from "@/components/business/shared";
import {
  BarList,
  Change,
  Panel,
  Share,
  Tile,
  Trend,
} from "@/components/reports/charts";
import {
  amountOf,
  cedis,
  count,
  daysBefore,
  presets,
  State,
} from "@/components/reports/reports";
import {
  BranchSelect,
  todayInGhana,
  useBranch,
} from "@/components/stock/shared";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { columns } from "@/lib/chart";
import { cn } from "@/lib/utils";
import { type ReportQuery, useReportQuery } from "@/redux/reports-api";

const ICONS: Record<ReportName, LucideIcon> = {
  credit: HandCoins,
  customers: Users,
  daily: CalendarDays,
  exceptions: TriangleAlert,
  payments: Smartphone,
  products: Package,
  profit: PiggyBank,
  sales: Receipt,
  staff: UserCog,
  stock: Boxes,
  tax: Percent,
};

/** One report, read as the report it is: the name decides the shape. */
function useReport<K extends ReportName>(
  name: K,
  query: Omit<ReportQuery, "name">,
  skip = false,
) {
  const found = useReportQuery({ ...query, name }, { skip });
  return { ...found, data: found.data as Reports[K] | undefined };
}

const SERIES = [
  { label: "Confirmed by the provider", tone: "s1" },
  { label: "Recorded by you", tone: "s2" },
  { label: "On credit", tone: "s3" },
] as const;

const money = (pesewas: number) => cedis(String(Math.round(pesewas)));
const link = "type-help underline underline-offset-4 hover:text-foreground";

/** How the business did over the days chosen, at a glance: each part leads to its report. */
function Overview({ me }: { me: MembershipView }) {
  const today = todayInGhana();
  const options = presets(today);
  const [chosen, setChosen] = useState(2);
  const [picked, setPicked] = useState("");
  const { open } = useBranch(me, "");
  const { from, to } = options[chosen] ?? { from: today, to: today };
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const query = {
    businessId: me.businessId,
    ...(picked ? { branchId: picked } : {}),
  };
  const period = { ...query, from, to };
  const sales = useReport("sales", period);
  const before = useReport("sales", {
    ...query,
    from: daysBefore(from, days),
    to: daysBefore(from, 1),
  });
  const profit = useReport("profit", period);
  const products = useReport("products", period);
  const payments = useReport("payments", period);
  const base = `/app/b/${me.businessId}/reports`;
  const than =
    days === 1 ? "the day before" : `the ${String(days)} days before`;
  const t = sales.data?.totals;

  return (
    <div className="grid gap-5">
      <div className="flex flex-col gap-3 @2xl/main:flex-row @2xl/main:items-end @2xl/main:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {options.map((option, at) => (
            <Button
              key={option.label}
              size="sm"
              variant={at === chosen ? "default" : "outline"}
              aria-pressed={at === chosen}
              onClick={() => {
                setChosen(at);
              }}
            >
              {option.label}
            </Button>
          ))}
        </div>
        {open.length > 1 ? (
          <div className="@2xl/main:w-64">
            <BranchSelect all open={open} value={picked} onChange={setPicked} />
          </div>
        ) : null}
      </div>

      {sales.data ? <State live={false} state={sales.data.state} /> : null}
      <ListState
        error={sales.error}
        loading={false}
        onRetry={() => void sales.refetch()}
      />

      {!t ? (
        sales.error ? null : (
          <div role="status" aria-label="Loading" className="grid gap-5">
            <div className="grid gap-3 @md/main:grid-cols-2 @5xl/main:grid-cols-4">
              {[0, 1, 2, 3].map((at) => (
                <Skeleton key={at} className="h-28 rounded-surface" />
              ))}
            </div>
            <Skeleton className="h-80 rounded-surface" />
          </div>
        )
      ) : (
        <div
          className={cn(
            "grid gap-5 transition-opacity",
            sales.isFetching && "opacity-60",
          )}
        >
          <div className="grid gap-3 @md/main:grid-cols-2 @5xl/main:grid-cols-4">
            <Tile
              icon={Receipt}
              label="Sold, less returns"
              value={cedis(t.net)}
            >
              {before.data ? (
                <Change
                  now={Number(t.net)}
                  before={Number(before.data.totals.net)}
                  than={than}
                />
              ) : null}
            </Tile>
            <Tile icon={CalendarDays} label="Sales" value={count(t.sales)}>
              {before.data ? (
                <Change
                  now={t.sales}
                  before={before.data.totals.sales}
                  than={than}
                />
              ) : null}
            </Tile>
            <Tile
              icon={Scale}
              label="An average sale"
              value={
                t.sales > 0
                  ? cedis((BigInt(t.total) / BigInt(t.sales)).toString())
                  : cedis("0")
              }
            >
              <span className="type-help">
                What was sold, over how many sales
              </span>
            </Tile>
            <Tile
              icon={PiggyBank}
              label="Profit"
              value={profit.data ? cedis(profit.data.profit) : "…"}
            >
              <Link href={`${base}/profit`} className={link}>
                After the costs and expenses on record
              </Link>
            </Tile>
          </div>

          <Panel
            title="Sales over these days"
            action={
              <Link href={`${base}/sales`} className={link}>
                Open the sales report
              </Link>
            }
          >
            <Trend
              label="What was sold over these days, by what stands behind the money"
              empty="Nothing was sold in these days."
              format={money}
              series={SERIES}
              columns={columns(
                (sales.data?.days ?? []).map((day) => ({
                  day: day.day,
                  values: [
                    Number(day.verified),
                    Number(day.reported),
                    Number(day.credit),
                  ],
                })),
                from,
                to,
              )}
            />
          </Panel>

          <div className="grid gap-5 @4xl/main:grid-cols-2">
            <Panel
              title="What brought in most"
              action={
                <Link href={`${base}/products`} className={link}>
                  Open the products report
                </Link>
              }
            >
              {!products.data ? (
                <Skeleton className="h-40" />
              ) : products.data.best.length === 0 ? (
                <p className="type-help">
                  Nothing with its products named was sold in these days.
                </p>
              ) : (
                <BarList
                  rows={products.data.best.slice(0, 5).map((row) => ({
                    label: row.name,
                    note: `${amountOf(row.quantity, row.baseUnit)} sold`,
                    text: cedis(row.revenue),
                    value: Number(row.revenue),
                  }))}
                />
              )}
            </Panel>
            <Panel
              title="Mobile money"
              action={
                <Link href={`${base}/payments`} className={link}>
                  Open the payments report
                </Link>
              }
            >
              {!payments.data ? (
                <Skeleton className="h-40" />
              ) : payments.data.attempts === 0 ? (
                <p className="type-help">
                  No mobile money payment was started in these days.
                </p>
              ) : (
                <>
                  <Share
                    parts={[
                      {
                        label: "Went through",
                        text: count(payments.data.succeeded),
                        tone: "good",
                        value: payments.data.succeeded,
                      },
                      {
                        label: "Did not go through",
                        text: count(payments.data.failed),
                        tone: "bad",
                        value: payments.data.failed,
                      },
                      {
                        label: "Still waiting",
                        text: count(payments.data.waiting),
                        tone: "quiet",
                        value: payments.data.waiting,
                      },
                    ]}
                  />
                  <p className="type-help">
                    {cedis(payments.data.amount)} paid by customers;{" "}
                    {cedis(payments.data.toPayOut)} of it not paid out to your
                    wallet yet.
                  </p>
                </>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

/** UI-SPEC item 231: how the business is doing, and the reports a member may open. */
export function ReportsHub({ me }: { me: MembershipView }) {
  const open = REPORTS.filter((name) => mayOpenReport(me.role, name));
  // The overview reads the reports of money: only who may open them sees it.
  const financial = mayOpenReport(me.role, "sales");
  return (
    <section className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="type-page-title">Reports</h1>
        <p className="type-help max-w-prose">
          How the business is doing, for the days you choose. Every figure comes
          from your own sales, payments, stock and expenses.
        </p>
      </div>
      {financial ? <Overview me={me} /> : null}
      <div className="grid gap-3">
        {financial ? (
          <h2 className="type-section-title">Every report</h2>
        ) : null}
        <ul className="grid gap-3 @2xl/main:grid-cols-2 @5xl/main:grid-cols-3">
          {open.map((name) => {
            const Icon = ICONS[name];
            return (
              <li key={name} className="grid">
                <Link
                  href={`/app/b/${me.businessId}/reports/${name}`}
                  className="panel flex items-start gap-3 outline-none transition-motion focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]"
                >
                  <span
                    aria-hidden
                    className="grid size-9 flex-none place-items-center rounded-control bg-primary-tint text-primary-strong"
                  >
                    <Icon className="size-4.5" />
                  </span>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="type-body font-semibold">
                      {reportInfo(name).title}
                    </span>
                    <span className="type-help">{reportInfo(name).about}</span>
                  </span>
                  <ChevronRight
                    aria-hidden
                    className="mt-0.5 size-4 flex-none text-muted-foreground"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

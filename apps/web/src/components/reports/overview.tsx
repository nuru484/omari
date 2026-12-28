"use client";

import {
  mayMakeStatement,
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
  FileCheck2,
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
import { PageBody } from "@/components/page-skeletons";
import { type Period, PeriodChip } from "@/components/ui/period-chip";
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
  const [{ from, to }, setPeriod] = useState<Period>({
    from: `${today.slice(0, 8)}01`,
    to: today,
  });
  const [picked, setPicked] = useState("");
  const { open } = useBranch(me, "");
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
      <div className="list-filters flex flex-wrap items-end gap-3">
        <PeriodChip
          max={today}
          presets={presets(today)}
          value={{ from, to }}
          onChange={setPeriod}
        />
        {open.length > 1 ? (
          <BranchSelect all open={open} value={picked} onChange={setPicked} />
        ) : null}
      </div>

      {sales.data ? (
        <State live={false} me={me} state={sales.data.state} />
      ) : null}
      <ListState
        error={sales.error}
        loading={false}
        onRetry={() => void sales.refetch()}
        skeleton={null}
      />

      {!t ? (
        sales.error ? null : (
          <PageBody of="reports" />
        )
      ) : (
        <div
          className={cn(
            "grid gap-5 transition-opacity",
            sales.isFetching && "opacity-60",
          )}
        >
          <div className="figure-row @md/main:grid-cols-2 @5xl/main:grid-cols-4">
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

/** The ones a shop opens most, in the order it needs them. */
const MAIN: readonly ReportName[] = [
  "daily",
  "sales",
  "profit",
  "stock",
  "tax",
];

/** Reports as cards, each leading to its page. */
function Cards({ base, names }: { base: string; names: ReportName[] }) {
  return (
    <ul className="grid gap-3 @2xl/main:grid-cols-2 @5xl/main:grid-cols-3">
      {names.map((name) => {
        const Icon = ICONS[name];
        return (
          <li key={name} className="grid">
            <Link
              href={`${base}/${name}`}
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
  );
}

/**
 * UI-SPEC item 231: the statement for a lender first, then the reports a
 * shop opens most, how it is doing, and the rest.
 */
export function ReportsHub({ me }: { me: MembershipView }) {
  const base = `/app/b/${me.businessId}/reports`;
  const open = REPORTS.filter((name) => mayOpenReport(me, name));
  const main = MAIN.filter((name) => open.includes(name));
  const more = open.filter((name) => !main.includes(name));
  // The overview reads the reports of money: only who may open them sees it.
  const financial = mayOpenReport(me, "sales");
  return (
    <section className="grid gap-6">
      <h1 className="sr-only">Reports</h1>
      {mayMakeStatement(me) ? (
        <Link
          href={`${base}/statement`}
          className="panel flex flex-wrap items-center gap-x-5 gap-y-4 outline-none transition-motion focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99] sm:!p-6"
        >
          <span
            aria-hidden
            className="grid size-14 flex-none place-items-center rounded-control bg-primary-tint text-primary-strong"
          >
            <FileCheck2 className="size-7" />
          </span>
          <span className="grid min-w-0 flex-1 basis-56 gap-1">
            <span className="type-page-title">Business statement</span>
            <span className="type-body max-w-prose text-muted-foreground">
              What you bought, what you sold, the payments you received and the
              ones that failed, in one paper for a bank or a lender. They can
              check it with Omari.
            </span>
          </span>
          <ChevronRight
            aria-hidden
            className="size-5 flex-none text-muted-foreground max-sm:hidden"
          />
        </Link>
      ) : null}
      <Cards base={base} names={main} />
      {financial ? <Overview me={me} /> : null}
      {more.length > 0 ? (
        <div className="grid gap-3">
          <h2 className="type-section-title">More reports</h2>
          <Cards base={base} names={more} />
        </div>
      ) : null}
    </section>
  );
}

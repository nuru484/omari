"use client";

import {
  type BranchView,
  can,
  coverageNotes,
  daySplit,
  type ExceptionKind,
  flagWord,
  issueWords,
  localPhone,
  mayOpenReport,
  type MembershipView,
  methodWord,
  Money,
  type MovementType,
  Quantity,
  rateWord,
  reportInfo,
  type ReportName,
  type ReportPeriod,
  REPORTS,
  type Reports,
  type ReportState,
  type StaffRow,
} from "@omari/core";
import Link from "next/link";
import { PageBody } from "@/components/page-skeletons";
import { PeriodChip } from "@/components/ui/period-chip";
import { dayWord } from "@/lib/day";
import { useParams } from "next/navigation";
import { type ReactNode, useState } from "react";

import { Confirm, ListState, when } from "@/components/business/shared";
import { BarList, Share, Trend } from "@/components/reports/charts";
import {
  BranchSelect,
  todayInGhana,
  useBranch,
} from "@/components/stock/shared";
import { movementWord } from "@/components/stock/movements";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { columns } from "@/lib/chart";
import { cn } from "@/lib/utils";
import {
  useRecordReportExportMutation,
  useLosePhoneMutation,
  useReportQuery,
  useSalesHistoryMutation,
} from "@/redux/reports-api";

export const cedis = (wire: string) => Money.format(Money.fromWire(wire));
/** Cedis without the currency or commas, for a sheet: "1250.50". */
const plain = (wire: string) =>
  cedis(wire).replace("GHS ", "").replaceAll(",", "");
export const count = (n: number) => n.toLocaleString("en-GH");
export const amountOf = (wire: string, unit: string) =>
  `${Quantity.format(Quantity.fromWire(wire))} ${unit}`;
const staffName = (row: StaffRow) =>
  row.name ?? "Customers, at the shop's code";

/** A day so many days before another, as YYYY-MM-DD. */
export const daysBefore = (day: string, days: number) =>
  new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);

/** The periods a report is most often read for. */
export function presets(today: string) {
  const first = `${today.slice(0, 8)}01`;
  const lastOfPrevious = daysBefore(first, 1);
  return [
    { from: today, label: "Today", to: today },
    { from: daysBefore(today, 6), label: "Last 7 days", to: today },
    { from: first, label: "This month", to: today },
    {
      from: `${lastOfPrevious.slice(0, 8)}01`,
      label: "Last month",
      to: lastOfPrevious,
    },
  ];
}

/** A few figures side by side: the label above, the figure below. */
export function Figures({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-5 gap-y-4">
      {rows.map(([label, value]) => (
        <div key={label} className="grid content-start gap-0.5">
          <dt className="type-help">{label}</dt>
          <dd className="type-figure tabular-nums [overflow-wrap:anywhere]">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A list of things each with figures beside them: a table from a tablet up, rows on a phone. */
function Lines({
  empty,
  heads,
  rows,
}: {
  empty: string;
  /** The first names the thing; the rest are its figures. */
  heads: string[];
  rows: string[][];
}) {
  if (rows.length === 0) return <p className="type-help">{empty}</p>;
  const [name, ...figures] = heads;
  return (
    <>
      <ul className="grid gap-3 @2xl:hidden print:hidden">
        {rows.map((row, at) => (
          <li key={at} className="list-line grid gap-1">
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {row[0]}
            </p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
              {figures.map((head, index) => (
                <div key={head} className="grid gap-0.5">
                  <dt className="type-help">{head}</dt>
                  <dd className="type-body tabular-nums">{row[index + 1]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <table className="hidden w-full border-collapse @2xl:table print:table">
        <thead>
          <tr className="border-b text-left">
            <th className="type-help w-2/5 py-2 pr-3 font-normal">{name}</th>
            {figures.map((head) => (
              <th
                key={head}
                className="type-help py-2 pl-3 text-right font-normal"
              >
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, at) => (
            <tr key={at} className="border-b align-top">
              <td className="w-2/5 max-w-0 py-2 pr-3">
                <span
                  className="type-body line-clamp-1 max-w-[90%] min-w-0 [overflow-wrap:anywhere]"
                  title={row[0]}
                >
                  {row[0]}
                </span>
              </td>
              {row.slice(1).map((cell, index) => (
                <td
                  key={index}
                  className="type-body py-2 pl-3 text-right whitespace-nowrap tabular-nums"
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Part({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className="panel grid content-start gap-3 print:border-0 print:p-0">
      <h2 className="type-section-title">{title}</h2>
      {children}
    </section>
  );
}

type Unsent = ReportState["unsynced"][number];

/** The phone in words: "Efua Addo's phone, Second till". */
const phoneWord = ({ name, phone }: Unsent) =>
  phone && phone !== name ? `${name}'s phone, ${phone}` : `${name}'s phone`;

/** Phones that said they hold sales, and a way to stop waiting for one that is gone. */
function UnsentSales({ me, phones }: { me: MembershipView; phones: Unsent[] }) {
  const [lost, setLost] = useState<Unsent>();
  const [lose] = useLosePhoneMutation();
  return (
    <Alert variant="warning">
      <AlertTitle>
        {phones.length === 1
          ? "One phone has sales it has not sent yet"
          : `${String(phones.length)} phones have sales they have not sent yet`}
      </AlertTitle>
      <AlertDescription className="grid gap-3 [overflow-wrap:anywhere]">
        <p>
          They were sold with no internet and are not in these figures. Open
          Omari on the phone with internet on and they send themselves.
        </p>
        <ul className="grid gap-2">
          {phones.map((phone) => (
            <li
              key={phone.deviceId}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
            >
              <span className="min-w-0">
                {phoneWord(phone)}. Waiting since {when(phone.since)}
                {phone.lastSeenAt
                  ? `, last seen ${when(phone.lastSeenAt)}`
                  : ""}
                .
              </span>
              {can(me, "device.manage") ? (
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`${phoneWord(phone)} is lost`}
                  onClick={() => {
                    setLost(phone);
                  }}
                >
                  This phone is lost
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </AlertDescription>
      {lost ? (
        <Confirm
          title="Stop waiting for this phone?"
          confirmLabel="Stop waiting"
          onClose={() => {
            setLost(undefined);
          }}
          onConfirm={async () =>
            (
              await lose({
                businessId: me.businessId,
                deviceId: lost.deviceId,
              })
            ).error
          }
        >
          {`For a phone that is lost, broken or had Omari put on it again: ${phoneWord(lost)}. This warning goes away. If the phone is ever opened again, its sales are still taken. To stop someone using it, change the person's password.`}
        </Confirm>
      ) : null}
    </Alert>
  );
}

/** Where the figures stand: no figures yet, being worked out, and sales not sent yet. */
export function State({
  live,
  me,
  state,
}: {
  live: boolean;
  me: MembershipView;
  state: ReportState;
}) {
  return (
    <div className="grid gap-2 print:hidden">
      {state.unsynced.length > 0 ? (
        <UnsentSales me={me} phones={state.unsynced} />
      ) : null}
      {state.updating ? (
        <Alert>
          <AlertDescription>
            New sales have arrived and these figures are being worked out again.
            Open the report again in a minute.
          </AlertDescription>
        </Alert>
      ) : null}
      {live ? null : (
        <p className="type-help">
          {state.updatedAt
            ? `Figures last worked out ${when(state.updatedAt)}.`
            : "Nothing was sold, returned or spent in these days."}
        </p>
      )}
    </div>
  );
}

/** Pesewas as a number a chart can draw: far below where a number loses whole pesewas. */
const amount = (wire: string) => Number(wire);
const money = (pesewas: number) => cedis(String(Math.round(pesewas)));

/** The headline figures of a report, on a surface of their own. */
function Lead({ rows }: { rows: [string, string][] }) {
  return (
    <div className="panel print:border-0 print:p-0">
      <Figures rows={rows} />
    </div>
  );
}

/** The three things that can stand behind money taken, as parts of a whole. */
const behind = (split: {
  credit: string;
  reported: string;
  verified: string;
}) =>
  [
    ["Confirmed by the provider", split.verified, "s1"],
    ["Recorded by you", split.reported, "s2"],
    ["On credit", split.credit, "s3"],
  ].map(([label, wire, tone]) => ({
    label: label ?? "",
    text: cedis(wire ?? "0"),
    tone: tone as "s1" | "s2" | "s3",
    value: amount(wire ?? "0"),
  }));
const BEHIND = [
  { label: "Confirmed by the provider", tone: "s1" },
  { label: "Recorded by you", tone: "s2" },
  { label: "On credit", tone: "s3" },
] as const;

type Body<K extends ReportName> = (
  report: Reports[K],
  period: Pick<ReportPeriod, "from" | "to">,
) => {
  /** What the sheet holds: a row of headings, then the rows. */
  csv: string[][];
  view: ReactNode;
};

const daily: Body<"daily"> = (r) => {
  const split = daySplit(r);
  return {
    csv: [
      [
        "Day",
        "Sales",
        "Total",
        "Discount",
        "Tax",
        "Returns",
        "Returned",
        "Net",
      ],
      [
        r.day,
        String(r.sales),
        plain(r.total),
        plain(r.discount),
        plain(r.tax),
        String(r.returns),
        plain(r.returned),
        plain(r.net),
      ],
      [],
      ["Paid by", "Sales", "Amount", "Confirmed by the provider"],
      ...r.byMethod.map((row) => [
        methodWord(row.method),
        String(row.count),
        plain(row.amount),
        row.verified ? "Yes" : "No",
      ]),
      [],
      ["Sold by", "Sales", "Total", "Discount", "Returns", "Returned"],
      ...r.byStaff.map((row) => [
        staffName(row),
        String(row.sales),
        plain(row.total),
        plain(row.discount),
        String(row.returns),
        plain(row.returned),
      ]),
    ],
    view: (
      <>
        <Lead
          rows={[
            ["Sales", count(r.sales)],
            ["Sold", cedis(r.total)],
            ["Returned", `${cedis(r.returned)} in ${count(r.returns)}`],
            ["Sold, less returns", cedis(r.net)],
            ["Discount given", cedis(r.discount)],
            ["Tax in the sales", cedis(r.tax)],
            [
              "Mobile money waiting now",
              `${cedis(r.pending.amount)} in ${count(r.pending.count)}`,
            ],
          ]}
        />
        {r.sales > 0 ? (
          <Part title="What stands behind the money">
            <Share parts={behind(split)} />
          </Part>
        ) : null}
        <Part title="How it was paid">
          <Lines
            empty="Nothing was paid on this day."
            heads={["Way of paying", "Sales", "Amount"]}
            rows={r.byMethod.map((row) => [
              `${methodWord(row.method)}, ${row.verified ? "confirmed by the provider" : "recorded by you"}`,
              count(row.count),
              cedis(row.amount),
            ])}
          />
        </Part>
        <Part title="Who sold">
          <Lines
            empty="Nobody sold on this day."
            heads={["Person", "Sales", "Sold", "Discount", "Returned"]}
            rows={r.byStaff.map((row) => [
              staffName(row),
              count(row.sales),
              cedis(row.total),
              cedis(row.discount),
              cedis(row.returned),
            ])}
          />
        </Part>
      </>
    ),
  };
};

const sales: Body<"sales"> = (r, period) => {
  const t = r.totals;
  const total = BigInt(t.total);
  const share = (part: string) =>
    total > 0n
      ? `${String(Number((BigInt(part) * 1000n) / total) / 10)}%`
      : "0%";
  return {
    csv: [
      [
        "Day",
        "Sales",
        "Total",
        "Discount",
        "Returned",
        "Net",
        "Confirmed by the provider",
        "Recorded by you",
        "On credit",
        "With products named",
      ],
      ...r.days.map((d) => [
        d.day,
        String(d.sales),
        plain(d.total),
        plain(d.discount),
        plain(d.returned),
        plain(d.net),
        plain(d.verified),
        plain(d.reported),
        plain(d.credit),
        plain(d.detailed),
      ]),
    ],
    view: (
      <>
        <Lead
          rows={[
            ["Sales", count(t.sales)],
            ["Sold", cedis(t.total)],
            ["Returned", cedis(t.returned)],
            ["Sold, less returns", cedis(t.net)],
            ["Discount given", cedis(t.discount)],
          ]}
        />
        <Part title="Sales over these days">
          <Trend
            label="What was sold over these days, by what stands behind the money"
            empty="Nothing was sold in these days."
            format={money}
            series={BEHIND}
            columns={columns(
              r.days.map((d) => ({
                day: d.day,
                values: [
                  amount(d.verified),
                  amount(d.reported),
                  amount(d.credit),
                ],
              })),
              period.from,
              period.to,
            )}
          />
        </Part>
        <Part title="What stands behind the money">
          <Share parts={behind(t)} />
          <p className="type-help max-w-prose">
            Confirmed means the mobile money provider told Omari the customer
            paid. Recorded is your shop&apos;s own word: cash, or money sent to
            you outside Omari.
          </p>
        </Part>
        <Part title="Products named">
          <p className="type-body max-w-prose">
            {share(t.detailed)} of what was sold, {cedis(t.detailed)}, had its
            products named. The rest was recorded as amounts alone, so reports
            by product cannot see it.
          </p>
        </Part>
        <Part title="By day">
          <Lines
            empty="Nothing was sold in these days."
            heads={[
              "Day",
              "Sales",
              "Sold",
              "Returned",
              "Confirmed",
              "Recorded",
            ]}
            rows={r.days.map((d) => [
              dayWord(d.day),
              count(d.sales),
              cedis(d.total),
              cedis(d.returned),
              cedis(d.verified),
              cedis(d.reported),
            ])}
          />
        </Part>
      </>
    ),
  };
};

const payments: Body<"payments"> = (r) => {
  const done = r.succeeded + r.failed;
  const rate =
    done > 0
      ? `${String(Math.round((r.succeeded * 1000) / done) / 10)}%`
      : "None finished";
  const rows: [string, string][] = [
    ["Tries", count(r.attempts)],
    ["Went through", count(r.succeeded)],
    ["Did not go through", count(r.failed)],
    ["Still waiting", count(r.waiting)],
    ["Of those finished, went through", rate],
    ["Paid by customers", cedis(r.amount)],
    ["Fees", cedis(r.fees)],
    ["Left after fees", cedis(r.net)],
    ["Paid out to your wallet", cedis(r.paidOut)],
    ["Not paid out yet", cedis(r.toPayOut)],
  ];
  return {
    csv: [
      ["What", "Figure"],
      ...rows.map(([label, value]) => [
        label,
        value.replace("GHS ", "").replaceAll(",", ""),
      ]),
    ],
    view: (
      <>
        <Lead rows={rows} />
        {r.attempts > 0 ? (
          <Part title="What became of the tries">
            <Share
              parts={[
                {
                  label: "Went through",
                  text: count(r.succeeded),
                  tone: "good",
                  value: r.succeeded,
                },
                {
                  label: "Did not go through",
                  text: count(r.failed),
                  tone: "bad",
                  value: r.failed,
                },
                {
                  label: "Still waiting",
                  text: count(r.waiting),
                  tone: "quiet",
                  value: r.waiting,
                },
              ]}
            />
          </Part>
        ) : null}
        <p className="type-help max-w-prose">
          Paid never means paid out: a payment reaches your wallet later, by the
          provider&apos;s own schedule. These figures are read as they stand
          now.
        </p>
      </>
    ),
  };
};

const products: Body<"products"> = (r) => {
  const costs = r.best.some((row) => row.cost !== undefined);
  return {
    csv: [
      [
        "Product",
        "Quantity",
        "Unit",
        "Sold for",
        ...(costs ? ["Cost", "Margin"] : []),
        "Returned quantity",
        "Returned amount",
      ],
      ...r.best.map((row) => [
        row.name,
        Quantity.format(Quantity.fromWire(row.quantity)),
        row.baseUnit,
        plain(row.revenue),
        ...(costs
          ? [
              row.cost ? plain(row.cost) : "",
              row.margin ? plain(row.margin) : "",
            ]
          : []),
        Quantity.format(Quantity.fromWire(row.returnedQuantity)),
        plain(row.returnedAmount),
      ]),
    ],
    view: (
      <>
        {r.best.length > 1 ? (
          <Part title="What brought in most">
            <BarList
              rows={r.best.slice(0, 8).map((row) => ({
                label: row.name,
                note: `${amountOf(row.quantity, row.baseUnit)} sold`,
                text: cedis(row.revenue),
                value: amount(row.revenue),
              }))}
            />
          </Part>
        ) : null}
        <Part
          title={`What sold: ${count(r.sold)} ${r.sold === 1 ? "item" : "items"}`}
        >
          <Lines
            empty="Nothing with its products named was sold in these days."
            heads={[
              "Product",
              "Quantity",
              "Sold for",
              ...(costs ? ["Cost", "Margin"] : []),
              "Returned",
            ]}
            rows={r.best.map((row) => [
              row.name,
              amountOf(row.quantity, row.baseUnit),
              cedis(row.revenue),
              ...(costs
                ? [
                    row.cost ? cedis(row.cost) : "Not known",
                    row.margin ? cedis(row.margin) : "Not known",
                  ]
                : []),
              cedis(row.returnedAmount),
            ])}
          />
          {r.sold > r.best.length ? (
            <p className="type-help">The 100 that brought in most are shown.</p>
          ) : null}
        </Part>
        <Part title="Sold nothing in these days">
          <Lines
            empty="Everything you count in stock sold at least once."
            heads={["Product", "On hand"]}
            rows={r.slow.map((row) => [
              row.name,
              amountOf(row.onHand, row.baseUnit),
            ])}
          />
        </Part>
      </>
    ),
  };
};

const stock: Body<"stock"> = (r) => ({
  csv: [
    ["Low stock", "On hand", "Reorder at", "Unit"],
    ...r.low.map((row) => [
      row.name,
      Quantity.format(Quantity.fromWire(row.onHand)),
      Quantity.format(Quantity.fromWire(row.reorderAt)),
      row.baseUnit,
    ]),
    [],
    ["Expiring within 30 days", "Expires on", "Quantity"],
    ...r.expiring.map((row) => [
      row.name,
      row.expiresOn,
      Quantity.format(Quantity.fromWire(row.quantity)),
    ]),
  ],
  view: (
    <>
      <Lead
        rows={[
          ["Items with stock on record", count(r.items)],
          ...(r.value === undefined
            ? []
            : ([["Worth, at average cost", cedis(r.value)]] as [
                string,
                string,
              ][])),
          ["Below nothing on the book", count(r.negative)],
          ["Stock counts posted", count(r.variances.counts)],
          ["Lines a count changed", count(r.variances.lines)],
          ...(r.variances.worth === undefined
            ? []
            : ([["What counts found, at cost", cedis(r.variances.worth)]] as [
                string,
                string,
              ][])),
        ]}
      />
      <Part title="Low stock">
        <Lines
          empty="Nothing is at or below its reorder level."
          heads={["Product", "On hand", "Reorder at"]}
          rows={r.low.map((row) => [
            row.name,
            amountOf(row.onHand, row.baseUnit),
            amountOf(row.reorderAt, row.baseUnit),
          ])}
        />
      </Part>
      <Part title="Expiring within 30 days">
        <Lines
          empty="No batch passes its date in the next 30 days."
          heads={["Product", "Expires", "Quantity"]}
          rows={r.expiring.map((row) => [
            row.name,
            dayWord(row.expiresOn),
            Quantity.format(Quantity.fromWire(row.quantity)),
          ])}
        />
      </Part>
      <Part title="What moved in these days">
        <Lines
          empty="No stock moved in these days."
          heads={["Kind", "Movements"]}
          rows={r.movements.map((row) => [
            movementWord(row.type as MovementType),
            count(row.count),
          ])}
        />
      </Part>
    </>
  ),
});

const customers: Body<"customers"> = (r) => ({
  csv: [
    ["Customer", "Sales", "Bought for"],
    ...r.top.map((row) => [row.name, String(row.sales), plain(row.total)]),
  ],
  view: (
    <>
      <Lead
        rows={[
          ["Customers on record", count(r.total)],
          ["Added in these days", count(r.added)],
          ["Bought in these days", count(r.buyers)],
          ["Bought more than once", count(r.repeat)],
        ]}
      />
      <Part title="Messages from you">
        <Share
          parts={[
            {
              label: "Agreed to messages",
              text: count(r.consent.agreed),
              tone: "s1",
              value: r.consent.agreed,
            },
            {
              label: "Stopped messages",
              text: count(r.consent.stopped),
              tone: "s3",
              value: r.consent.stopped,
            },
            {
              label: "Never asked",
              text: count(r.consent.none),
              tone: "quiet",
              value: r.consent.none,
            },
          ]}
        />
      </Part>
      <Part title="Who bought most">
        <Lines
          empty="No sale in these days named a customer."
          heads={["Customer", "Sales", "Bought for"]}
          rows={r.top.map((row) => [
            row.name,
            count(row.sales),
            cedis(row.total),
          ])}
        />
      </Part>
    </>
  ),
});

const credit: Body<"credit"> = (r) => ({
  csv: [
    ["Owing for", "Customers", "Amount"],
    ...r.ageing.map((row) => [
      row.label,
      String(row.customers),
      plain(row.amount),
    ]),
  ],
  view: (
    <>
      <Lead
        rows={[
          ["Owed to you now", cedis(r.owed)],
          ["Customers owing", count(r.debtors)],
          ["Put on credit in these days", cedis(r.charged)],
          ["Repaid in these days", cedis(r.repaid)],
          ["Of that, confirmed by the provider", cedis(r.repaidVerified)],
          ["Written off in these days", cedis(r.writtenOff)],
        ]}
      />
      <Part title="How old what is owed is">
        {r.ageing.length === 0 ? (
          <p className="type-help">Nobody owes you anything.</p>
        ) : (
          <BarList
            tone="s3"
            rows={r.ageing.map((row) => ({
              label: row.label,
              note: `${count(row.customers)} ${row.customers === 1 ? "customer" : "customers"}`,
              text: cedis(row.amount),
              value: amount(row.amount),
            }))}
          />
        )}
        <p className="type-help max-w-prose">
          What is owed now is read as it stands, for the whole business: credit
          belongs to the customer, not to a branch.
        </p>
      </Part>
    </>
  ),
});

const profit: Body<"profit"> = (r) => {
  const notes = coverageNotes(r.coverage);
  return {
    csv: [
      ["What", "Amount"],
      ["Sold", plain(r.total)],
      ["Returned", plain(r.returned)],
      ["Tax", plain(r.tax)],
      ["Revenue", plain(r.revenue)],
      ["Cost of what was sold", plain(r.costOfGoods)],
      ["Expenses", plain(r.expenses)],
      ["Profit", plain(r.profit)],
      [],
      ["Expense category", "Amount"],
      ...r.expensesByCategory.map((row) => [row.name, plain(row.amount)]),
    ],
    view: (
      <>
        <Lead
          rows={[
            ["Sold", cedis(r.total)],
            ["Revenue", cedis(r.revenue)],
            ["Profit", cedis(r.profit)],
          ]}
        />
        {amount(r.total) > 0 && amount(r.profit) >= 0 ? (
          <Part title="Where what you sold went">
            <Share
              parts={[
                {
                  label: "The cost of what was sold",
                  text: cedis(r.costOfGoods),
                  tone: "s1",
                  value: amount(r.costOfGoods),
                },
                {
                  label: "Expenses",
                  text: cedis(r.expenses),
                  tone: "s3",
                  value: amount(r.expenses),
                },
                {
                  label: "Tax and returns",
                  text: money(amount(r.tax) + amount(r.returned)),
                  tone: "quiet",
                  value: amount(r.tax) + amount(r.returned),
                },
                {
                  label: "Left as profit",
                  text: cedis(r.profit),
                  tone: "s2",
                  value: amount(r.profit),
                },
              ]}
            />
          </Part>
        ) : null}
        <Part title="How the profit is reached">
          <Lines
            empty=""
            heads={["", "Amount"]}
            rows={[
              ["Sold", cedis(r.total)],
              ["Less what was returned", `-${cedis(r.returned)}`],
              ["Less tax", `-${cedis(r.tax)}`],
              ["Revenue", cedis(r.revenue)],
              ["Less the cost of what was sold", `-${cedis(r.costOfGoods)}`],
              ["Less expenses", `-${cedis(r.expenses)}`],
              ["Profit", cedis(r.profit)],
            ]}
          />
        </Part>
        <Part title="What this report cannot see">
          {notes.length === 0 ? (
            <p className="type-body max-w-prose">
              Every sale in these days had its products named and their cost on
              record.
            </p>
          ) : (
            <ul className="grid max-w-prose gap-2">
              {notes.map((note) => (
                <li key={note} className="type-body">
                  {note}
                </li>
              ))}
            </ul>
          )}
          <p className="type-help max-w-prose">
            Expenses are what you recorded. One you did not record is not here,
            and goods that came back keep the cost they left at.
          </p>
        </Part>
        <Part title="Expenses by category">
          {r.expensesByCategory.length === 0 ? (
            <p className="type-help">No expense was recorded in these days.</p>
          ) : (
            <BarList
              tone="s3"
              rows={r.expensesByCategory.map((row) => ({
                label: row.name,
                text: cedis(row.amount),
                value: amount(row.amount),
              }))}
            />
          )}
        </Part>
      </>
    ),
  };
};

const tax: Body<"tax"> = (r) => ({
  csv: [
    ["Tax", "Rate", "Charged", "Returned", "Net"],
    ...r.byRule.map((row) => [
      row.name,
      rateWord(row.rateBp),
      plain(row.charged),
      plain(row.returned),
      plain(row.net),
    ]),
  ],
  view: (
    <>
      <Lead
        rows={[
          ["Tax charged", cedis(r.charged)],
          ["Went back with returns", cedis(r.returned)],
          ["Tax, less returns", cedis(r.net)],
          [
            "Sales that carried tax",
            `${count(r.sales.taxed)} of ${count(r.sales.total)}`,
          ],
        ]}
      />
      <Part title="By rule">
        <Lines
          empty="No sale in these days carried tax."
          heads={["Tax", "Charged", "Returned", "Net"]}
          rows={r.byRule.map((row) => [
            `${row.name}, ${rateWord(row.rateBp)}`,
            cedis(row.charged),
            cedis(row.returned),
            cedis(row.net),
          ])}
        />
        <p className="type-help max-w-prose">
          What each sale was charged, as it was charged. Omari sends nothing to
          the Ghana Revenue Authority: this is for your own return.
        </p>
      </Part>
    </>
  ),
});

const staff: Body<"staff"> = (r) => ({
  csv: [
    ["Person", "Sales", "Sold", "Discount", "Returns", "Returned"],
    ...r.rows.map((row) => [
      staffName(row),
      String(row.sales),
      plain(row.total),
      plain(row.discount),
      String(row.returns),
      plain(row.returned),
    ]),
  ],
  view: (
    <>
      {r.rows.length > 1 ? (
        <Part title="Who sold most">
          <BarList
            rows={r.rows.slice(0, 8).map((row) => ({
              label: staffName(row),
              note: `${count(row.sales)} ${row.sales === 1 ? "sale" : "sales"}`,
              text: cedis(row.total),
              value: amount(row.total),
            }))}
          />
        </Part>
      ) : null}
      <Part title="Each person">
        <Lines
          empty="Nobody sold in these days."
          heads={["Person", "Sales", "Sold", "Discount", "Returns", "Returned"]}
          rows={r.rows.map((row) => [
            staffName(row),
            count(row.sales),
            cedis(row.total),
            cedis(row.discount),
            count(row.returns),
            cedis(row.returned),
          ])}
        />
      </Part>
    </>
  ),
});

const exceptions: Body<"exceptions"> = (r) => ({
  csv: [
    ["Mobile money problem", "Open", "Settled"],
    ...r.payments.map((row) => [
      issueWords(row.kind as ExceptionKind).title,
      String(row.open),
      String(row.resolved),
    ]),
    [],
    ["Flag on sales", "Sales"],
    ...r.flagged.map((row) => [flagWord(row.flag), String(row.sales)]),
  ],
  view: (
    <>
      <Lead rows={[["Held for a manager now", count(r.held)]]} />
      <Part title="Mobile money problems raised in these days">
        <Lines
          empty="No payment needed a look."
          heads={["Issue", "Open", "Settled"]}
          rows={r.payments.map((row) => [
            issueWords(row.kind as ExceptionKind).title,
            count(row.open),
            count(row.resolved),
          ])}
        />
      </Part>
      <Part title="Sales flagged for a look">
        <Lines
          empty="No sale was flagged."
          heads={["What was flagged", "Sales"]}
          rows={r.flagged.map((row) => [flagWord(row.flag), count(row.sales)])}
        />
      </Part>
    </>
  ),
});

const BODIES: { [K in ReportName]: Body<K> } = {
  credit,
  customers,
  daily,
  exceptions,
  payments,
  products,
  profit,
  sales,
  staff,
  stock,
  tax,
};

/** So many pages, and which this is, at the foot of each: the browser counts them. */
const PAGE_NUMBERS = `@page{margin:14mm 12mm 18mm;@bottom-left{content:"Omari";font:9pt sans-serif}@bottom-right{content:"Page " counter(page) " of " counter(pages);font:9pt sans-serif}}`;

/** The head of a printed report: whose it is, where, for which days, and who printed it. */
function Letterhead({
  branch,
  days,
  me,
  open,
}: {
  /** The branch chosen; empty for all of them. */
  branch: string;
  days: string;
  me: MembershipView;
  open: readonly BranchView[];
}) {
  const one =
    open.length === 1 ? open[0] : open.find(({ id }) => id === branch);
  const { contactPhone, logoUrl } = me.brand ?? {};
  return (
    <div className="hidden print:grid print:gap-3">
      <style>{PAGE_NUMBERS}</style>
      <div className="flex items-start justify-between gap-6 border-b-2 pb-3">
        <div className="grid min-w-0 flex-1 gap-1">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- printed as it is kept
            <img
              src={`/api/v1${logoUrl}`}
              alt=""
              className="mb-1 max-h-14 max-w-40 object-contain object-left"
            />
          ) : null}
          <p className="type-section-title [overflow-wrap:anywhere]">
            {me.name}
          </p>
          <p className="type-help [overflow-wrap:anywhere]">
            {[
              one
                ? [one.name, one.location].filter(Boolean).join(", ")
                : "All branches",
              contactPhone ? localPhone(contactPhone) : null,
            ]
              .filter(Boolean)
              .join(". ")}
          </p>
        </div>
        <div className="type-help grid max-w-[45%] min-w-0 gap-1 text-right [overflow-wrap:anywhere]">
          <p className="font-semibold">{days}</p>
          <p>
            Printed {when(new Date().toISOString())}
            {me.myName ? ` by ${me.myName}` : ""}
          </p>
        </div>
      </div>
    </div>
  );
}

/** A value as a sheet holds it: quoted where it must be, and never read as a formula. */
const cell = (value: string) => {
  // A loss is a number, and stays one: only text is kept from being a formula.
  const safe =
    /^[=+\-@\t\r]/.test(value) && !/^-\d+(\.\d+)?$/.test(value)
      ? `'${value}`
      : value;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
/** The mark that tells a spreadsheet the sheet is UTF-8, so names with accents read right. */
const BOM = String.fromCharCode(0xfeff);
export const toCsv = (rows: string[][]) =>
  rows.map((row) => row.map(cell).join(",")).join("\r\n");

/**
 * UI-SPEC items 232 to 242: one report. The days and the branch it is
 * for, where its figures stand, the report itself, and taking it out as a
 * sheet or to print, which is said first so it is on record.
 */
export function ReportPage({ me }: { me: MembershipView }) {
  const { name: asked } = useParams<{ name: string }>();
  const name = REPORTS.find((one) => one === asked);
  const today = todayInGhana();
  const single = name === "daily";
  const [from, setFrom] = useState(single ? today : `${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [picked, setPicked] = useState("");
  const [taking, setTaking] = useState<"CSV" | "PRINT" | "XLSX" | null>(null);
  const { open } = useBranch(me, "");
  const [recordExport] = useRecordReportExportMutation();
  const [history] = useSalesHistoryMutation();
  const allowed = name !== undefined && mayOpenReport(me, name);
  const period = {
    ...(picked ? { branchId: picked } : {}),
    from,
    to: single ? from : to,
  };
  const ordered = period.from <= period.to;
  const found = useReportQuery(
    { businessId: me.businessId, name: name ?? "daily", ...period },
    { skip: !allowed || !ordered },
  );
  const base = `/app/b/${me.businessId}/reports`;

  if (!name || !allowed)
    return (
      <section className="grid gap-4">
        <h1 className="sr-only">Reports</h1>
        <Alert variant="destructive">
          <AlertTitle>That report is not one you can open</AlertTitle>
          <AlertDescription>
            <Link href={base} className="underline underline-offset-4">
              See the reports you can open
            </Link>
          </AlertDescription>
        </Alert>
      </section>
    );

  const info = reportInfo(name);
  // The body's own type follows the name: the map keeps the two together.
  const body = found.data
    ? (BODIES[name] as Body<ReportName>)(found.data, period)
    : null;
  const live = name === "stock" || name === "payments" || name === "credit";

  const take = async (format: "CSV" | "PRINT" | "XLSX") => {
    if (format === "XLSX") {
      const made = await history({ businessId: me.businessId, ...period });
      if (made.error) return made.error;
      window.location.assign(`/api/v1${made.data.path}`);
      return undefined;
    }
    const result = await recordExport({
      businessId: me.businessId,
      format,
      name,
      ...period,
    });
    if (result.error || !body) return result.error;
    if (format === "PRINT") {
      // After the dialog has gone, so it is not what is printed.
      setTimeout(() => {
        window.print();
      }, 300);
      return undefined;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([`${BOM}${toCsv(body.csv)}`], { type: "text/csv" }),
    );
    link.download = `omari-${name}-${period.from}-to-${period.to}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
    return undefined;
  };

  return (
    <section data-print-area="page" className="@container grid gap-6">
      <Letterhead
        branch={picked}
        days={
          single
            ? dayWord(period.from)
            : `${dayWord(period.from)} to ${dayWord(period.to)}`
        }
        me={me}
        open={open}
      />
      <div className="grid gap-2">
        <p className="type-eyebrow print:hidden">
          <Link href={base} className="underline underline-offset-4">
            Reports
          </Link>
        </p>
        <h1 className="type-page-title">{info.title}</h1>
        <p className="type-help max-w-prose">{info.about}</p>
      </div>

      <div className="grid gap-3 print:hidden">
        <div className="list-filters flex flex-wrap items-end gap-3">
          <PeriodChip
            max={today}
            single={single}
            value={single ? { from, to: from } : { from, to }}
            presets={
              single
                ? [
                    { from: today, label: "Today", to: today },
                    {
                      from: daysBefore(today, 1),
                      label: "Yesterday",
                      to: daysBefore(today, 1),
                    },
                  ]
                : presets(today)
            }
            onChange={(next) => {
              setFrom(next.from);
              if (!single) setTo(next.to);
            }}
          />
          {open.length > 1 && can(me, "sale.view_all") && name !== "credit" ? (
            <BranchSelect all open={open} value={picked} onChange={setPicked} />
          ) : null}
        </div>
      </div>

      {!ordered ? null : found.isLoading ? (
        <PageBody of={`reports/${name}`} />
      ) : (
        <ListState
          error={found.error}
          loading={false}
          onRetry={() => void found.refetch()}
          skeleton={null}
        />
      )}
      {ordered ? null : (
        <Alert variant="destructive">
          <AlertDescription>
            The first day is after the last. Choose days in order.
          </AlertDescription>
        </Alert>
      )}
      {found.data && body && ordered ? (
        <div
          className={cn(
            "grid gap-5 transition-opacity",
            found.isFetching && "opacity-60",
          )}
        >
          <State live={live} me={me} state={found.data.state} />
          {body.view}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap print:hidden">
            {name === "sales" ? (
              <Button
                onClick={() => {
                  setTaking("XLSX");
                }}
              >
                Excel: every sale and payment
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => {
                setTaking("CSV");
              }}
            >
              Download as a sheet
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setTaking("PRINT");
              }}
            >
              Print, or save as a PDF
            </Button>
          </div>
        </div>
      ) : null}
      {taking ? (
        <Confirm
          title={
            taking === "XLSX"
              ? "Download every sale and payment?"
              : taking === "CSV"
                ? `Download ${info.title} as a sheet?`
                : `Print ${info.title}?`
          }
          confirmLabel={taking === "PRINT" ? "Print" : "Download"}
          onClose={() => {
            setTaking(null);
          }}
          onConfirm={() => take(taking)}
        >
          {`It holds your business's figures for ${single ? dayWord(period.from) : `${dayWord(period.from)} to ${dayWord(period.to)}`}. Once it leaves Omari, who sees it is yours to look after. That you took it is kept in the audit trail.`}
        </Confirm>
      ) : null}
    </section>
  );
}

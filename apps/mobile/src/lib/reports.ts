import {
  daySplit,
  methodWord,
  Money,
  Quantity,
  type ReportName,
  type Reports,
  type ReportState,
} from "@omari/core";

import { formatDate, formatTime } from "./format";

/*
 * The reports the phone shows (UI-SPEC items 224 to 228): the daily
 * summary, sales, stock and credit. Each is said as parts of label and
 * figure pairs, which the screen draws and the printed page repeats, so
 * the two never differ. The other reports are on the web.
 */
export const PHONE_REPORTS = ["daily", "sales", "stock", "credit"] as const;
export type PhoneReport = (typeof PHONE_REPORTS)[number];
export const isPhoneReport = (name: string): name is PhoneReport =>
  (PHONE_REPORTS as readonly string[]).includes(name);

export interface ReportPart {
  /** Said in place of the rows when there are none. */
  empty?: string;
  /** A sentence under the rows. */
  note?: string;
  rows: [label: string, figure: string][];
  title?: string;
  /** Where the rows are compared with each other: a figure for each, to draw its bar from. */
  values?: number[];
}

const cedis = (wire: string) => Money.format(Money.fromWire(wire));
const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-GH")} ${n === 1 ? one : many}`;
const amount = (wire: string, unit = "") =>
  `${Quantity.format(Quantity.fromWire(wire))} ${unit}`.trim();
/** "9 Nov 2026" for a day as the server names it. */
export const dayWord = (day: string) => formatDate(new Date(`${day}T12:00:00`));

const daysBefore = (day: string, days: number) =>
  new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);

/** The days a report is read for. The daily summary is one day. */
export function periods(name: PhoneReport, today: string) {
  if (name === "daily") {
    const yesterday = daysBefore(today, 1);
    return [
      { from: today, label: "Today", to: today },
      { from: yesterday, label: "Yesterday", to: yesterday },
    ];
  }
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

/** The stretches a sales history is taken for: a bank asks for months, not days. */
export function historyPeriods(today: string) {
  const first = `${today.slice(0, 8)}01`;
  const back = new Date(`${first}T00:00:00.000Z`);
  back.setUTCMonth(back.getUTCMonth() - 2);
  const lastOfPrevious = daysBefore(first, 1);
  return [
    { from: first, label: "This month", to: today },
    {
      from: `${lastOfPrevious.slice(0, 8)}01`,
      label: "Last month",
      to: lastOfPrevious,
    },
    {
      from: back.toISOString().slice(0, 10),
      label: "Last 3 months",
      to: today,
    },
    { from: `${today.slice(0, 4)}-01-01`, label: "This year", to: today },
    // Before any business was on Omari.
    { from: "2020-01-01", label: "Everything", to: today },
  ];
}

const PARTS: { [K in PhoneReport]: (report: Reports[K]) => ReportPart[] } = {
  credit: (r) => [
    {
      rows: [
        ["Owed to you now", cedis(r.owed)],
        ["Customers owing", r.debtors.toLocaleString("en-GH")],
        ["Put on credit in these days", cedis(r.charged)],
        ["Repaid in these days", cedis(r.repaid)],
        ["Of that, confirmed by the provider", cedis(r.repaidVerified)],
        ["Written off in these days", cedis(r.writtenOff)],
      ],
    },
    {
      empty: "Nobody owes you anything.",
      note: "What is owed now is read as it stands, for the whole business: credit belongs to the customer, not to a branch.",
      rows: r.ageing.map((row) => [
        `${row.label}, ${count(row.customers, "customer")}`,
        cedis(row.amount),
      ]),
      title: "How old what is owed is",
      values: r.ageing.map((row) => Number(row.amount)),
    },
  ],
  daily: (r) => [
    {
      rows: [
        [`Sold, ${count(r.sales, "sale")}`, cedis(r.total)],
        [`Returned, ${count(r.returns, "return")}`, cedis(r.returned)],
        ["Sold, less returns", cedis(r.net)],
        ["Discount given", cedis(r.discount)],
        ["Tax in the sales", cedis(r.tax)],
        [
          `Mobile money waiting now, ${count(r.pending.count, "payment")}`,
          cedis(r.pending.amount),
        ],
      ],
    },
    {
      empty: "Nothing was paid on this day.",
      rows: r.byMethod.map((row) => [
        `${methodWord(row.method)}, ${row.verified ? "confirmed by the provider" : "recorded by you"}, ${count(row.count, "sale")}`,
        cedis(row.amount),
      ]),
      title: "How it was paid",
      values: r.byMethod.map((row) => Number(row.amount)),
    },
    {
      empty: "Nobody sold on this day.",
      rows: r.byStaff.map((row) => [
        `${row.name ?? "Customers, at the shop's code"}, ${count(row.sales, "sale")}`,
        cedis(row.total),
      ]),
      title: "Who sold",
      values: r.byStaff.map((row) => Number(row.total)),
    },
  ],
  sales: (r) => {
    const t = r.totals;
    const total = BigInt(t.total);
    const share =
      total > 0n
        ? `${String(Number((BigInt(t.detailed) * 1000n) / total) / 10)}%`
        : "0%";
    return [
      {
        rows: [
          [`Sold, ${count(t.sales, "sale")}`, cedis(t.total)],
          ["Returned", cedis(t.returned)],
          ["Sold, less returns", cedis(t.net)],
          ["Discount given", cedis(t.discount)],
        ],
      },
      {
        note: "Confirmed means the mobile money provider told Omari the customer paid. Recorded is your shop's own word: cash, or money sent to you outside Omari.",
        rows: [
          ["Confirmed by the provider", cedis(t.verified)],
          ["Recorded by you", cedis(t.reported)],
          ["On credit", cedis(t.credit)],
        ],
        title: "What stands behind the money",
        values: [Number(t.verified), Number(t.reported), Number(t.credit)],
      },
      {
        note: `${share} of what was sold had its products named. The rest was recorded as amounts alone, so reports by product cannot see it.`,
        rows: [["Sold with products named", cedis(t.detailed)]],
        title: "Products named",
      },
      {
        empty: "Nothing was sold in these days.",
        rows: r.days.map((d) => [
          `${dayWord(d.day)}, ${count(d.sales, "sale")}`,
          cedis(d.total),
        ]),
        title: "By day",
        values: r.days.map((d) => Number(d.total)),
      },
    ];
  },
  stock: (r) => [
    {
      rows: [
        ["Items with stock on record", r.items.toLocaleString("en-GH")],
        ...(r.value === undefined
          ? []
          : [["Worth, at average cost", cedis(r.value)] as [string, string]]),
        ["Below nothing on the book", r.negative.toLocaleString("en-GH")],
      ],
    },
    {
      empty: "Nothing is at or below its reorder level.",
      rows: r.low.map((row) => [
        `${row.name}. Reorder at ${amount(row.reorderAt, row.baseUnit)}`,
        amount(row.onHand, row.baseUnit),
      ]),
      title: "Low stock",
    },
    {
      rows: [
        ["Stock counts posted", r.variances.counts.toLocaleString("en-GH")],
        ["Lines a count changed", r.variances.lines.toLocaleString("en-GH")],
        ...(r.variances.worth === undefined
          ? []
          : [
              ["What counts found, at cost", cedis(r.variances.worth)] as [
                string,
                string,
              ],
            ]),
      ],
      title: "Counts in these days",
    },
    {
      empty: "No batch passes its date in the next 30 days.",
      rows: r.expiring.map((row) => [
        `${row.name}. Passes its date ${dayWord(row.expiresOn)}`,
        amount(row.quantity),
      ]),
      title: "Expiring within 30 days",
    },
  ],
};

/** A report as the parts the phone shows and prints. */
export const reportParts = <K extends PhoneReport>(
  name: K,
  report: Reports[K],
): ReportPart[] => PARTS[name](report);

const when = (iso: string) => {
  const at = new Date(iso);
  return `${formatDate(at)}, ${formatTime(at)}`;
};

/**
 * Where a report's figures stand (build plan 7.3): phones that have not
 * sent their sales, figures being worked out again, and when they were
 * last worked out. Stock and credit are read as they stand, so they say
 * no time.
 */
export function stateNotes(
  name: ReportName,
  state: ReportState,
): { text: string; tone: "info" | "warning" }[] {
  const notes: { text: string; tone: "info" | "warning" }[] = [];
  if (state.unsynced.length > 0)
    notes.push({
      text: `${
        state.unsynced.length === 1
          ? "A phone has not sent all its sales"
          : `${String(state.unsynced.length)} phones have not sent all their sales`
      }: ${state.unsynced
        .map(
          ({ name, phone, since }) =>
            `${name}${phone && phone !== name ? ` (${phone})` : ""}, since ${when(since)}`,
        )
        .join("; ")}. What they hold is not in these figures yet.`,
      tone: "warning",
    });
  if (state.updating)
    notes.push({
      text: "New sales have arrived and these figures are being worked out again. Pull down to read them again in a minute.",
      tone: "info",
    });
  if (name !== "stock" && name !== "credit")
    notes.push({
      text: state.updatedAt
        ? `Figures last worked out ${when(state.updatedAt)}.`
        : "Nothing was sold, returned or spent in these days.",
      tone: "info",
    });
  return notes;
}

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** The report as a page to print or share: black on white, names never read as markup. */
export function reportHtml(page: {
  business: string;
  days: string;
  notes: string[];
  parts: ReportPart[];
  title: string;
}): string {
  const part = (one: ReportPart) =>
    `${one.title ? `<h2>${escape(one.title)}</h2>` : ""}${
      one.rows.length === 0
        ? `<p>${escape(one.empty ?? "")}</p>`
        : `<table>${one.rows
            .map(
              ([label, figure]) =>
                `<tr><td>${escape(label)}</td><td class="n">${escape(figure)}</td></tr>`,
            )
            .join("")}</table>`
    }${one.note ? `<p class="s">${escape(one.note)}</p>` : ""}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
body{font-family:sans-serif;color:#000;background:#fff;margin:24px;font-size:14px;line-height:1.4}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:20px 0 6px}
p{margin:6px 0}.s{font-size:12px}
table{width:100%;border-collapse:collapse}
td{padding:6px 0;border-bottom:1px solid #000;vertical-align:top;overflow-wrap:anywhere}
.n{text-align:right;padding-left:12px;white-space:nowrap}
</style></head><body><h1>${escape(page.title)}</h1><p>${escape(page.business)}. ${escape(page.days)}.</p>${page.notes
    .map((note) => `<p class="s">${escape(note)}</p>`)
    .join("")}${page.parts.map(part).join("")}</body></html>`;
}

/**
 * UI-SPEC item 223: where today stands, for the phone's Home. What was
 * sold and what stands behind it, mobile money still waiting, and what
 * needs someone: low stock, payment issues, and what phones sent that is
 * held. Each figure is the one its report gives.
 */
export function todayLines(
  day: Reports["daily"],
  stock: Reports["stock"],
  look: Reports["exceptions"],
): {
  attention: { go: "issues" | "stock"; text: string }[];
  rows: [label: string, figure: string][];
} {
  const split = daySplit(day);
  const issues = look.payments.reduce((n, row) => n + row.open, 0);
  const some = (n: number) => (n >= 50 ? "50 or more" : String(n));
  return {
    attention: [
      ...(stock.low.length > 0
        ? [
            {
              go: "stock" as const,
              text: `${some(stock.low.length)} ${stock.low.length === 1 ? "item" : "items"} running low`,
            },
          ]
        : []),
      ...(issues > 0
        ? [
            {
              go: "issues" as const,
              text: `${count(issues, "payment")} to look at`,
            },
          ]
        : []),
    ],
    rows: [
      [`Sold today, ${count(day.sales, "sale")}`, cedis(day.total)],
      ["Mobile money", cedis(split.verified)],
      ["Cash and transfers", cedis(split.reported)],
      ...(split.credit === "0"
        ? []
        : [["On credit", cedis(split.credit)] as [string, string]]),
      ...(day.pending.count === 0
        ? []
        : [
            ["Mobile money waiting", cedis(day.pending.amount)] as [
              string,
              string,
            ],
          ]),
    ],
  };
}

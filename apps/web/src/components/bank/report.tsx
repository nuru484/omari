"use client";

import {
  bankCoverageNotes,
  type BankExport,
  type BankReport,
  SUPPLIED_LABEL,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import {
  type CallError,
  ChangeError,
  Confirm,
  when,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { toCsv } from "@/components/reports/reports";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useExportBankReportMutation,
  useLazyBankReportQuery,
} from "@/redux/bank-api";

const MONTH_WORDS = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  timeZone: "UTC",
  year: "numeric",
});
const monthWords = (month: string) =>
  MONTH_WORDS.format(new Date(`${month}-01T00:00:00Z`));
const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const count = (n: number) => n.toLocaleString("en-GB");
/** What a selling day came to, on average; nothing when there was none. */
const perDay = (total: string, days: number) =>
  days === 0 ? "None" : money(String(BigInt(total) / BigInt(days)));
/** The mark that tells a spreadsheet the sheet is UTF-8. */
const BOM = String.fromCharCode(0xfeff);

/** Who took this copy, of what, and when: on every copy, in the same words. */
export const watermarkWords = (mark: BankExport["watermark"]): string =>
  `Copy taken by ${mark.reader} of ${mark.bank} on ${when(mark.at)}. Records of ${mark.business}, shown with its authorisation${mark.reference ? `. Reference ${mark.reference}` : ""}.`;

/** The report as a sheet: the mark and the coverage first, then each table. */
export function reportSheet({ report, watermark }: BankExport): string[][] {
  return [
    [watermarkWords(watermark)],
    ...bankCoverageNotes(report).map((note) => [note]),
    [],
    [
      "Month",
      "Sales",
      "Selling days",
      "Days in period",
      "Total (GHS)",
      "Confirmed by provider (GHS)",
      "Business's own record (GHS)",
      "On credit (GHS)",
      "Returns",
      "Returned (GHS)",
    ],
    ...report.months.map((month) => [
      month.month,
      String(month.sales),
      String(month.sellingDays),
      String(month.days),
      cedis(month.total),
      cedis(month.verified),
      cedis(month.reported),
      cedis(month.credit),
      String(month.returns),
      cedis(month.returned),
    ]),
    [],
    ["Day of the week", "Selling days", "Sales", "Total (GHS)"],
    ...report.weekdays.map((weekday) => [
      WEEKDAYS[weekday.day - 1] ?? "",
      String(weekday.sellingDays),
      String(weekday.sales),
      cedis(weekday.total),
    ]),
    [],
    ["Changes after sales", "Count", "Total (GHS)"],
    ...(
      [
        ["Goods returned and refunded", report.adjustments.refunds],
        ["Sales entered by mistake", report.adjustments.corrections],
        ["Payments taken back by the provider", report.adjustments.reversals],
      ] as const
    ).map(([label, row]) => [label, String(row.count), cedis(row.total)]),
    ...(report.stock
      ? [
          [],
          [
            "Month",
            "Deliveries received",
            "Stocktakes finished",
            "Stock written off or corrected",
            "Different items sold",
          ],
          ...report.stock.map((month) => [
            month.month,
            String(month.receipts),
            String(month.counts),
            String(month.adjustments),
            String(month.productsSold),
          ]),
        ]
      : []),
  ];
}

/** Pesewas as cedis with two decimals and no symbol, for a sheet's cell. */
const cedis = (pesewas: string) => {
  const value = BigInt(pesewas);
  const whole = value / 100n;
  const part = String(value % 100n).padStart(2, "0");
  return `${String(whole)}.${part}`;
};

function Figures({
  businessId,
  report,
}: {
  businessId: string;
  report: BankReport;
}) {
  const changes = [
    ["Goods returned and refunded", report.adjustments.refunds],
    ["Sales entered by mistake and taken back", report.adjustments.corrections],
    ["Payments taken back by the provider", report.adjustments.reversals],
  ] as const;
  return (
    <>
      <section className="grid gap-2">
        <h2 className="type-section-title">What this covers</h2>
        <ul className="type-body grid max-w-prose list-disc gap-1.5 pl-5">
          {bankCoverageNotes(report).map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </section>

      <section className="grid gap-3">
        <div className="grid gap-1">
          <h2 className="type-section-title">Sales by month</h2>
          <p className="type-help max-w-prose">
            What was paid is shown by what stands behind it. Only the
            provider&apos;s column is confirmed by anyone but the business.
          </p>
        </div>
        <ul className="grid gap-3 xl:hidden print:hidden">
          {report.months.map((month) => (
            <li key={month.month} className="grid gap-1 border-b pb-3">
              <p className="type-body font-semibold">
                {monthWords(month.month)}
              </p>
              <dl className="type-help grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5">
                <dt>Sales</dt>
                <dd className="text-right">{count(month.sales)}</dd>
                <dt>Selling days</dt>
                <dd className="text-right">
                  {month.sellingDays} of {month.days}
                </dd>
                <dt>Total</dt>
                <dd className="text-right">{money(month.total)}</dd>
                <dt>Confirmed by the provider</dt>
                <dd className="text-right">{money(month.verified)}</dd>
                <dt>The business&apos;s own record</dt>
                <dd className="text-right">{money(month.reported)}</dd>
                <dt>On credit</dt>
                <dd className="text-right">{money(month.credit)}</dd>
                <dt>Returned</dt>
                <dd className="text-right">{money(month.returned)}</dd>
              </dl>
            </li>
          ))}
        </ul>
        <Table className="hidden xl:table print:table">
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Sales</TableHead>
              <TableHead className="text-right">Selling days</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">
                Confirmed by provider
              </TableHead>
              <TableHead className="text-right">Own record</TableHead>
              <TableHead className="text-right">On credit</TableHead>
              <TableHead className="text-right">Returned</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.months.map((month) => (
              <TableRow key={month.month}>
                <TableCell className="whitespace-nowrap">
                  {monthWords(month.month)}
                </TableCell>
                <TableCell className="text-right">
                  {count(month.sales)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {month.sellingDays} of {month.days}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {money(month.total)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {money(month.verified)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {money(month.reported)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {money(month.credit)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {money(month.returned)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="grid gap-3">
        <div className="grid gap-1">
          <h2 className="type-section-title">By day of the week</h2>
          <p className="type-help max-w-prose">
            Across the whole period: how many of each day had a sale, and what
            such a day came to on average.
          </p>
        </div>
        <ul className="grid gap-2 sm:hidden print:hidden">
          {report.weekdays.map((weekday) => (
            <li key={weekday.day} className="grid gap-0.5 border-b pb-2">
              <p className="type-body font-semibold">
                {WEEKDAYS[weekday.day - 1]}
              </p>
              <p className="type-help">
                {weekday.sellingDays}{" "}
                {weekday.sellingDays === 1 ? "day" : "days"} with a sale,{" "}
                {count(weekday.sales)} sales. An average day:{" "}
                {perDay(weekday.total, weekday.sellingDays)}.
              </p>
            </li>
          ))}
        </ul>
        <Table className="hidden sm:table print:table">
          <TableHeader>
            <TableRow>
              <TableHead>Day</TableHead>
              <TableHead className="text-right">Days with a sale</TableHead>
              <TableHead className="text-right">Sales</TableHead>
              <TableHead className="text-right">Average day</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.weekdays.map((weekday) => (
              <TableRow key={weekday.day}>
                <TableCell>{WEEKDAYS[weekday.day - 1]}</TableCell>
                <TableCell className="text-right">
                  {weekday.sellingDays}
                </TableCell>
                <TableCell className="text-right">
                  {count(weekday.sales)}
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {perDay(weekday.total, weekday.sellingDays)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>

      <section className="grid gap-3">
        <h2 className="type-section-title">Changes after sales</h2>
        <dl className="grid gap-3 min-[480px]:grid-cols-3">
          {changes.map(([label, row]) => (
            <div key={label} className="grid min-w-0 content-start gap-0.5">
              <dt className="type-help">{label}</dt>
              <dd className="type-body font-semibold">{money(row.total)}</dd>
              <dd className="type-help">
                {count(row.count)} {row.count === 1 ? "time" : "times"}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {report.documents.length > 0 ? (
        <section className="grid gap-3 print:hidden">
          <div className="grid gap-1">
            <h2 className="type-section-title">Documents from the business</h2>
            <p className="type-help max-w-prose">{SUPPLIED_LABEL}</p>
          </div>
          <ul className="grid gap-2">
            {report.documents.map((document) => (
              <li key={document.id} className="grid gap-0.5 border-b pb-2">
                {/* Opened through the API, which writes the opening down. */}
                <a
                  href={`/api/v1/bank/businesses/${businessId}/documents/${document.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="type-body font-semibold underline underline-offset-4 [overflow-wrap:anywhere]"
                >
                  {document.title}
                </a>
                <p className="type-help">
                  {document.contentType === "application/pdf" ? "PDF" : "Photo"}
                  . Put up {when(document.uploadedAt).split(",")[0]}. The
                  business sees that you opened it.
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {report.stock ? (
        <section className="grid gap-3">
          <div className="grid gap-1">
            <h2 className="type-section-title">Stock activity</h2>
            <p className="type-help max-w-prose">
              How often the business recorded each thing. Quantities, prices and
              costs are not shown.
            </p>
          </div>
          <ul className="grid gap-2 sm:hidden print:hidden">
            {report.stock.map((month) => (
              <li key={month.month} className="grid gap-0.5 border-b pb-2">
                <p className="type-body font-semibold">
                  {monthWords(month.month)}
                </p>
                <p className="type-help">
                  Deliveries {month.receipts}, stocktakes {month.counts},
                  written off {month.adjustments}, different items sold{" "}
                  {month.productsSold}.
                </p>
              </li>
            ))}
          </ul>
          <Table className="hidden sm:table print:table">
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Deliveries</TableHead>
                <TableHead className="text-right">Stocktakes</TableHead>
                <TableHead className="text-right">Written off</TableHead>
                <TableHead className="text-right">Items sold</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.stock.map((month) => (
                <TableRow key={month.month}>
                  <TableCell className="whitespace-nowrap">
                    {monthWords(month.month)}
                  </TableCell>
                  <TableCell className="text-right">{month.receipts}</TableCell>
                  <TableCell className="text-right">{month.counts}</TableCell>
                  <TableCell className="text-right">
                    {month.adjustments}
                  </TableCell>
                  <TableCell className="text-right">
                    {month.productsSold}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
    </>
  );
}

/**
 * UI-SPEC 4.11 items 268 and 269: a business's report for a bank, opened
 * with the bank's own reference for the application, and a copy to print
 * or download that says who took it. Opening and copying are each written
 * down where the owner sees them.
 */
export function BankReportView({ businessId }: { businessId: string }) {
  const id = useId();
  const [open, found] = useLazyBankReportQuery();
  const [takeCopy] = useExportBankReportMutation();
  const [reference, setReference] = useState("");
  const [asking, setAsking] = useState<"CSV" | "PRINT" | null>(null);
  const [mark, setMark] = useState<BankExport["watermark"] | null>(null);
  const given = reference.trim();
  const args = { businessId, ...(given ? { reference: given } : {}) };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void open(args);
  };
  const take = async (format: "CSV" | "PRINT"): Promise<CallError> => {
    const result = await takeCopy({ ...args, format });
    if (result.error) return result.error;
    const copy = result.data;
    setMark(copy.watermark);
    if (format === "PRINT") {
      // After the dialog has gone, so it is not what is printed.
      setTimeout(() => {
        window.print();
      }, 300);
      return undefined;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([`${BOM}${toCsv(reportSheet(copy))}`], { type: "text/csv" }),
    );
    link.download = `omari-record-${copy.report.period.from}-to-${copy.report.period.to}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
    return undefined;
  };

  const report = found.data;
  return (
    <section data-print-area="page" className="grid gap-6">
      {/* On paper, the mark comes first: a copy says where it came from. */}
      {mark ? (
        <p className="type-help hidden border-b pb-2 print:block">
          {watermarkWords(mark)}
        </p>
      ) : null}
      {report ? (
        <h2 className="type-page-title hidden print:block">
          {report.business.name}
        </h2>
      ) : null}
      <form
        onSubmit={submit}
        noValidate
        className="grid gap-3 sm:max-w-md print:hidden"
      >
        <ChangeError error={found.error} />
        <Field>
          <FieldLabel htmlFor={`${id}-reference`}>
            Your reference for this application (optional)
          </FieldLabel>
          <Input
            placeholder="Kasoa shop application"
            id={`${id}-reference`}
            value={reference}
            maxLength={60}
            autoComplete="off"
            onChange={(event) => {
              setReference(event.target.value);
            }}
          />
          <FieldDescription>
            The business sees it beside each time you open or copy its report.
          </FieldDescription>
        </Field>
        <div>
          <Button type="submit" disabled={found.isFetching}>
            {found.isFetching
              ? "Opening"
              : report
                ? "Open the report again"
                : "Open the report"}
          </Button>
        </div>
      </form>

      {report ? (
        <>
          <Figures businessId={businessId} report={report} />
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button
              variant="outline"
              onClick={() => {
                setAsking("PRINT");
              }}
            >
              Print or save as PDF
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setAsking("CSV");
              }}
            >
              Download as a sheet
            </Button>
          </div>
        </>
      ) : null}
      {asking ? (
        <Confirm
          title="Take a copy of this report?"
          confirmLabel={asking === "PRINT" ? "Print" : "Download"}
          onClose={() => {
            setAsking(null);
          }}
          onConfirm={() => take(asking)}
        >
          The copy is marked with your name, your bank, this business and the
          time. The business sees that you took it. Keep it as your bank keeps a
          customer&apos;s records.
        </Confirm>
      ) : null}
    </section>
  );
}

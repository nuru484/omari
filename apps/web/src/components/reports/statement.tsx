"use client";

import {
  mayMakeStatement,
  type MembershipView,
  Money,
  proofWord,
  STATEMENT_WORDS,
  type StatementRow,
  type StatementSum,
  statementDaysProblem,
  type StatementFileFormat,
  statementNumber,
  statementPeriods,
} from "@omari/core";
import { Download, ExternalLink, FileCheck2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { BackTo, Part, RecordPage } from "@/components/business/detail";
import {
  type CallError,
  ChangeError,
  Confirm,
  ListState,
  when,
} from "@/components/business/shared";
import { PageBody } from "@/components/page-skeletons";
import { ShareLink } from "@/components/share-dialog";
import {
  BranchSelect,
  todayInGhana,
  useBranch,
} from "@/components/stock/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
import { type Period, PeriodChip } from "@/components/ui/period-chip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { dayWord } from "@/lib/day";
import {
  useAskStatementFileMutation,
  useLazyStatementFileQuery,
  useMakeStatementMutation,
  useStatementQuery,
  useStatementsQuery,
} from "@/redux/reports-api";

const cedis = (wire: string) => Money.format(Money.fromWire(wire));
const daysWord = ({ from, to }: Period) =>
  from === to ? dayWord(from) : `${dayWord(from)} to ${dayWord(to)}`;

const NotYours = () => (
  <Alert variant="destructive">
    <AlertDescription>
      A business statement is for the owner, and managers who may see what goods
      cost.
    </AlertDescription>
  </Alert>
);

/** The statements made before, the newest first. */
function Earlier({ base, rows }: { base: string; rows: StatementRow[] }) {
  return (
    <>
      <ul className="grid gap-3 @[50rem]/main:hidden">
        {rows.map((row) => (
          <li key={row.id} className="list-line grid gap-1">
            <Link
              href={`${base}/${row.id}`}
              className="type-body font-medium underline-offset-4 hover:underline"
            >
              {daysWord(row)}
            </Link>
            <span className="type-help [overflow-wrap:anywhere]">
              {row.covers ?? "All branches"}. Made {when(row.issuedAt)}
              {row.issuedBy ? ` by ${row.issuedBy}` : ""}.
            </span>
            <span className="type-help tabular-nums">
              {statementNumber(row.number)}
            </span>
          </li>
        ))}
      </ul>
      <Table className="hidden @[50rem]/main:table">
        <TableHeader>
          <TableRow>
            <TableHead>Days</TableHead>
            <TableHead>Branches</TableHead>
            <TableHead>Number</TableHead>
            <TableHead>Made</TableHead>
            <TableHead>By</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="whitespace-nowrap">
                <Link
                  href={`${base}/${row.id}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {daysWord(row)}
                </Link>
              </TableCell>
              <TableCell className="w-[30%] max-w-0 whitespace-normal">
                <span
                  className="line-clamp-2 [overflow-wrap:anywhere]"
                  title={row.covers ?? "All branches"}
                >
                  {row.covers ?? "All branches"}
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap tabular-nums">
                {statementNumber(row.number)}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                {when(row.issuedAt)}
              </TableCell>
              <TableCell className="w-[20%] max-w-0 whitespace-normal">
                <span
                  className="line-clamp-1 [overflow-wrap:anywhere]"
                  title={row.issuedBy ?? undefined}
                >
                  {row.issuedBy}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

/** Making a statement for a lender, and the ones made before. */
export function Statements({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const router = useRouter();
  const today = todayInGhana();
  const choices = statementPeriods(today);
  const [period, setPeriod] = useState<Period>({
    from: choices[2]?.from ?? today,
    to: choices[2]?.to ?? today,
  });
  const [branchId, setBranchId] = useState("");
  const { open } = useBranch(me, "");
  const allowed = mayMakeStatement(me);
  const found = useStatementsQuery(businessId, { skip: !allowed });
  const [make, making] = useMakeStatementMutation();
  const base = `/app/b/${businessId}/reports/statement`;
  const rows = found.data?.statements ?? [];
  const problem = statementDaysProblem(period);
  return (
    <section className="grid gap-5">
      <BackTo href={`/app/b/${businessId}/reports`} />
      <div className="grid gap-1.5">
        <h1 className="type-page-title">Business statement</h1>
        <p className="type-help max-w-prose">
          What you bought and sold, the payments you received and the ones that
          failed, with returns, expenses and credit. It gets a number, so a bank
          or a lender can check with Omari that nobody changed it.
        </p>
      </div>
      {allowed ? (
        <>
          <div className="grid gap-4">
            <div className="list-filters flex flex-wrap items-end gap-3">
              <PeriodChip
                max={today}
                presets={choices}
                value={period}
                onChange={setPeriod}
              />
              {open.length > 1 ? (
                <BranchSelect
                  all
                  open={open}
                  value={branchId}
                  onChange={setBranchId}
                />
              ) : null}
              <Button
                disabled={making.isLoading || problem !== null}
                onClick={() => {
                  void make({
                    businessId,
                    ...period,
                    ...(branchId ? { branchId } : {}),
                  }).then((made) => {
                    if (made.data) router.push(`${base}/${made.data.id}`);
                  });
                }}
              >
                {making.isLoading ? "Adding it up" : "Make the statement"}
              </Button>
            </div>
            {problem ? (
              <Alert variant="destructive">
                <AlertDescription>{problem}</AlertDescription>
              </Alert>
            ) : (
              <p className="type-help">Any days, up to 12 months at a time.</p>
            )}
            <ChangeError error={making.error} />
          </div>
          <h2 className="type-section-title">Made before</h2>
          <ListState
            error={found.error}
            loading={found.isLoading}
            onRetry={() => void found.refetch()}
            empty={
              found.data && rows.length === 0
                ? "No statement yet. Choose the days a lender asked for and make the first."
                : undefined
            }
            skeleton={<PageBody of="reports/statement" />}
          />
          {rows.length > 0 ? <Earlier base={base} rows={rows} /> : null}
        </>
      ) : (
        <NotYours />
      )}
    </section>
  );
}

/** One line of figures: what it is, how many, and what they come to. */
function Sums({
  rows,
}: {
  rows: readonly (readonly [
    label: string,
    count: null | number,
    amount: null | string,
  ])[];
}) {
  return (
    <dl className="grid">
      {rows.map(([label, count, amount]) => (
        <div
          key={label}
          className="flex items-baseline justify-between gap-4 border-b border-secondary py-2.5 last:border-b-0"
        >
          <dt className="type-body min-w-0 [overflow-wrap:anywhere]">
            {label}
            {count !== null && amount !== null ? (
              <span className="type-help block">
                {count.toLocaleString("en-GH")}{" "}
                {count === 1 ? "record" : "records"}
              </span>
            ) : null}
          </dt>
          <dd className="type-body flex-none font-semibold tabular-nums">
            {amount === null ? count?.toLocaleString("en-GH") : cedis(amount)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** How long to leave between asking how a file is getting on. */
const ASK_AGAIN_MS = 1_500;

/**
 * Taking a statement's file. The worker makes it, which for a year of a busy
 * shop takes minutes: the page waits without holding anything up, downloads
 * it when it comes, and finds it ready if it is left and opened again.
 */
function useTakeFile(businessId: string, id: string) {
  const [ask] = useAskStatementFileMutation();
  const [read] = useLazyStatementFileQuery();
  const [making, setMaking] = useState<StatementFileFormat>();
  const [error, setError] = useState<CallError>();
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const wait = async (format: StatementFileFormat, fileId: string) => {
    setMaking(format);
    // Asked now and then until it comes, or the page is left.
    for (;;) {
      await new Promise((done) => setTimeout(done, ASK_AGAIN_MS));
      if (!here.current) return;
      const { data } = await read({ businessId, fileId, id });
      if (data?.status === "READY" && data.path)
        window.location.assign(`/api/v1${data.path}`);
      else if (data?.status === "FAILED")
        setError({
          data: { code: data.error ?? "INTERNAL" },
          status: data.error ? 409 : 500,
        });
      // An answer that did not come is only asked for again.
      else continue;
      setMaking(undefined);
      return;
    }
  };
  return {
    error,
    making,
    /** Resolves to why it could not be asked for, if it could not. */
    take: async (format: StatementFileFormat): Promise<CallError> => {
      setError(undefined);
      const asked = await ask({ businessId, format, id });
      if (asked.error) return asked.error;
      const { id: fileId, path } = asked.data;
      if (path) window.location.assign(`/api/v1${path}`);
      else void wait(format, fileId);
      return undefined;
    },
  };
}

/** One statement: its figures, its number, and taking it as a paper or a sheet. */
export function StatementRecord({
  id,
  me,
}: {
  id: string;
  me: MembershipView;
}) {
  const { businessId } = me;
  const allowed = mayMakeStatement(me);
  const found = useStatementQuery({ businessId, id }, { skip: !allowed });
  const file = useTakeFile(businessId, id);
  const [taking, setTaking] = useState<StatementFileFormat>();
  const one = found.data;
  const { credit, expenses, failed, purchases, received, returns, sales } =
    one?.summary ?? {};
  const row = (label: string, sum: StatementSum) =>
    [label, sum.count, sum.amount] as const;
  return (
    <section className="grid gap-4">
      <BackTo href={`/app/b/${businessId}/reports/statement`} />
      {allowed ? (
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<PageBody of="reports/statement/:id" />}
        />
      ) : (
        <NotYours />
      )}
      {one &&
      purchases &&
      sales &&
      received &&
      failed &&
      returns &&
      expenses ? (
        <RecordPage
          icon={FileCheck2}
          title="Business statement"
          subtitle={daysWord(one)}
          actions={
            <>
              <Button
                disabled={file.making !== undefined}
                onClick={() => {
                  setTaking("PDF");
                }}
              >
                <Download aria-hidden />
                {file.making === "PDF" ? "Making the PDF" : "Download the PDF"}
              </Button>
              <Button
                variant="outline"
                disabled={file.making !== undefined}
                onClick={() => {
                  setTaking("XLSX");
                }}
              >
                <Download aria-hidden />
                {file.making === "XLSX"
                  ? "Making the Excel file"
                  : "Download for Excel"}
              </Button>
              <div role="status" className="type-help empty:hidden">
                {file.making
                  ? "It downloads by itself when it is ready. A long one takes a few minutes, and you can come back for it."
                  : null}
              </div>
              <ChangeError error={file.error} />
              <ButtonLink variant="outline" href={one.checkUrl} target="_blank">
                <ExternalLink aria-hidden />
                See what a lender sees
              </ButtonLink>
              <ShareLink
                link={one.checkUrl}
                name="this statement's check page"
                words={`Check the business statement of ${one.business} with Omari: `}
              />
            </>
          }
          facts={[
            ["Number", statementNumber(one.number)],
            ["Branches", one.covers ?? "All branches"],
            ["Made", when(one.issuedAt)],
            ["By", one.issuedBy],
            [
              "Business",
              one.verified ? "Checked by Omari" : "Not yet checked by Omari",
            ],
          ]}
          note="Whoever has the number can see these totals, and nothing about your customers. The PDF has your customers' names in it, never their numbers."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {[true, false].map((verified) => (
              <Part key={String(verified)} title={proofWord(verified)}>
                <p className="type-figure tabular-nums [overflow-wrap:anywhere]">
                  {cedis(
                    (verified ? received.confirmed : received.recorded).amount,
                  )}
                </p>
                <Sums
                  rows={received.ways
                    .filter((way) => way.verified === verified)
                    .map((way) => row(way.how, way))}
                />
              </Part>
            ))}
          </div>
          <p className="type-help max-w-prose">
            {STATEMENT_WORDS.received.note} The two are never added together.
          </p>
          <Part title="Everything else">
            <Sums
              rows={[
                row("Purchases", purchases),
                ...(purchases.unpriced > 0
                  ? [
                      [
                        "Deliveries with a cost not written down",
                        purchases.unpriced,
                        null,
                      ] as const,
                    ]
                  : []),
                row("Sales", sales),
                ["Of that, sold on credit", null, sales.onCredit],
                row("Payments that failed", failed),
                row("Returns", returns),
                row("Expenses", expenses),
                ...(credit
                  ? ([
                      ["Credit paid back", null, credit.paidBack],
                      ["Owed by customers at the end", null, credit.owed],
                    ] as const)
                  : []),
              ]}
            />
          </Part>
        </RecordPage>
      ) : null}
      {taking && one ? (
        <Confirm
          title={
            taking === "PDF"
              ? "Download the statement?"
              : "Download it for Excel?"
          }
          confirmLabel="Download"
          onClose={() => {
            setTaking(undefined);
          }}
          onConfirm={() => file.take(taking)}
        >
          {`It holds your business's records for ${daysWord(one)}, with customers' names. Once it leaves Omari, who sees it is yours to look after. That you took it is kept in the audit trail.`}
        </Confirm>
      ) : null}
    </section>
  );
}

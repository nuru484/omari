"use client";

import {
  type ConsoleSession,
  SMS_PROVIDER_WORDS,
  SMS_PROVIDERS,
  type SmsAccountRow,
  type SmsOverview,
  type SmsProviderName,
  type SmsRoute,
  type SmsUsageRow,
} from "@omari/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import { FigureRow } from "@/components/business/detail";
import { ListState } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { EditActions, EditPart, saved } from "@/components/edit-part";
import {
  FiguresSkeleton,
  ListSkeleton,
  Loading,
  PanelSkeleton,
  TableSkeleton,
} from "@/components/skeletons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useChangeSmsRouteMutation,
  useSmsOverviewQuery,
  useSmsUsageQuery,
} from "@/redux/console-api";

const count = (n: number) => n.toLocaleString("en-GH");
const PAGE = 20;

const monthWord = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GH", {
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  });

/** One provider: which it is, what it does for Omari, and what is left in it. */
function Account({ account }: { account: SmsAccountRow }) {
  const { balance, configured, problem, provider, role, sent } = account;
  const left =
    balance?.texts === null || balance?.texts === undefined
      ? (balance?.cash ?? null)
      : `${count(balance.texts)} texts`;
  return (
    <li className="panel grid content-start gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-body font-semibold">
          {SMS_PROVIDER_WORDS[provider]}
        </h3>
        {role === "PRIMARY" ? (
          <Badge variant="success">Sending</Badge>
        ) : role === "BACKUP" ? (
          <Badge variant="outline">Backup</Badge>
        ) : configured ? (
          <Badge variant="secondary">Ready</Badge>
        ) : (
          <Badge variant="secondary">Not connected</Badge>
        )}
      </div>
      <div className="grid gap-0.5">
        <p className="type-help">Left in the account</p>
        <p className="text-2xl font-semibold tabular-nums [overflow-wrap:anywhere]">
          {left ?? (configured ? "Not known" : "None")}
        </p>
        {balance?.texts !== null && balance?.cash ? (
          <p className="type-help">and {balance.cash} in cash</p>
        ) : null}
      </div>
      <p className="type-help [overflow-wrap:anywhere]">
        {problem ??
          (configured
            ? provider === "hubtel"
              ? "Hubtel does not share its balance. See it on their dashboard."
              : `${count(sent)} sent for Omari this month.`
            : "Its keys are not set on the server yet.")}
      </p>
    </li>
  );
}

function RouteForm({
  accounts,
  onDone,
}: {
  accounts: readonly SmsAccountRow[];
  onDone: () => void;
}) {
  const id = useId();
  const [change, state] = useChangeSmsRouteMutation();
  const held = (role: SmsAccountRow["role"]) =>
    accounts.find((account) => account.role === role)?.provider;
  const ready = SMS_PROVIDERS.filter((provider) =>
    accounts.some((one) => one.provider === provider && one.configured),
  );
  const [route, setRoute] = useState<SmsRoute>({
    backup: held("BACKUP") ?? null,
    primary: held("PRIMARY") ?? ready[0] ?? "frog",
  });
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void change(route).then((result) => {
      if (result.error) return;
      saved(`Texts now go through ${SMS_PROVIDER_WORDS[route.primary]}`);
      onDone();
    });
  };
  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-first`}>Send through</FieldLabel>
          <SelectField
            id={`${id}-first`}
            value={route.primary}
            onChange={(next) => {
              const primary = next as SmsProviderName;
              setRoute({
                backup: route.backup === primary ? null : route.backup,
                primary,
              });
            }}
          >
            {ready.map((provider) => (
              <option key={provider} value={provider}>
                {SMS_PROVIDER_WORDS[provider]}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-second`}>If it fails, use</FieldLabel>
          <SelectField
            id={`${id}-second`}
            value={route.backup ?? ""}
            onChange={(next) => {
              setRoute({
                ...route,
                backup: next === "" ? null : (next as SmsProviderName),
              });
            }}
          >
            <option value="">Nothing</option>
            {ready
              .filter((provider) => provider !== route.primary)
              .map((provider) => (
                <option key={provider} value={provider}>
                  {SMS_PROVIDER_WORDS[provider]}
                </option>
              ))}
          </SelectField>
        </Field>
      </div>
      <EditActions
        busy={state.isLoading}
        error={state.error}
        onCancel={onDone}
      />
    </form>
  );
}

function Overview({
  mayChoose,
  view,
}: {
  mayChoose: boolean;
  view: SmsOverview;
}) {
  const { accounts, logOnly, totals } = view;
  const primary = accounts.find((account) => account.role === "PRIMARY");
  const backup = accounts.find((account) => account.role === "BACKUP");
  const held = accounts.reduce(
    (sum, account) => sum + (account.role ? (account.balance?.texts ?? 0) : 0),
    0,
  );
  const known = typeof primary?.balance?.texts === "number";
  return (
    <>
      {logOnly ? (
        <Alert variant="warning">
          <AlertTitle>No text leaves this server</AlertTitle>
          <AlertDescription>
            It is set to write texts to its log. Set SMS_PROVIDER and a
            provider&apos;s keys on the server to send them.
          </AlertDescription>
        </Alert>
      ) : known && held < totals.outstanding ? (
        <Alert variant="warning">
          <AlertTitle>Top up your SMS account</AlertTitle>
          <AlertDescription>
            Businesses can still send {count(totals.outstanding)} texts, and
            your providers hold {count(held)}.
          </AlertDescription>
        </Alert>
      ) : null}
      <ul className="grid gap-4 @[44rem]/main:grid-cols-3">
        {accounts.map((account) => (
          <Account key={account.provider} account={account} />
        ))}
      </ul>
      {logOnly ? null : (
        <EditPart
          title="Which provider sends"
          help="Omari's own texts, and those of every business without an account of its own."
          action="Change"
          editable={mayChoose}
          view={
            <p className="type-body">
              Through{" "}
              <strong>
                {primary ? SMS_PROVIDER_WORDS[primary.provider] : "nobody"}
              </strong>
              {backup
                ? `, and ${SMS_PROVIDER_WORDS[backup.provider]} if it fails.`
                : ", with nothing behind it if it fails."}
            </p>
          }
        >
          {(done) => <RouteForm accounts={accounts} onDone={done} />}
        </EditPart>
      )}
      <section className="grid gap-3">
        <h2 className="type-section-title">{monthWord(view.month)}</h2>
        <FigureRow
          items={[
            { label: "Used by businesses", value: count(totals.used) },
            { label: "Bought by them", value: count(totals.bought) },
            { label: "They can still send", value: count(totals.outstanding) },
            { label: "Paid to Omari", value: money(totals.paid) },
            {
              label: "Through their own accounts",
              value: count(totals.ownSent),
            },
          ]}
        />
      </section>
    </>
  );
}

const COLUMNS = [
  "Business",
  "Plan's texts",
  "Bought",
  "Used",
  "Left",
  "Paid",
] as const;

const planTexts = (row: SmsUsageRow) =>
  row.allowance === 0
    ? "None"
    : `${count(row.allowance - row.allowanceLeft)} of ${count(row.allowance)}`;
/** Whose account and name a business's texts go under. */
const under = (row: SmsUsageRow) =>
  [
    row.plan,
    row.senderName ? `sends as ${row.senderName}` : null,
    row.own
      ? `own ${SMS_PROVIDER_WORDS[row.own]} account, ${count(row.ownSent)} sent`
      : null,
  ]
    .filter(Boolean)
    .join(", ");

/** Every business's texts this month, the heaviest users first. */
function Usage() {
  const [page, setPage] = useState(1);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const found = useSmsUsageQuery({ page, ...(search ? { search } : {}) });
  const view = found.data;
  const last = Math.max(1, Math.ceil((view?.total ?? 0) / PAGE));
  const name = (row: SmsUsageRow) => (
    <Link
      href={`/console/businesses/${row.businessId}`}
      title={row.businessName}
      className="line-clamp-1 font-medium whitespace-normal underline-offset-4 hover:underline [overflow-wrap:anywhere]"
    >
      {row.businessName}
    </Link>
  );
  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="type-section-title">By business</h2>
        <form
          role="search"
          className="flex w-full gap-2 sm:w-auto"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setSearch(typed.trim());
          }}
        >
          <Input
            aria-label="Find a business"
            placeholder="Find a business"
            value={typed}
            maxLength={120}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />
          <Button type="submit" variant="outline">
            Find
          </Button>
        </form>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <TableSkeleton columns={COLUMNS} right={COLUMNS.slice(1)} rows={6} />
        }
        empty={
          view?.rows.length === 0 ? "No business matches that name." : undefined
        }
      />
      {view && view.rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {view.rows.map((row) => (
              <li key={row.businessId} className="list-line grid gap-2">
                <div className="grid gap-0.5">
                  {name(row)}
                  <p className="type-help [overflow-wrap:anywhere]">
                    {under(row)}
                  </p>
                </div>
                <dl className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ["Used", count(row.used)],
                      ["Bought", count(row.bought)],
                      ["Left", count(row.balance)],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label}>
                      <dt className="type-help">{label}</dt>
                      <dd className="type-body font-semibold tabular-nums">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                {COLUMNS.map((column) => (
                  <TableHead
                    key={column}
                    className={column === "Business" ? "" : "text-right"}
                  >
                    {column}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.rows.map((row) => (
                <TableRow key={row.businessId}>
                  <TableCell className="max-w-[40%]">
                    {name(row)}
                    <p
                      title={under(row)}
                      className="type-help line-clamp-1 whitespace-normal [overflow-wrap:anywhere]"
                    >
                      {under(row)}
                    </p>
                  </TableCell>
                  {[
                    planTexts(row),
                    count(row.bought),
                    count(row.used),
                    count(row.balance),
                    money(row.paid),
                  ].map((value, at) => (
                    <TableCell
                      key={at}
                      className="text-right whitespace-nowrap tabular-nums"
                    >
                      {value}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {last > 1 ? (
            <nav aria-label="Pages" className="flex items-center gap-3">
              <Button
                variant="outline"
                size="icon"
                aria-label="The page before"
                disabled={page === 1 || found.isFetching}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                <ChevronLeft aria-hidden />
              </Button>
              <p className="type-help">
                Page {page} of {last}
              </p>
              <Button
                variant="outline"
                size="icon"
                aria-label="The page after"
                disabled={page >= last || found.isFetching}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                <ChevronRight aria-hidden />
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/**
 * Texts, as Omari sees them: what its accounts at the providers hold, which
 * one sends, and what each business was given, bought and used this month.
 */
export function SmsUsage({ session }: { session: ConsoleSession }) {
  const found = useSmsOverviewQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  return (
    <div className="grid gap-6">
      <h1 className="sr-only">SMS credit and usage</h1>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <Loading className="gap-6">
            <div className="grid gap-4 @[44rem]/main:grid-cols-3">
              {SMS_PROVIDERS.map((provider) => (
                <PanelSkeleton key={provider}>
                  <ListSkeleton bare rows={1} lines={3} />
                </PanelSkeleton>
              ))}
            </div>
            <FiguresSkeleton count={5} />
          </Loading>
        }
      />
      {found.data ? (
        <Overview
          view={found.data}
          mayChoose={session.operator.permissions.includes("settings.manage")}
        />
      ) : null}
      <Usage />
    </div>
  );
}

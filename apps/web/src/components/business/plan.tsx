"use client";

import type {
  InvoiceView,
  MembershipView,
  SubscriptionView,
} from "@omari/core";

import {
  FactsSkeleton,
  ListSkeleton,
  Loading,
  PanelSkeleton,
} from "@/components/skeletons";
import { ListState, when } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { useSubscriptionQuery } from "@/redux/business-api";

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "18 Nov 2026", in the reader's own time. */
const day = (iso: string) => {
  const at = new Date(iso);
  return `${String(at.getDate())} ${MONTHS[at.getMonth()] ?? ""} ${String(at.getFullYear())}`;
};

const count = (n: number) => n.toLocaleString("en-GH");

const upTo = (n: null | number, one: string, many: string) =>
  n === null
    ? `Any number of ${many}`
    : `Up to ${count(n)} ${n === 1 ? one : many}`;

const STATE: Record<
  InvoiceView["state"],
  [string, "secondary" | "success" | "warning"]
> = {
  CANCELLED: ["Not owed", "secondary"],
  EXPIRED: ["Lapsed", "secondary"],
  OPEN: ["To pay", "warning"],
  PAID: ["Paid", "success"],
};

/** Where paying stands, said first, with what to do about it. */
function Standing({ view }: { view: SubscriptionView }) {
  const { paidThrough, status, suspendsAt } = view;
  if (status === "CANCELLED")
    return (
      <Alert>
        <AlertTitle>This business is closed</AlertTitle>
        <AlertDescription>Nothing more is owed to Omari.</AlertDescription>
      </Alert>
    );
  if (!paidThrough)
    return (
      <Alert variant="information">
        <AlertTitle>
          Your free trial starts when Omari approves the business
        </AlertTitle>
      </Alert>
    );
  if (status === "SUSPENDED")
    return (
      <Alert variant="destructive">
        <AlertTitle>Mobile money and messages to customers are off</AlertTitle>
        <AlertDescription>
          The plan was not paid. Cash sales, credit and all your records keep
          working. Pay the invoice below and they come back at once.
        </AlertDescription>
      </Alert>
    );
  if (status === "PAST_DUE")
    return (
      <Alert variant="warning">
        <AlertTitle>
          {suspendsAt
            ? `Pay by ${day(suspendsAt)} to keep mobile money and messages to customers`
            : "Pay to keep mobile money and messages to customers"}
        </AlertTitle>
        <AlertDescription>
          Your plan&apos;s paid time ended on {day(paidThrough)}. Everything
          works until then.
        </AlertDescription>
      </Alert>
    );
  return (
    <Alert variant="success">
      <AlertTitle>
        {status === "TRIAL"
          ? `Free trial until ${day(paidThrough)}`
          : `Paid until ${day(paidThrough)}`}
      </AlertTitle>
      {view.plan.price === "0" ? null : (
        <AlertDescription>
          The next month&apos;s invoice comes by text a week before, and shows
          here.
        </AlertDescription>
      )}
    </Alert>
  );
}

/**
 * What the business pays Omari each month and what it may have (design
 * 7.25, UI-SPEC item 246): the plan, where paying stands and the invoices.
 * Paid on the web only, on Omari's own payment page (A7).
 */
export function PlanAndBilling({ me }: { me: MembershipView }) {
  const found = useSubscriptionQuery(me.businessId);
  const view = found.data;
  const open = view?.invoices.find((invoice) => invoice.state === "OPEN");
  const facts: [string, string][] = view
    ? [
        [
          "Branches",
          upTo(view.plan.maxBranches, "open branch", "open branches"),
        ],
        ["Staff besides you", upTo(view.plan.maxStaff, "person", "people")],
        ["Phones", upTo(view.plan.maxDevices, "phone", "phones")],
        [
          "Texts to customers",
          view.plan.smsAllowance === 0
            ? "None included"
            : `${count(view.plan.smsAllowance)} each month`,
        ],
        [
          "Omari's fee on mobile money",
          `${(view.plan.feeBasisPoints / 100).toLocaleString("en-GH", { maximumFractionDigits: 2 })}% of each payment`,
        ],
      ]
    : [];
  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Plan and billing</h1>
        <p className="type-help max-w-prose">
          What your business pays Omari each month, and what it may have. You
          pay here on the web, by mobile money.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <Loading>
            <PanelSkeleton>
              <FactsSkeleton rows={5} />
            </PanelSkeleton>
            <PanelSkeleton>
              <ListSkeleton bare rows={3} end="badge" />
            </PanelSkeleton>
          </Loading>
        }
      />
      {view ? (
        <>
          <div className="grid gap-4">
            <Standing view={view} />
            {open ? (
              <div className="grid gap-3 panel sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="grid min-w-0 gap-1">
                  <p className="type-body font-semibold">
                    {money(open.amount)} to pay
                  </p>
                  <p className="type-help [overflow-wrap:anywhere]">
                    Invoice {open.number}, one month of {open.plan}
                  </p>
                </div>
                <ButtonLink href={open.payPath} prefetch={false}>
                  Pay {money(open.amount)}
                </ButtonLink>
              </div>
            ) : null}
          </div>

          <section className="panel grid gap-4">
            <div className="grid gap-1">
              <h2 className="type-section-title [overflow-wrap:anywhere]">
                {view.plan.name}
              </h2>
              <p className="type-body">
                {view.plan.price === "0"
                  ? "Free"
                  : `${money(view.plan.price)} a month`}
              </p>
            </div>
            <dl className="grid gap-3 min-[480px]:grid-cols-2">
              {facts.map(([label, value]) => (
                <div key={label} className="grid gap-0.5">
                  <dt className="type-help">{label}</dt>
                  <dd className="type-body">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="type-help max-w-prose">
              To change plan, contact Omari. Above a limit, you keep what you
              have and cannot add more.
            </p>
          </section>

          <section className="panel grid gap-4">
            <h2 className="type-section-title">Invoices</h2>
            {view.invoices.length === 0 ? (
              <p className="type-help">
                No invoice yet. The first comes a week before the trial ends.
              </p>
            ) : (
              <ul className="grid">
                {view.invoices.map((invoice) => {
                  const [word, tone] = STATE[invoice.state];
                  return (
                    <li key={invoice.id} className="list-line grid gap-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="type-body min-w-0 font-semibold">
                          {invoice.number}
                        </p>
                        <p className="type-body flex-none font-semibold">
                          {money(invoice.amount)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <p className="type-help min-w-0 [overflow-wrap:anywhere]">
                          {invoice.plan}, raised {when(invoice.createdAt)}
                          {invoice.paidAt
                            ? `, paid ${when(invoice.paidAt)}`
                            : ""}
                        </p>
                        <Badge variant={tone}>{word}</Badge>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

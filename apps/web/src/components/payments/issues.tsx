"use client";

import { PageBody } from "@/components/page-skeletons";
import { usePageSize } from "@/hooks/use-page-size";
import {
  can,
  issueWords,
  type LateChoice,
  type MembershipView,
  type PaymentIssueView,
  resolutionWord,
} from "@omari/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useId, useState } from "react";

import { CircleCheck, TriangleAlert } from "lucide-react";
import { AttentionTabs } from "@/components/business/attention-tabs";
import { BackTo, Part, RecordPage } from "@/components/business/detail";
import { ButtonLink } from "@/components/ui/button";
import {
  type CallError,
  ChangeError,
  Confirm,
  ListState,
  Pager,
  when,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { SelectField } from "@/components/ui/select-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  useChooseLateMutation,
  useIssueQuery,
  useIssuesQuery,
} from "@/redux/payments-api";

/** Whose move it is, in the business's own terms. */
const standing = (issue: PaymentIssueView) =>
  issue.status === "RESOLVED" ? (
    <Badge variant="secondary">Closed</Badge>
  ) : issue.owner === "MERCHANT" ? (
    <Badge variant="warning">You decide</Badge>
  ) : (
    <Badge variant="info">Omari is checking</Badge>
  );

/** The amount, the sale and who paid, with the number kept on one line. */
function About({ issue }: { issue: PaymentIssueView }) {
  const parts = [
    issue.amount ? money(issue.amount) : null,
    issue.sale ? `sale ${issue.sale.number}` : null,
  ].filter(Boolean);
  if (parts.length === 0 && !issue.payer) return null;
  return (
    <>
      {parts.join(", ")}
      {issue.payer ? (
        <>
          {parts.length > 0 ? ", " : ""}from{" "}
          <span className="whitespace-nowrap">{issue.payer}</span>
        </>
      ) : null}
    </>
  );
}

const hasAbout = (issue: PaymentIssueView) =>
  Boolean(issue.amount ?? issue.sale ?? issue.payer);

/**
 * UI-SPEC 4.4 item 149: payments that did not end the way a payment
 * should, in plain words. Most are Omari's to see to and are here so the
 * business knows; a payment that came late is the business's to decide.
 */
export function PaymentIssues({ me }: { me: MembershipView }) {
  const businessId = me.businessId;
  const [status, setStatus] = useState<"OPEN" | "RESOLVED">("OPEN");
  const [after, setAfter] = useState<string>();
  const limit = usePageSize();
  const issues = useIssuesQuery({
    businessId,
    status,
    ...(after ? { after } : {}),
    limit,
  });
  const rows = issues.data?.issues ?? [];
  const selectId = useId();
  return (
    <>
      <AttentionTabs me={me} at="issues" />
      <section className="grid gap-4">
        <div className="grid gap-1">
          <h1 className="sr-only">Needs attention</h1>
          <p className="type-help max-w-prose">
            Mobile money payments that need a person to look at them. Omari sees
            to most of them and tells you here. A payment that came after its
            sale ran out of time is yours to decide.
          </p>
        </div>
        <Field className="list-filters">
          <FieldLabel htmlFor={selectId}>Show</FieldLabel>
          <SelectField
            id={selectId}
            value={status}
            onChange={(next) => {
              setStatus(next === "RESOLVED" ? "RESOLVED" : "OPEN");
              setAfter(undefined);
            }}
          >
            <option value="OPEN">Open</option>
            <option value="RESOLVED">Closed</option>
          </SelectField>
        </Field>
        <ListState
          error={issues.error}
          loading={issues.isLoading}
          onRetry={() => void issues.refetch()}
          empty={
            issues.data && rows.length === 0
              ? status === "OPEN"
                ? "Nothing needs looking at. Every mobile money payment ended as it should."
                : "No closed problems yet."
              : undefined
          }
          skeleton={<PageBody of="issues" />}
        />
        {rows.length > 0 ? (
          <ul className="grid gap-3 sm:max-w-2xl">
            {rows.map((issue) => (
              <li key={issue.id} className="list-line grid gap-1">
                <Link
                  href={`/app/b/${businessId}/issues/${issue.id}`}
                  className="type-body w-fit font-semibold underline underline-offset-4"
                >
                  {issueWords(issue.kind).title}
                </Link>
                {hasAbout(issue) ? (
                  <p className="type-body [overflow-wrap:anywhere]">
                    <About issue={issue} />
                  </p>
                ) : null}
                <p className="type-help">
                  {issue.status === "RESOLVED" && issue.resolution
                    ? `${resolutionWord(issue.resolution)}, ${when(issue.resolvedAt)}`
                    : `Since ${when(issue.createdAt)}`}
                </p>
                <div>{standing(issue)}</div>
              </li>
            ))}
          </ul>
        ) : null}
        <Pager
          shown={issues.data?.issues.length ?? 0}
          after={after}
          busy={issues.isFetching}
          next={issues.data?.next}
          onPage={setAfter}
          words={{ first: "First problems", more: "More problems" }}
        />
      </section>
    </>
  );
}

/** How the money went back, for a late payment the business refunds. */
function RefundForm({
  amount,
  busy,
  onCancel,
  onRecord,
}: {
  amount: string;
  busy: boolean;
  onCancel: () => void;
  onRecord: (choice: LateChoice) => void;
}) {
  const id = useId();
  const [method, setMethod] = useState<"CASH" | "MOMO">("CASH");
  const [note, setNote] = useState("");
  return (
    <form
      className="grid gap-4 sm:max-w-md"
      onSubmit={(event) => {
        event.preventDefault();
        onRecord({
          choice: "REFUND",
          method,
          ...(note.trim() ? { note: note.trim() } : {}),
        });
      }}
    >
      <Field>
        <FieldLabel htmlFor={`${id}-method`}>
          How did you give the {amount} back?
        </FieldLabel>
        <SelectField
          id={`${id}-method`}
          value={method}
          onChange={(next) => {
            setMethod(next === "MOMO" ? "MOMO" : "CASH");
          }}
        >
          <option value="CASH">Cash</option>
          <option value="MOMO">Mobile money from my own wallet</option>
        </SelectField>
        <FieldDescription>
          Give the money back first, then record it here. Omari does not send it
          for you.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-note`}>Note (optional)</FieldLabel>
        <Input
          placeholder="Customer was charged twice"
          id={`${id}-note`}
          value={note}
          maxLength={300}
          autoComplete="off"
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </Field>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" disabled={busy}>
          {busy ? "Recording" : "Record the refund"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * One issue in plain words, and for a payment that came late, the choice
 * (UI-SPEC items 131, 132, 149): take it as payment for the sale, or
 * record that the money went back to the customer. Made once.
 */
export function PaymentIssueRecord({ me }: { me: MembershipView }) {
  const businessId = me.businessId;
  const { issueId } = useParams<{ issueId: string }>();
  const found = useIssueQuery({ businessId, issueId });
  const [choose, choosing] = useChooseLateMutation();
  const [step, setStep] = useState<"complete" | "refund" | null>(null);
  const issue = found.data;
  const decides =
    issue?.kind === "LATE_SUCCESS" &&
    issue.status === "OPEN" &&
    can(me, "sale.approve_override");
  const amount = issue?.amount ? money(issue.amount) : "the money";

  return (
    <section className="grid gap-5">
      <BackTo href={`/app/b/${businessId}/issues`} />
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<PageBody of="issues/:id" />}
      />
      {issue ? (
        <RecordPage
          icon={issue.status === "RESOLVED" ? CircleCheck : TriangleAlert}
          title={issueWords(issue.kind).title}
          badge={standing(issue)}
          subtitle={hasAbout(issue) ? <About issue={issue} /> : undefined}
          actions={
            issue.sale ? (
              <ButtonLink
                variant="outline"
                href={`/app/b/${businessId}/sales/${issue.sale.id}`}
              >
                Open the sale
              </ButtonLink>
            ) : null
          }
          facts={[
            ["Since", when(issue.createdAt)],
            [
              "What was done",
              issue.status === "RESOLVED" && issue.resolution
                ? resolutionWord(issue.resolution)
                : null,
            ],
            ["Settled", when(issue.resolvedAt)],
          ]}
        >
          <Part title="What happened">
            <p className="type-body max-w-prose">
              {issueWords(issue.kind).means}
            </p>
          </Part>

          {issue.kind === "LATE_SUCCESS" && issue.status === "OPEN" ? (
            <Part title="What do you want to do?">
              {!decides ? (
                <p className="type-help max-w-prose">
                  A manager or the owner decides this.
                </p>
              ) : step === "refund" ? (
                <>
                  <ChangeError error={choosing.error} />
                  <RefundForm
                    amount={amount}
                    busy={choosing.isLoading}
                    onCancel={() => {
                      setStep(null);
                    }}
                    onRecord={(choice) => {
                      void choose({ businessId, choice, issueId }).then(
                        (result) => {
                          if (!result.error) setStep(null);
                        },
                      );
                    }}
                  />
                </>
              ) : (
                <div className="grid max-w-prose gap-4">
                  <div className="grid gap-2">
                    <p className="type-body">
                      <span className="font-semibold">
                        If the customer got their goods,
                      </span>{" "}
                      take the payment for the sale. The sale completes now and
                      its goods leave your stock.
                    </p>
                    {issue.canComplete ? (
                      <Button
                        className="w-full sm:w-fit"
                        onClick={() => {
                          setStep("complete");
                        }}
                      >
                        Take it as payment for the sale
                      </Button>
                    ) : (
                      <p className="type-help">
                        This sale cannot be completed now: part of it was paid
                        at the counter and given back when it ran out of time.
                        Give the mobile money back, or make a new sale for the
                        customer.
                      </p>
                    )}
                  </div>
                  <div className="grid gap-2">
                    <p className="type-body">
                      <span className="font-semibold">
                        If the customer left without them,
                      </span>{" "}
                      give the {amount} back yourself and record it. The sale
                      stays as it ended.
                    </p>
                    <Button
                      variant="outline"
                      className="w-full sm:w-fit"
                      onClick={() => {
                        setStep("refund");
                      }}
                    >
                      I gave the money back
                    </Button>
                  </div>
                </div>
              )}
            </Part>
          ) : null}
        </RecordPage>
      ) : null}
      {step === "complete" && issue ? (
        <Confirm
          title={`Take ${amount} as payment for sale ${issue.sale?.number ?? ""}?`}
          confirmLabel="Complete the sale"
          onClose={() => {
            setStep(null);
          }}
          onConfirm={async (): Promise<CallError> =>
            (
              await choose({
                businessId,
                choice: { choice: "COMPLETE" },
                issueId,
              })
            ).error
          }
        >
          The sale completes now and its goods leave your stock. Do this only if
          the customer has their goods. It cannot be undone.
        </Confirm>
      ) : null}
    </section>
  );
}

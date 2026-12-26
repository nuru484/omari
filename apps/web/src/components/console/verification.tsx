"use client";

import {
  digitalAddressPlace,
  type DocumentKind,
  localPhone,
  mapLink,
  ONBOARDING_STEPS,
  type OnboardingStep,
  type VerificationCheckKind,
} from "@omari/core";
import { RecordSkeleton, TableSkeleton } from "@/components/skeletons";
import { BackTo, Part, RecordPage } from "@/components/business/detail";
import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type SubmitEvent, useId, useState } from "react";

import {
  type CallError,
  ChangeError,
  Confirm,
  ListState,
} from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  type CaseView,
  useAddCheckMutation,
  useDecideMutation,
  useQueueQuery,
  useRevealCardMutation,
  useVerificationCaseQuery,
} from "@/redux/console-api";

import {
  age,
  categoryWord,
  ReasonDialog,
  statusVariant,
  statusWord,
  when,
} from "./shared";

/** Which district and region a digital address is in, as a sentence, or nothing. */
const addressPlace = (address: null | string): string => {
  const where = digitalAddressPlace(address ?? "");
  return where
    ? `The address is in ${[where.district, where.region].filter(Boolean).join(", ")}. `
    : "";
};

const registrationWord = (registration: string) =>
  registration === "REGISTERED" ? "Registered" : "Not registered";

/** UI-SPEC 4.1 item 45: what waits for a decision, oldest first, with its age. */
export function VerificationQueue() {
  const queue = useQueueQuery();
  const rows = queue.data?.queue ?? [];
  const more = queue.data?.more ?? false;
  const oldest = rows[0];
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Verification</h1>
        {oldest ? (
          <p className="type-help">
            {more
              ? `The ${String(rows.length)} that have waited longest; more appear as these are decided.`
              : `${String(rows.length)} waiting.`}{" "}
            The oldest has waited {age(oldest.submittedAt)}.
          </p>
        ) : null}
      </div>
      <ListState
        error={queue.error}
        loading={queue.isLoading}
        onRetry={() => void queue.refetch()}
        empty={
          queue.data && rows.length === 0
            ? "Nothing is waiting. New applications appear here as they are sent."
            : undefined
        }
        skeleton={
          <TableSkeleton
            columns={["Business", "Sells", "Registered", "Status", "Waiting"]}
            end="badge"
          />
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 md:hidden">
            {rows.map((row) => (
              <li key={row.businessId} className="list-line grid gap-2">
                <Link
                  href={`/console/verification/${row.businessId}`}
                  className="type-body font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                >
                  {row.name}
                </Link>
                <p className="type-help">
                  {categoryWord(row.category)}.{" "}
                  {registrationWord(row.registration)}
                </p>
                <div className="flex flex-wrap gap-1">
                  <Badge variant={statusVariant(row.status)}>
                    {statusWord(row.status)}
                  </Badge>
                  {row.submissions > 1 ? (
                    <Badge variant="secondary">Sent again</Badge>
                  ) : null}
                </div>
                <p className="type-help">Waiting {age(row.submittedAt)}</p>
              </li>
            ))}
          </ul>
          <Table className="hidden md:table">
            <TableHeader>
              <TableRow>
                <TableHead>Business</TableHead>
                <TableHead>Sells</TableHead>
                <TableHead>Registered</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Waiting</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.businessId}>
                  <TableCell className="max-w-[40%]">
                    <Link
                      href={`/console/verification/${row.businessId}`}
                      title={row.name}
                      className="line-clamp-1 min-w-0 font-medium whitespace-normal underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                    >
                      {row.name}
                    </Link>
                  </TableCell>
                  <TableCell>{categoryWord(row.category)}</TableCell>
                  <TableCell>{registrationWord(row.registration)}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={statusVariant(row.status)}>
                        {statusWord(row.status)}
                      </Badge>
                      {row.submissions > 1 ? (
                        <Badge variant="secondary">Sent again</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {age(row.submittedAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
    </section>
  );
}

const DOCUMENT_WORDS: Record<DocumentKind, string> = {
  CERTIFICATE: "Registration certificate",
  GHANA_CARD_BACK: "Ghana Card, back",
  GHANA_CARD_FRONT: "Ghana Card, front",
  SELFIE: "Selfie",
  TRADING_PLACE: "Where they trade",
};

const CHECKS: { kind: VerificationCheckKind; label: string }[] = [
  {
    kind: "GHANA_CARD_READABLE",
    label: "The Ghana Card is readable, both sides",
  },
  { kind: "SELFIE_MATCHES_CARD", label: "The selfie matches the card's photo" },
  { kind: "NAME_MATCHES_WALLET", label: "The wallet's name matches the card" },
  { kind: "BUSINESS_DOCUMENT_VALID", label: "The business document is valid" },
  { kind: "TRADING_PLACE_PLAUSIBLE", label: "The trading place looks real" },
];
const checkLabel = (kind: string) =>
  CHECKS.find((check) => check.kind === kind)?.label ??
  (kind === "WALLET_OTP"
    ? "The code texted to the wallet came back"
    : kind === "WALLET_NAME"
      ? "The network's name for the wallet"
      : kind === "OWNER_OTHER_BUSINESSES"
        ? "The owner owns no other business on Omari"
        : kind);

const STEP_WORDS: Record<OnboardingStep, string> = {
  BRANCH: "First branch",
  DETAILS: "Business details",
  DOCUMENTS: "Business documents",
  GHANA_CARD: "Ghana Card",
  SELFIE: "Selfie",
};

/**
 * One document, shown from the API each time it is opened, so each view is
 * audited (design 6.12). A photo can be turned and enlarged; a PDF opens in
 * the browser's own viewer.
 */
function DocumentViewer({
  businessId,
  document,
  onClose,
}: {
  businessId: string;
  document: CaseView["documents"][number];
  onClose: () => void;
}) {
  const [turns, setTurns] = useState(0);
  const [large, setLarge] = useState(false);
  const src = `/api/v1/console/verification/${businessId}/documents/${document.id}`;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{DOCUMENT_WORDS[document.kind]}</DialogTitle>
          <DialogDescription>
            Sent {when(document.uploadedAt)}.{" "}
            {document.current ? "On file now." : "Replaced since."} This view is
            recorded.
          </DialogDescription>
        </DialogHeader>
        {document.contentType === "application/pdf" ? (
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            className="type-body font-medium underline-offset-4 hover:underline"
          >
            Open the PDF in a new tab
          </a>
        ) : (
          <>
            <div className="max-h-[60dvh] overflow-auto rounded-control border bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element -- a private, audited file: never cached or optimised */}
              <img
                src={src}
                alt={DOCUMENT_WORDS[document.kind]}
                className="mx-auto block"
                style={{
                  maxWidth: large ? "none" : "100%",
                  transform: `rotate(${String(turns * 90)}deg)`,
                  width: large ? "200%" : undefined,
                }}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setTurns((now) => (now + 1) % 4);
                }}
              >
                Turn
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setLarge((now) => !now);
                }}
              >
                {large ? "Fit" : "Enlarge"}
              </Button>
            </div>
          </>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** UI-SPEC 4.1 item 47: what is missing, in the words the merchant will read, and which steps reopen. */
function RequestInformation({
  businessId,
  onClose,
}: {
  businessId: string;
  onClose: () => void;
}) {
  const id = useId();
  const [decide, state] = useDecideMutation();
  const [message, setMessage] = useState("");
  const [steps, setSteps] = useState<OnboardingStep[]>([]);
  const [problem, setProblem] = useState<string>();

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (message.trim().length < 5 || steps.length === 0) {
      setProblem("Say what is needed, and choose at least one step to reopen.");
      return;
    }
    setProblem(undefined);
    void decide({
      businessId,
      kind: "request-information",
      message: message.trim(),
      steps,
    }).then((result) => {
      if (!result.error) onClose();
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Ask for more information</DialogTitle>
            <DialogDescription>
              The owner reads your message in the app, and can change only the
              steps you reopen.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field>
            <FieldLabel htmlFor={`${id}-message`}>
              Message to the owner
            </FieldLabel>
            <Textarea
              id={`${id}-message`}
              value={message}
              rows={3}
              maxLength={500}
              placeholder="The selfie is too dark. Take it again in daylight."
              onChange={(event) => {
                setMessage(event.target.value);
              }}
            />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="type-field-label mb-2">Steps to reopen</legend>
            {ONBOARDING_STEPS.map((step) => (
              <div key={step} className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-${step}`}
                  checked={steps.includes(step)}
                  onCheckedChange={(on) => {
                    setSteps((now) =>
                      on ? [...now, step] : now.filter((kept) => kept !== step),
                    );
                  }}
                />
                <Label htmlFor={`${id}-${step}`}>{STEP_WORDS[step]}</Label>
              </div>
            ))}
          </fieldset>
          {problem ? <FieldError>{problem}</FieldError> : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Sending" : "Send to the owner"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Action =
  | { document: CaseView["documents"][number]; kind: "document" }
  | { kind: "approve" | "more" | "reject" };

/**
 * UI-SPEC 4.1 item 46: one application. Details beside its documents, the
 * checklist, every earlier submission's files, and the decision.
 */
export function VerificationCase() {
  const { businessId } = useParams<{ businessId: string }>();
  const found = useVerificationCaseQuery(businessId);
  const [decide, deciding] = useDecideMutation();
  const [reveal, revealed] = useRevealCardMutation();
  const [whole, setWhole] = useState(false);
  const [addCheck, adding] = useAddCheckMutation();
  const [action, setAction] = useState<Action | null>(null);
  const close = () => {
    setAction(null);
  };
  const view = found.data;

  if (!view)
    return (
      <section className="grid gap-4">
        <h1 className="type-page-title">Application</h1>
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<RecordSkeleton facts={6} parts={2} />}
        />
      </section>
    );

  const { status } = view.business;
  const failed = (result: { error?: CallError }) => result.error;
  const recorded = new Map(
    view.checks.map((check) => [check.kind, check] as const),
  );

  return (
    <section className="grid gap-4">
      <BackTo href="/console/verification">Back to verification</BackTo>
      <RecordPage
        title={view.business.name}
        badge={
          <>
            <Badge variant={statusVariant(status)}>{statusWord(status)}</Badge>
            {view.submissions > 1 ? (
              <Badge variant="secondary">Sent {view.submissions} times</Badge>
            ) : null}
          </>
        }
        subtitle={
          view.submittedAt
            ? `Sent ${when(view.submittedAt)}, ${age(view.submittedAt)} ago`
            : undefined
        }
        actions={
          <>
            {" "}
            {status === "SUBMITTED" ? (
              <Button
                disabled={deciding.isLoading}
                onClick={() => {
                  void decide({ businessId, kind: "start" });
                }}
              >
                Start review
              </Button>
            ) : null}
            {status === "IN_REVIEW" ? (
              <>
                <Button
                  onClick={() => {
                    setAction({ kind: "approve" });
                  }}
                >
                  Approve
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setAction({ kind: "more" });
                  }}
                >
                  Ask for more
                </Button>
                <Button
                  variant="destructive-outline"
                  onClick={() => {
                    setAction({ kind: "reject" });
                  }}
                >
                  Decline
                </Button>
              </>
            ) : null}
          </>
        }
        facts={[
          ["Sells", <>{categoryWord(view.business.category)}</>],
          ["Registered", <>{registrationWord(view.business.registration)}</>],
          [
            "Merchant code",
            <>
              <span className="type-identifier">
                {view.business.merchantCode}
              </span>
            </>,
          ],
          ["TIN", <>{view.business.tin ?? "None given"}</>],
          [
            "First branch",
            <>
              {view.branch
                ? [
                    view.branch.name,
                    view.branch.location,
                    view.branch.digitalAddress,
                  ]
                    .filter(Boolean)
                    .join(", ")
                : "None given"}
              {view.branch ? (
                <span className="type-help block">
                  {addressPlace(view.branch.digitalAddress)}
                  {view.branch.point ? (
                    <a
                      href={mapLink(view.branch.point)}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-4"
                    >
                      Pinned on the map by the owner
                    </a>
                  ) : (
                    "No spot on the map was given."
                  )}
                </span>
              ) : null}
            </>,
          ],
          [
            "Owner's phone",
            <>{view.ownerPhone ? localPhone(view.ownerPhone) : "Unknown"}</>,
          ],
          [
            "Payout wallet",
            <>
              {view.wallet
                ? `${view.wallet.network} ${localPhone(view.wallet.msisdn)}${view.wallet.confirmed ? ", confirmed by code" : ", not confirmed"}`
                : "None given"}
            </>,
          ],
          [
            "Ghana Card number",
            <span key="card" className="inline-flex items-center gap-1.5">
              <span className="type-identifier">
                {(whole ? revealed.data?.number : undefined) ??
                  view.ghanaCard ??
                  "None given"}
              </span>
              {view.ghanaCard ? (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={
                    whole
                      ? "Hide the Ghana Card number"
                      : "Show the whole Ghana Card number"
                  }
                  disabled={revealed.isLoading}
                  onClick={() => {
                    setWhole(!whole);
                    // Read once: each reading is written to the audit trail.
                    if (!whole && !revealed.data) void reveal(businessId);
                  }}
                >
                  {whole ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                </Button>
              ) : null}
            </span>,
          ],
        ]}
        note={
          view.reviewNote ? (
            <>Last note to the owner: {view.reviewNote}</>
          ) : null
        }
      >
        <ChangeError error={deciding.error ?? revealed.error} />
        <Part title="Documents">
          {view.documents.length === 0 ? (
            <p className="type-help">No document was sent.</p>
          ) : (
            <ul className="grid gap-3">
              {view.documents.map((document) => (
                <li
                  key={document.id}
                  className="list-line flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="type-body font-semibold">
                      {DOCUMENT_WORDS[document.kind]}
                    </p>
                    <p className="type-help">
                      {when(document.uploadedAt)}.{" "}
                      {document.current ? "On file now" : "Replaced since"}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setAction({ document, kind: "document" });
                    }}
                  >
                    View
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Part>
        <Part title="Checklist">
          <ul className="grid gap-3">
            {CHECKS.map((check) => {
              const last = recorded.get(check.kind);
              return (
                <li
                  key={check.kind}
                  className="list-line flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="type-body min-w-0">{check.label}</span>
                    {last ? (
                      <Badge variant={last.passed ? "success" : "destructive"}>
                        {last.passed ? "Passed" : "Failed"}
                      </Badge>
                    ) : (
                      <Badge variant="outline">Not checked</Badge>
                    )}
                  </div>
                  {status === "IN_REVIEW" ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={adding.isLoading}
                        onClick={() => {
                          void addCheck({
                            businessId,
                            check: { kind: check.kind, passed: true },
                          });
                        }}
                      >
                        Passes
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={adding.isLoading}
                        onClick={() => {
                          void addCheck({
                            businessId,
                            check: { kind: check.kind, passed: false },
                          });
                        }}
                      >
                        Fails
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
            {view.checks
              .filter((check) => check.by === null)
              .map((check) => (
                <li
                  key={`${check.kind}-${check.at}`}
                  className="list-line flex flex-wrap items-center justify-between gap-2"
                >
                  <span className="type-body min-w-0 [overflow-wrap:anywhere]">
                    {check.detail ?? checkLabel(check.kind)}
                  </span>
                  <Badge variant={check.passed ? "success" : "warning"}>
                    {check.passed ? "Passed" : "Look at this"}
                  </Badge>
                </li>
              ))}
          </ul>
          <ChangeError error={adding.error} />
        </Part>
      </RecordPage>

      {action?.kind === "document" ? (
        <DocumentViewer
          businessId={businessId}
          document={action.document}
          onClose={close}
        />
      ) : null}
      {action?.kind === "approve" ? (
        <Confirm
          title={`Approve ${view.business.name}?`}
          confirmLabel="Approve"
          onClose={close}
          onConfirm={() => decide({ businessId, kind: "approve" }).then(failed)}
        >
          The business can then set up its phones and start selling. Approve
          only when every check that applies has passed.
        </Confirm>
      ) : null}
      {action?.kind === "more" ? (
        <RequestInformation businessId={businessId} onClose={close} />
      ) : null}
      {action?.kind === "reject" ? (
        <ReasonDialog
          title={`Decline ${view.business.name}?`}
          confirmLabel="Decline"
          destructive
          label="Reason, as the owner will read it"
          onClose={close}
          onConfirm={(reason) =>
            decide({ businessId, kind: "reject", reason }).then(failed)
          }
        >
          This cannot be undone. The owner sees your reason in the app, and must
          apply again to be considered.
        </ReasonDialog>
      ) : null}
    </section>
  );
}

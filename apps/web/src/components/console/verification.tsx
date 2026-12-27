"use client";

import { PageBody } from "@/components/page-skeletons";
import {
  digitalAddressPlace,
  DOCUMENT_KINDS,
  type DocumentKind,
  localPhone,
  mapLink,
  ONBOARDING_STEPS,
  type OnboardingStep,
  type ReviewCheck,
  reviewChecks,
  type VerificationCheckKind,
} from "@omari/core";
import {
  BackTo,
  FactList,
  Part,
  RecordPage,
} from "@/components/business/detail";
import {
  Check,
  Circle,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  X,
} from "lucide-react";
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
import { Button, ButtonLink } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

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
        skeleton={<PageBody of="verification" side="console" />}
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.businessId} className="list-line grid gap-2">
                <Link
                  href={`/console/verification/${row.businessId}`}
                  className="type-body font-medium underline-offset-4 hover:underline line-clamp-2 [overflow-wrap:anywhere]"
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
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead>Business</TableHead>
                <TableHead>Type</TableHead>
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

const CHECK_WORDS: Record<
  VerificationCheckKind,
  { help: string; label: string }
> = {
  BUSINESS_DOCUMENT_VALID: {
    help: "It names this business, and is not out of date.",
    label: "The business document is valid",
  },
  GHANA_CARD_READABLE: {
    help: "Both sides are whole and sharp, and the card is not out of date.",
    label: "The Ghana Card is readable, both sides",
  },
  NAME_MATCHES_WALLET: {
    help: "The card, the owner and the wallet name the same person.",
    label: "The wallet's name matches the card",
  },
  SELFIE_MATCHES_CARD: {
    help: "The same face is in both photos.",
    label: "The selfie matches the card's photo",
  },
  TRADING_PLACE_PLAUSIBLE: {
    help: "It looks like a place where this business sells.",
    label: "The trading place looks real",
  },
};
/** What Omari found out by itself, when it left no words of its own. */
const AUTOMATIC_WORDS: Record<string, string> = {
  OWNER_OTHER_BUSINESSES: "The owner owns no other business on Omari",
  WALLET_NAME: "The network's name for the wallet",
  WALLET_OTP: "The code texted to the wallet came back",
};

const STEP_WORDS: Record<OnboardingStep, string> = {
  BRANCH: "First branch",
  DETAILS: "Business details",
  DOCUMENTS: "Business documents",
  GHANA_CARD: "Ghana Card",
  SELFIE: "Selfie",
};

type CaseDocument = CaseView["documents"][number];

/**
 * One document, read from the API each time it is opened, so each view is
 * audited (design 6.12): nothing here loads a photo before it is asked
 * for. A photo can be turned and enlarged; a PDF opens in the browser.
 */
function DocumentPhoto({
  businessId,
  document,
}: {
  businessId: string;
  document: CaseDocument;
}) {
  const [turns, setTurns] = useState(0);
  const [large, setLarge] = useState(false);
  const src = `/api/v1/console/verification/${businessId}/documents/${document.id}`;
  if (document.contentType === "application/pdf")
    return (
      <div>
        <ButtonLink
          variant="outline"
          href={src}
          target="_blank"
          rel="noreferrer"
        >
          Open the PDF in a new tab
        </ButtonLink>
      </div>
    );
  return (
    <figure className="grid min-w-0 content-start gap-2">
      <div className="grid h-[min(22rem,45dvh)] place-items-center overflow-auto rounded-control border bg-muted">
        {/* eslint-disable-next-line @next/next/no-img-element -- a private, audited file: never cached or optimised */}
        <img
          src={src}
          alt={DOCUMENT_WORDS[document.kind]}
          className={cn(
            "block",
            large ? "w-[200%] max-w-none" : "max-h-full max-w-full",
          )}
          style={{ transform: `rotate(${String(turns * 90)}deg)` }}
        />
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="type-help">{DOCUMENT_WORDS[document.kind]}</span>
        <span className="flex gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setTurns((now) => (now + 1) % 4);
            }}
          >
            Turn
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setLarge((now) => !now);
            }}
          >
            {large ? "Fit" : "Enlarge"}
          </Button>
        </span>
      </figcaption>
    </figure>
  );
}

function DocumentViewer({
  businessId,
  document,
  onClose,
}: {
  businessId: string;
  document: CaseDocument;
  onClose: () => void;
}) {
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
        <DocumentPhoto businessId={businessId} document={document} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One check, with the photos and the words it is made against side by
 * side, so nothing has to be remembered from another window. Answered, it
 * hands over the next one that waits.
 */
function CheckDialog({
  check,
  onClose,
  onNext,
  place,
  view,
}: {
  check: ReviewCheck;
  onClose: () => void;
  onNext: () => void;
  /** Where it stands among the checks, "2 of 4". */
  place: string;
  view: CaseView;
}) {
  const { id: businessId } = view.business;
  const [addCheck, adding] = useAddCheckMutation();
  const photos = check.documents.flatMap(
    (kind) =>
      view.documents.find(
        (document) => document.current && document.kind === kind,
      ) ?? [],
  );
  const answer = (passed: boolean) => {
    void addCheck({ businessId, check: { kind: check.kind, passed } }).then(
      (result) => {
        if (!result.error) onNext();
      },
    );
  };
  const facts: [string, string][] =
    check.kind === "NAME_MATCHES_WALLET"
      ? [
          ["Owner's name, as given", view.ownerName ?? "Not given"],
          [
            "Payout wallet",
            view.checks.filter(({ kind }) => kind === "WALLET_NAME").at(-1)
              ?.detail ?? "The network gave no name",
          ],
        ]
      : check.kind === "GHANA_CARD_READABLE"
        ? [["Card number, as typed", view.ghanaCard ?? "None given"]]
        : check.kind === "BUSINESS_DOCUMENT_VALID"
          ? [
              ["Business name", view.business.name],
              ["TIN", view.business.tin ?? "None given"],
            ]
          : check.kind === "TRADING_PLACE_PLAUSIBLE"
            ? [
                ["Business type", categoryWord(view.business.category)],
                ["Where", view.branch?.location ?? "Not said"],
              ]
            : [];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !adding.isLoading) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{CHECK_WORDS[check.kind].label}</DialogTitle>
          <DialogDescription>
            Check {place}. {CHECK_WORDS[check.kind].help}
          </DialogDescription>
        </DialogHeader>
        <ChangeError error={adding.error} />
        {photos.length > 0 ? (
          <div
            className={cn("grid gap-4", photos.length > 1 && "sm:grid-cols-2")}
          >
            {photos.map((document) => (
              <DocumentPhoto
                key={document.id}
                businessId={businessId}
                document={document}
              />
            ))}
          </div>
        ) : (
          <p className="type-help rounded-control border border-dashed p-6 text-center">
            No photo was sent for this.
          </p>
        )}
        {facts.length > 0 ? <FactList rows={facts} /> : null}
        <DialogFooter>
          <Button
            variant="destructive-outline"
            disabled={adding.isLoading}
            onClick={() => {
              answer(false);
            }}
          >
            Fails
          </Button>
          <Button
            disabled={adding.isLoading}
            onClick={() => {
              answer(true);
            }}
          >
            Passes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const STANDING = {
  FAILED: { badge: "destructive", icon: X, word: "Failed" },
  PASSED: { badge: "success", icon: Check, word: "Passed" },
  WAITING: { badge: "outline", icon: Circle, word: "Not checked" },
} as const;

/** The checks a person makes, then what Omari found out by itself. */
function Checklist({
  checks,
  onCheck,
  open,
  view,
}: {
  checks: readonly ReviewCheck[];
  onCheck: (check: ReviewCheck) => void;
  /** Whether the application is in review, so a check may be made. */
  open: boolean;
  view: CaseView;
}) {
  const passed = checks.filter(({ standing }) => standing === "PASSED").length;
  const waiting = checks.find(({ standing }) => standing === "WAITING");
  const automatic = view.checks.filter(({ by }) => by === null);
  return (
    <>
      <Part
        title="Needs your review"
        actions={
          open && waiting ? (
            <Button
              size="sm"
              onClick={() => {
                onCheck(waiting);
              }}
            >
              {passed === 0 ? "Start checking" : "Next check"}
            </Button>
          ) : null
        }
      >
        <div className="grid gap-2">
          <div
            role="meter"
            aria-label="Checks passed"
            aria-valuemin={0}
            aria-valuemax={checks.length}
            aria-valuenow={passed}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="bar-stretch h-full rounded-full bg-success"
              style={{ width: `${String((passed * 100) / checks.length)}%` }}
            />
          </div>
          <p className="type-help">
            {passed} of {checks.length} passed
          </p>
        </div>
        <ul className="grid">
          {checks.map((check) => {
            const { badge, icon: Icon, word } = STANDING[check.standing];
            return (
              <li
                key={check.kind}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-secondary py-3 last:border-b-0"
              >
                <span className="type-body min-w-0 flex-1 basis-56 font-medium">
                  {CHECK_WORDS[check.kind].label}
                </span>
                <Badge variant={badge}>
                  <Icon aria-hidden />
                  {word}
                </Badge>
                {open ? (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`${check.standing === "WAITING" ? "Check" : "Check again"}: ${CHECK_WORDS[check.kind].label}`}
                    onClick={() => {
                      onCheck(check);
                    }}
                  >
                    {check.standing === "WAITING" ? "Check" : "Again"}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Part>
      {automatic.length > 0 ? (
        <Part title="Checked automatically">
          <ul className="grid">
            {automatic.map((check) => (
              <li
                key={`${check.kind}-${check.at}`}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-secondary py-3 last:border-b-0"
              >
                <span className="type-body min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">
                  {check.detail ?? AUTOMATIC_WORDS[check.kind] ?? check.kind}
                </span>
                <Badge variant={check.passed ? "success" : "warning"}>
                  {check.passed ? "Passed" : "Look at this"}
                </Badge>
              </li>
            ))}
          </ul>
        </Part>
      ) : null}
    </>
  );
}

/** The files, in the order they are read, the ones replaced since at the end. */
function Documents({
  documents,
  onOpen,
  submittedAt,
}: {
  documents: readonly CaseDocument[];
  onOpen: (document: CaseDocument) => void;
  submittedAt: null | string;
}) {
  const ordered = [...documents].sort(
    (a, b) =>
      Number(b.current) - Number(a.current) ||
      DOCUMENT_KINDS.indexOf(a.kind) - DOCUMENT_KINDS.indexOf(b.kind),
  );
  return (
    <Part title="Documents">
      {ordered.length === 0 ? (
        <p className="type-help">No document was sent.</p>
      ) : (
        <ul className="grid gap-3 @[44rem]/main:grid-cols-2">
          {ordered.map((document) => (
            <li key={document.id}>
              <button
                type="button"
                onClick={() => {
                  onOpen(document);
                }}
                className="flex w-full items-center gap-3 rounded-control border p-3 text-left transition-surface outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  aria-hidden
                  className="grid size-10 flex-none place-items-center rounded-control bg-primary-tint text-primary-strong"
                >
                  {document.contentType === "application/pdf" ? (
                    <FileText className="size-5" />
                  ) : (
                    <ImageIcon className="size-5" />
                  )}
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="type-body font-medium">
                    {DOCUMENT_WORDS[document.kind]}
                  </span>
                  <span className="type-help">
                    {when(document.uploadedAt)}
                    {document.current
                      ? submittedAt && document.uploadedAt > submittedAt
                        ? ", after the application"
                        : ""
                      : ", replaced since"}
                  </span>
                </span>
                <Eye
                  aria-hidden
                  className="size-4 flex-none text-muted-foreground"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Part>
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
  | { check: VerificationCheckKind; kind: "check" }
  | { document: CaseDocument; kind: "document" }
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
  const [action, setAction] = useState<Action | null>(null);
  const close = () => {
    setAction(null);
  };
  const view = found.data;

  if (!view)
    return (
      <section className="grid gap-4">
        <BackTo href="/console/verification" />
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<PageBody of="verification/:id" side="console" />}
        />
      </section>
    );

  const { status } = view.business;
  const failed = (result: { error?: CallError }) => result.error;
  const checks = reviewChecks({
    checks: view.checks,
    documents: view.documents,
    registration: view.business.registration,
  });
  const undone = checks.filter(({ standing }) => standing !== "PASSED");
  const failing = checks.some(({ standing }) => standing === "FAILED");
  const checking =
    action?.kind === "check"
      ? checks.findIndex(({ kind }) => kind === action.check)
      : -1;

  return (
    <section className="grid gap-4">
      <BackTo href="/console/verification" />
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
                  disabled={undone.length > 0}
                  aria-describedby="approve-when"
                  onClick={() => {
                    setAction({ kind: "approve" });
                  }}
                >
                  Approve
                </Button>
                {undone.length > 0 ? (
                  <p id="approve-when" className="type-help text-center">
                    {failing
                      ? "A check failed. Ask for more, or decline."
                      : `Opens when the ${undone.length === 1 ? "last check passes" : `${String(undone.length)} checks left pass`}.`}
                  </p>
                ) : null}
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
          ["Business type", <>{categoryWord(view.business.category)}</>],
          [
            "Company registration",
            <>{registrationWord(view.business.registration)}</>,
          ],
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
          ["Owner", <>{view.ownerName ?? "No name given"}</>],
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
        <Checklist
          checks={checks}
          open={status === "IN_REVIEW"}
          view={view}
          onCheck={({ kind }) => {
            setAction({ check: kind, kind: "check" });
          }}
        />
        <Documents
          documents={view.documents}
          submittedAt={view.submittedAt}
          onOpen={(document) => {
            setAction({ document, kind: "document" });
          }}
        />
      </RecordPage>

      {checks[checking] ? (
        <CheckDialog
          key={checks[checking].kind}
          check={checks[checking]}
          place={`${String(checking + 1)} of ${String(checks.length)}`}
          view={view}
          onClose={close}
          onNext={() => {
            const next = checks.find(
              ({ standing }, at) => at !== checking && standing === "WAITING",
            );
            setAction(next ? { check: next.kind, kind: "check" } : null);
          }}
        />
      ) : null}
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
          Every check has passed. The limit on its mobile money before
          verification is lifted, and its owner is told.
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

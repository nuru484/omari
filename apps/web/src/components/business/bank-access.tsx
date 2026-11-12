"use client";

import {
  BANK_ACCESS_DAYS,
  BANK_HISTORY_MONTHS,
  BANK_SCOPES,
  type BankAuthorisationView,
  type BankAuthoriseInput,
  type BankReadView,
  type BankScope,
  bankScopeWords,
  MAX_SUPPLIED_DOCUMENTS,
  type SuppliedDocumentView,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { NativeSelect } from "@/components/catalogue/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  useAuthoriseBankMutation,
  useBankAccessQuery,
  useBankDocumentsQuery,
  useBankReadsQuery,
  useEndBankAccessMutation,
  useRemoveBankDocumentMutation,
  useSupplyBankDocumentMutation,
} from "@/redux/business-api";

import {
  type CallError,
  ChangeError,
  Confirm,
  errorCode,
  ListState,
  Pager,
  StepUp,
  when,
} from "./shared";

const day = (iso: string) => when(iso).split(",")[0] ?? "";
/** Five megabytes, as the API takes. */
const MAX_BYTES = 5 * 1024 * 1024;

const DAYS_WORDS: Record<BankAuthoriseInput["days"], string> = {
  180: "6 months",
  30: "1 month",
  365: "1 year",
  90: "3 months",
};

const months = (n: number) => (n === 12 ? "year" : `${String(n)} months`);

const STATE_WORDS: Record<BankAuthorisationView["state"], string> = {
  ACTIVE: "Can see now",
  ENDED: "Ended by you",
  EXPIRED: "Ran out",
};

/** What a bank's person did, in the owner's words. */
export const readWords = (read: Pick<BankReadView, "kind" | "what">): string =>
  read.kind === "EXPORT"
    ? "took a copy of your report"
    : read.what === "report"
      ? "opened your report"
      : read.what === "document"
        ? "opened a document you supplied"
        : "opened your business's page";

/** The form: which bank, to see what, how far back, and for how long. */
function Authorise({
  banks,
  businessId,
}: {
  banks: { id: string; name: string }[];
  businessId: string;
}) {
  const id = useId();
  const [authorise, state] = useAuthoriseBankMutation();
  const [bankId, setBankId] = useState(banks[0]?.id ?? "");
  const [scope, setScope] = useState<BankScope>("SALES");
  const [historyMonths, setHistoryMonths] =
    useState<BankAuthoriseInput["historyMonths"]>(12);
  const [days, setDays] = useState<BankAuthoriseInput["days"]>(90);
  const [needsCode, setNeedsCode] = useState(false);
  const words = bankScopeWords(scope);

  const send = () => {
    void authorise({ bankId, businessId, days, historyMonths, scope }).then(
      (result) => {
        // Letting a bank see the records asks for a fresh code first.
        if (errorCode(result.error) === "STEP_UP_REQUIRED") setNeedsCode(true);
      },
    );
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (bankId) send();
  };

  if (banks.length === 0)
    return (
      <p className="type-body">
        Omari does not work with any bank yet. When it does, you can choose one
        here.
      </p>
    );
  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:max-w-md">
      {needsCode ? (
        <StepUp
          onClose={() => {
            setNeedsCode(false);
          }}
          onConfirmed={() => {
            setNeedsCode(false);
            send();
          }}
        />
      ) : null}
      {errorCode(state.error) === "STEP_UP_REQUIRED" ? null : (
        <ChangeError error={state.error} />
      )}
      <Field className="min-w-0">
        <FieldLabel htmlFor={`${id}-bank`}>Bank</FieldLabel>
        <NativeSelect
          id={`${id}-bank`}
          value={bankId}
          onChange={(event) => {
            setBankId(event.target.value);
          }}
        >
          {banks.map((bank) => (
            <option key={bank.id} value={bank.id}>
              {bank.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <fieldset className="grid gap-2">
        <legend className="type-field-label mb-2">What it may see</legend>
        <RadioGroup
          value={scope}
          onValueChange={(value) => {
            setScope(value as BankScope);
          }}
        >
          {BANK_SCOPES.map((option) => (
            <div key={option} className="flex items-center gap-2">
              <RadioGroupItem id={`${id}-${option}`} value={option} />
              <Label htmlFor={`${id}-${option}`}>
                {bankScopeWords(option).title}
              </Label>
            </div>
          ))}
        </RadioGroup>
        <p className="type-body">{words.sees}</p>
        <p className="type-help">{words.never}</p>
      </fieldset>
      <Field className="min-w-0">
        <FieldLabel htmlFor={`${id}-history`}>How far back</FieldLabel>
        <NativeSelect
          id={`${id}-history`}
          value={String(historyMonths)}
          onChange={(event) => {
            setHistoryMonths(
              Number(event.target.value) as BankAuthoriseInput["historyMonths"],
            );
          }}
        >
          {BANK_HISTORY_MONTHS.map((option) => (
            <option key={option} value={option}>
              The last {months(option)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field className="min-w-0">
        <FieldLabel htmlFor={`${id}-days`}>For how long</FieldLabel>
        <NativeSelect
          id={`${id}-days`}
          value={String(days)}
          onChange={(event) => {
            setDays(Number(event.target.value) as BankAuthoriseInput["days"]);
          }}
        >
          {BANK_ACCESS_DAYS.map((option) => (
            <option key={option} value={option}>
              {DAYS_WORDS[option]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div>
        <Button type="submit" disabled={state.isLoading}>
          {state.isLoading ? "Authorising" : "Authorise this bank"}
        </Button>
      </div>
    </form>
  );
}

/** How big a file is, in words. */
export const sizeWords = (bytes: number): string =>
  bytes < 1024 * 1024
    ? `${String(Math.max(1, Math.round(bytes / 1024)))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/**
 * Papers of its own the business shows its banks: a certificate, a
 * statement. Always shown to a bank as the business's own, unchecked.
 */
function Documents({ businessId }: { businessId: string }) {
  const id = useId();
  const found = useBankDocumentsQuery(businessId);
  const [supply, supplying] = useSupplyBankDocumentMutation();
  const [remove] = useRemoveBankDocumentMutation();
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string>();
  const [taking, setTaking] = useState<SuppliedDocumentView | null>(null);
  const failed = (result: { error?: CallError }) => result.error;
  const documents = found.data?.documents ?? [];
  const full = documents.length >= MAX_SUPPLIED_DOCUMENTS;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (title.trim().length < 2 || !file) {
      setProblem("Say what the document is, and choose its file.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setProblem("That file is over 5 MB. Choose a smaller one.");
      return;
    }
    setProblem(undefined);
    void supply({ businessId, file, title: title.trim() }).then((result) => {
      if (result.error) return;
      setTitle("");
      setFile(null);
      event.target.reset();
    });
  };

  return (
    <section className="grid gap-3">
      <div className="grid gap-1">
        <h2 className="type-section-title">Documents you supply</h2>
        <p className="type-help max-w-prose">
          Papers of your own that a bank asks for, such as a certificate or a
          statement from your bank. Every bank you authorise can open them, and
          is told they come from you and that Omari has not checked them.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {documents.length > 0 ? (
        <ul className="grid gap-2">
          {documents.map((document) => (
            <li
              key={document.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b pb-2"
            >
              <div className="grid min-w-0 gap-0.5">
                <p className="type-body [overflow-wrap:anywhere]">
                  {document.title}
                </p>
                <p className="type-help">
                  {document.contentType === "application/pdf" ? "PDF" : "Photo"}
                  , {sizeWords(document.size)}. Put up{" "}
                  {day(document.uploadedAt)}.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive"
                onClick={() => {
                  setTaking(document);
                }}
              >
                Take down
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {full ? (
        <p className="type-help">
          {MAX_SUPPLIED_DOCUMENTS} documents are up, which is the most. Take one
          down to put up another.
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-4 sm:max-w-md">
          <ChangeError error={supplying.error} />
          <Field>
            <FieldLabel htmlFor={`${id}-title`}>
              What the document is
            </FieldLabel>
            <Input
              placeholder="Business registration certificate"
              id={`${id}-title`}
              value={title}
              maxLength={120}
              autoComplete="off"
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-file`}>File</FieldLabel>
            <Input
              id={`${id}-file`}
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
              }}
            />
            <FieldDescription>A PDF or a photo, up to 5 MB.</FieldDescription>
          </Field>
          {problem ? <FieldError>{problem}</FieldError> : null}
          <div>
            <Button type="submit" disabled={supplying.isLoading}>
              {supplying.isLoading ? "Putting it up" : "Put it up"}
            </Button>
          </div>
        </form>
      )}
      {taking ? (
        <Confirm
          title={`Take down ${taking.title}?`}
          confirmLabel="Take down"
          destructive
          onClose={() => {
            setTaking(null);
          }}
          onConfirm={() => remove({ businessId, id: taking.id }).then(failed)}
        >
          Banks can no longer open it, from now. A bank that already opened it
          may have kept a copy.
        </Confirm>
      ) : null}
    </section>
  );
}

/** UI-SPEC 4.11 item 265: every time a bank's person read the records. */
function Reads({ businessId }: { businessId: string }) {
  const [after, setAfter] = useState<string>();
  const found = useBankReadsQuery({ businessId, ...(after ? { after } : {}) });
  const reads = found.data?.reads ?? [];
  return (
    <section className="grid gap-3">
      <h2 className="type-section-title">Who read your records</h2>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && reads.length === 0 && !after
            ? "No bank has read your records."
            : undefined
        }
      />
      <ul className="grid gap-2">
        {reads.map((read) => (
          <li key={read.id} className="grid gap-0.5 border-b pb-2">
            <p className="type-body [overflow-wrap:anywhere]">
              {read.reader} at {read.bank} {readWords(read)}
              {read.reference ? `, for its reference ${read.reference}` : ""}.
            </p>
            <p className="type-help">{when(read.at)}</p>
          </li>
        ))}
      </ul>
      <Pager
        after={after}
        busy={found.isFetching}
        next={found.data?.next}
        words={{ first: "Back to the latest", more: "Earlier reads" }}
        onPage={setAfter}
      />
    </section>
  );
}

/**
 * UI-SPEC 4.11 items 264 and 265: the banks the business lets see its
 * records, with a way to end each at once, a way to authorise one, and the
 * record of every read.
 */
export function BankAccess({ businessId }: { businessId: string }) {
  const found = useBankAccessQuery(businessId);
  const [end] = useEndBankAccessMutation();
  const [ending, setEnding] = useState<BankAuthorisationView | null>(null);
  const failed = (result: { error?: CallError }) => result.error;
  const all = found.data?.authorisations ?? [];
  const standing = all.filter((row) => row.state === "ACTIVE");
  const past = all.filter((row) => row.state !== "ACTIVE");
  const terms = (row: BankAuthorisationView) =>
    `${bankScopeWords(row.scope).title}, the last ${months(row.historyMonths)}`;

  return (
    <div className="grid gap-8">
      <div className="grid gap-1">
        <h1 className="type-page-title">Bank access</h1>
        <p className="type-help max-w-prose">
          When you ask a bank for a loan, you can let it see your sales record
          here on Omari. You choose the bank, what it sees and for how long, and
          you can end it at any time. Omari shows the bank your record and
          nothing else: the bank decides about the loan.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {found.data ? (
        <>
          <section className="grid gap-3">
            <h2 className="type-section-title">Banks that can see now</h2>
            {standing.length === 0 ? (
              <p className="type-body">No bank can see your records.</p>
            ) : (
              <ul className="grid gap-3">
                {standing.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b pb-3"
                  >
                    <div className="grid min-w-0 gap-0.5">
                      <p className="type-body font-semibold [overflow-wrap:anywhere]">
                        {row.bank.name}
                      </p>
                      <p className="type-help">
                        {terms(row)}. Until {day(row.expiresAt)}.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive"
                      onClick={() => {
                        setEnding(row);
                      }}
                    >
                      End access
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="grid gap-3">
            <h2 className="type-section-title">Authorise a bank</h2>
            <Authorise banks={found.data.banks} businessId={businessId} />
          </section>
          <Documents businessId={businessId} />
          <Reads businessId={businessId} />
          {past.length > 0 ? (
            <section className="grid gap-3">
              <h2 className="type-section-title">Ended</h2>
              <ul className="grid gap-2">
                {past.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b pb-2"
                  >
                    <span className="type-body min-w-0 [overflow-wrap:anywhere]">
                      {row.bank.name}
                    </span>
                    <Badge variant="secondary">{STATE_WORDS[row.state]}</Badge>
                    <span className="type-help">
                      {terms(row)}. From {day(row.grantedAt)} to{" "}
                      {day(row.endedAt ?? row.expiresAt)}.
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
      {ending ? (
        <Confirm
          title={`End ${ending.bank.name}'s access?`}
          confirmLabel="End access"
          destructive
          onClose={() => {
            setEnding(null);
          }}
          onConfirm={() => end({ businessId, id: ending.id }).then(failed)}
        >
          {ending.bank.name} can no longer see your records, from now. What it
          has already read stays in the list below.
        </Confirm>
      ) : null}
    </div>
  );
}

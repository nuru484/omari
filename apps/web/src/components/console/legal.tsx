"use client";

import { LEGAL_KINDS, type LegalKind, zLegalPublish } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState } from "@/components/business/shared";
import { LegalText } from "@/components/legal-text";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  type LegalVersionRow,
  useLegalTextQuery,
  useLegalVersionsQuery,
  usePublishLegalMutation,
} from "@/redux/console-api";

import { when } from "./shared";

const KIND_WORDS: Record<LegalKind, string> = {
  PRIVACY: "Privacy notice",
  TERMS: "Terms",
};

/** The words of one version, as those who accepted it read them. */
function ReadVersion({
  onClose,
  version,
}: {
  onClose: () => void;
  version: LegalVersionRow;
}) {
  const text = useLegalTextQuery(version.id);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {KIND_WORDS[version.kind]}, version {version.version}
          </DialogTitle>
          <DialogDescription>
            Published {when(version.publishedAt)}
            {version.publishedBy ? ` by ${version.publishedBy}` : ""}.{" "}
            {version.inForce ? "In force now." : "Replaced since."}
          </DialogDescription>
        </DialogHeader>
        <ChangeError error={text.error} />
        {text.data ? (
          <div className="max-h-[60dvh] overflow-y-auto pr-1">
            <LegalText body={text.data.body} />
          </div>
        ) : text.error ? null : (
          <div role="status" aria-label="Loading" className="grid gap-2">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Problems = Partial<Record<"body" | "sure" | "version", string>>;

/**
 * Publishing is for good: the version is in force at once and is never
 * edited or withdrawn. So the form shows the text as it will read, and asks
 * for a tick before it sends.
 */
function Publish({ onClose }: { onClose: () => void }) {
  const id = useId();
  const [publish, state] = usePublishLegalMutation();
  const [kind, setKind] = useState<LegalKind>("TERMS");
  const [version, setVersion] = useState("");
  const [body, setBody] = useState("");
  const [sure, setSure] = useState(false);
  const [problems, setProblems] = useState<Problems>({});

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = zLegalPublish.safeParse({ body, kind, version });
    const found: Problems = {};
    if (!parsed.success)
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "version")
          found.version ??=
            "Name the version with letters, digits, dots or dashes, at most 20. For example 2026-11.";
        if (issue.path[0] === "body")
          found.body ??=
            body.trim() === ""
              ? "Paste the text."
              : "The text is too long to publish in one piece. Ask for it to be shortened.";
      }
    if (!sure) found.sure = "Tick the box to confirm.";
    setProblems(found);
    if (!parsed.success || !sure) return;
    void publish(parsed.data).then((result) => {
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
      <DialogContent className="sm:max-w-3xl">
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Publish a version</DialogTitle>
            <DialogDescription>
              It is in force at once and cannot be changed or withdrawn, only
              followed by a newer version. New applications must accept the
              newest terms.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <div className="grid max-h-[55dvh] grid-cols-[minmax(0,1fr)] gap-5 overflow-x-hidden overflow-y-auto pr-1">
            <fieldset className="grid gap-2">
              <legend className="type-field-label mb-2">Which text</legend>
              <RadioGroup
                value={kind}
                onValueChange={(chosen) => {
                  setKind(chosen as LegalKind);
                }}
              >
                {LEGAL_KINDS.map((option) => (
                  <div key={option} className="flex items-center gap-2">
                    <RadioGroupItem id={`${id}-${option}`} value={option} />
                    <Label htmlFor={`${id}-${option}`}>
                      {KIND_WORDS[option]}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            </fieldset>
            <Field {...(problems.version ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-version`}>Version</FieldLabel>
              <Input
                placeholder="2026-11"
                id={`${id}-version`}
                value={version}
                maxLength={20}
                autoComplete="off"
                className="sm:max-w-60"
                aria-invalid={problems.version ? true : undefined}
                onChange={(event) => {
                  setVersion(event.target.value);
                }}
              />
              {problems.version ? (
                <FieldError>{problems.version}</FieldError>
              ) : (
                <FieldDescription>
                  A name people will see, such as 2026-11.
                </FieldDescription>
              )}
            </Field>
            <Field {...(problems.body ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-body`}>Text</FieldLabel>
              <Textarea
                placeholder="By using Omari you agree to these terms."
                id={`${id}-body`}
                value={body}
                rows={10}
                aria-invalid={problems.body ? true : undefined}
                onChange={(event) => {
                  setBody(event.target.value);
                }}
              />
              {problems.body ? (
                <FieldError>{problems.body}</FieldError>
              ) : (
                <FieldDescription>
                  Plain text. Start a line with # for a heading, ## for a
                  smaller one, and - for a list item. Leave a blank line between
                  paragraphs.
                </FieldDescription>
              )}
            </Field>
            {body.trim() ? (
              <details className="rounded-control border p-3">
                <summary className="type-control cursor-pointer font-semibold">
                  How it will read
                </summary>
                <div className="mt-3">
                  <LegalText body={body} />
                </div>
              </details>
            ) : null}
            <div className="grid gap-1">
              <div className="flex items-start gap-2">
                <Checkbox
                  id={`${id}-sure`}
                  className="mt-0.5"
                  checked={sure}
                  aria-invalid={problems.sure ? true : undefined}
                  onCheckedChange={(on) => {
                    setSure(on);
                  }}
                />
                <Label htmlFor={`${id}-sure`} className="min-w-0">
                  This is the final text, and I have read how it will appear.
                </Label>
              </div>
              {problems.sure ? <FieldError>{problems.sure}</FieldError> : null}
            </div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              Publish
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** UI-SPEC 4.1 item 58: every published version, and who accepted the terms. */
export function LegalVersions() {
  const versions = useLegalVersionsQuery();
  const [reading, setReading] = useState<LegalVersionRow | null>(null);
  const [publishing, setPublishing] = useState(false);
  const rows = versions.data ?? [];

  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid gap-1">
          <h1 className="type-page-title">Legal</h1>
          <p className="type-help max-w-prose">
            The terms a business accepts when it applies, and the privacy
            notice. The public pages show the version in force.
          </p>
        </div>
        <Button
          onClick={() => {
            setPublishing(true);
          }}
        >
          Publish a version
        </Button>
      </div>
      <ListState
        error={versions.error}
        loading={versions.isLoading}
        onRetry={() => void versions.refetch()}
      />
      {versions.data
        ? LEGAL_KINDS.map((kind) => {
            const ofKind = rows.filter((row) => row.kind === kind);
            return (
              <section key={kind} className="grid gap-3">
                <h2 className="type-section-title">{KIND_WORDS[kind]}</h2>
                {ofKind.length === 0 ? (
                  <p className="type-help">
                    {kind === "TERMS"
                      ? "Nothing published yet. No business can send an application until the terms are published."
                      : "Nothing published yet."}
                  </p>
                ) : (
                  <ul className="grid gap-3">
                    {ofKind.map((row) => (
                      <li
                        key={row.id}
                        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b pb-3"
                      >
                        <div className="grid min-w-0 gap-1">
                          <p className="flex flex-wrap items-center gap-2">
                            <span className="type-identifier [overflow-wrap:anywhere]">
                              {row.version}
                            </span>
                            {row.inForce ? (
                              <Badge variant="success">In force</Badge>
                            ) : (
                              <Badge variant="secondary">Replaced</Badge>
                            )}
                          </p>
                          <p className="type-help [overflow-wrap:anywhere]">
                            Published {when(row.publishedAt)}
                            {row.publishedBy ? ` by ${row.publishedBy}` : ""}.
                            {kind === "TERMS"
                              ? ` Accepted by ${String(row.acceptances)} ${row.acceptances === 1 ? "business" : "businesses"}.`
                              : ""}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setReading(row);
                          }}
                        >
                          Read
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })
        : null}
      {reading ? (
        <ReadVersion
          version={reading}
          onClose={() => {
            setReading(null);
          }}
        />
      ) : null}
      {publishing ? (
        <Publish
          onClose={() => {
            setPublishing(false);
          }}
        />
      ) : null}
    </section>
  );
}

"use client";

import { PageBody } from "@/components/page-skeletons";
import { LEGAL_KINDS, type LegalKind, zLegalPublish } from "@omari/core";
import { Pencil } from "lucide-react";
import { type SubmitEvent, useId, useState } from "react";

import { ListSkeleton } from "@/components/skeletons";
import { ChangeError, ListState } from "@/components/business/shared";
import { saved } from "@/components/edit-part";
import { LegalText } from "@/components/legal-text";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
          <ListSkeleton bare rows={6} lines={3} />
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
function Publish({
  before,
  kind,
  onClose,
  version: next,
}: {
  /** The words in force, to change; empty when there are none yet. */
  before: string;
  kind: LegalKind;
  onClose: () => void;
  /** A name nothing of this kind has yet. */
  version: string;
}) {
  const id = useId();
  const [publish, state] = usePublishLegalMutation();
  const [version, setVersion] = useState(next);
  const [body, setBody] = useState(before);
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
    if (body.trim() !== "" && body.trim() === before.trim())
      found.body ??= "This is what is in force already. Change it first.";
    if (!sure) found.sure = "Tick the box to confirm.";
    setProblems(found);
    if (!parsed.success || Object.keys(found).length > 0) return;
    void publish(parsed.data).then((result) => {
      if (result.error) return;
      saved(`The new ${KIND_WORDS[kind].toLowerCase()} is in force`);
      onClose();
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg">
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              {before ? "Edit" : "Write"} the {KIND_WORDS[kind].toLowerCase()}
            </DialogTitle>
            <DialogDescription>
              Your changes are published as a new version, in force at once.
              Earlier versions are kept as they were, so there is always a
              record of what each business agreed to.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <div className="grid max-h-[55dvh] grid-cols-[minmax(0,1fr)] gap-5 overflow-x-hidden overflow-y-auto pr-1">
            <Field {...(problems.version ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-version`}>Version</FieldLabel>
              <Input
                placeholder="2026-11"
                id={`${id}-version`}
                value={version}
                maxLength={20}
                autoComplete="off"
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
                rows={16}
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
              {state.isLoading ? "Publishing" : "Publish"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The day as a version's name, with a letter after it when it is taken. */
function nextVersion(taken: readonly string[]): string {
  const day = new Date().toISOString().slice(0, 10);
  if (!taken.includes(day)) return day;
  for (let at = 2; ; at++)
    if (!taken.includes(`${day}.${String(at)}`)) return `${day}.${String(at)}`;
}

/** Opens the editor on the words in force, once they are read. */
function Edit({
  kind,
  onClose,
  rows,
}: {
  kind: LegalKind;
  onClose: () => void;
  rows: readonly LegalVersionRow[];
}) {
  const current = rows.find((row) => row.inForce);
  const text = useLegalTextQuery(current?.id ?? "", { skip: !current });
  const version = nextVersion(rows.map((row) => row.version));
  if (!current)
    return (
      <Publish before="" kind={kind} version={version} onClose={onClose} />
    );
  if (text.data)
    return (
      <Publish
        before={text.data.body}
        kind={kind}
        version={version}
        onClose={onClose}
      />
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Edit the {KIND_WORDS[kind].toLowerCase()}</DialogTitle>
          <DialogDescription>Opening the text in force.</DialogDescription>
        </DialogHeader>
        <ChangeError error={text.error} />
        {text.error ? null : <ListSkeleton bare rows={5} lines={3} />}
      </DialogContent>
    </Dialog>
  );
}

const PUBLIC: Record<LegalKind, string> = {
  PRIVACY: "/privacy",
  TERMS: "/terms",
};

/** UI-SPEC 4.1 item 58: each legal text, the words in force and those before them. */
export function LegalVersions() {
  const versions = useLegalVersionsQuery();
  const [reading, setReading] = useState<LegalVersionRow | null>(null);
  const [editing, setEditing] = useState<LegalKind | null>(null);
  const rows = versions.data ?? [];
  const about = (row: LegalVersionRow) =>
    `Published ${when(row.publishedAt)}${row.publishedBy ? ` by ${row.publishedBy}` : ""}.${
      row.kind === "TERMS"
        ? ` Accepted by ${String(row.acceptances)} ${row.acceptances === 1 ? "business" : "businesses"}.`
        : ""
    }`;
  const read = (row: LegalVersionRow) => (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Read version ${row.version}`}
      onClick={() => {
        setReading(row);
      }}
    >
      Read
    </Button>
  );

  return (
    <section className="grid gap-4">
      <h1 className="sr-only">Legal</h1>
      <p className="type-help max-w-prose">
        The terms a business accepts when it applies, and the privacy notice.
        The public pages show the version in force.
      </p>
      <ListState
        error={versions.error}
        loading={versions.isLoading}
        onRetry={() => void versions.refetch()}
        skeleton={<PageBody of="legal" side="console" />}
      />
      {versions.data
        ? LEGAL_KINDS.map((kind) => {
            const ofKind = rows.filter((row) => row.kind === kind);
            const current = ofKind.find((row) => row.inForce);
            const past = ofKind.filter((row) => !row.inForce);
            return (
              <section
                key={kind}
                className="panel grid min-w-0 content-start gap-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="grid min-w-0 flex-1 basis-56 gap-1">
                    <h2 className="type-section-title flex flex-wrap items-center gap-2">
                      {KIND_WORDS[kind]}
                      {current ? (
                        <Badge variant="success">
                          In force, version {current.version}
                        </Badge>
                      ) : (
                        <Badge variant="warning">Not published</Badge>
                      )}
                    </h2>
                    <p className="type-help [overflow-wrap:anywhere]">
                      {current
                        ? about(current)
                        : kind === "TERMS"
                          ? "No business can send an application until the terms are published."
                          : "The public page has nothing to show yet."}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {current ? (
                      <>
                        <ButtonLink
                          variant="ghost"
                          size="sm"
                          href={PUBLIC[kind]}
                          target="_blank"
                        >
                          Open the page
                        </ButtonLink>
                        {read(current)}
                      </>
                    ) : null}
                    <Button
                      size="sm"
                      aria-label={`${current ? "Edit" : "Write"} the ${KIND_WORDS[kind].toLowerCase()}`}
                      onClick={() => {
                        setEditing(kind);
                      }}
                    >
                      <Pencil aria-hidden />
                      {current ? "Edit" : "Write"}
                    </Button>
                  </div>
                </div>
                {past.length > 0 ? (
                  <div className="grid gap-1 border-t pt-4">
                    <h3 className="type-field-label">Earlier versions</h3>
                    <ul className="grid">
                      {past.map((row) => (
                        <li
                          key={row.id}
                          className="list-line flex items-center justify-between gap-4"
                        >
                          <div className="grid min-w-0 gap-0.5">
                            <p className="type-body font-medium [overflow-wrap:anywhere]">
                              {row.version}
                            </p>
                            <p className="type-help [overflow-wrap:anywhere]">
                              {about(row)}
                            </p>
                          </div>
                          {read(row)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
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
      {editing ? (
        <Edit
          kind={editing}
          rows={rows.filter((row) => row.kind === editing)}
          onClose={() => {
            setEditing(null);
          }}
        />
      ) : null}
    </section>
  );
}

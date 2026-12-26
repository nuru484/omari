"use client";

import type { SignedInBrowser } from "@omari/core";

import { type ReactNode, type SubmitEvent, useId, useState } from "react";

import {
  ConfirmButton,
  type CallError,
  ChangeError,
  ListState,
  when,
} from "@/components/business/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";

/*
 * What a profile page is made of, on both sides of Omari: who the person
 * is, the parts of their record they may change, and where they are signed
 * in. Each side gives these its own calls.
 */

/** "Ama Mensah" is AM; a phone number has none. */
export const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word))
    .map((word) => word.charAt(0).toUpperCase())
    .filter((_, at, all) => at === 0 || at === all.length - 1)
    .join("");

/** Who it is, over the cards, then the cards in two columns at the desk. */
export function ProfilePage({
  children,
  name,
  note,
}: {
  children: ReactNode;
  name: string;
  note: string;
}) {
  return (
    <div className="grid gap-4">
      <header className="panel flex items-center gap-4">
        <span
          aria-hidden
          className="grid size-16 flex-none place-items-center rounded-full bg-primary-tint font-display text-xl font-bold text-primary-strong"
        >
          {initialsOf(name) || "#"}
        </span>
        <div className="grid min-w-0 gap-0.5">
          <h1 className="type-page-title [overflow-wrap:anywhere]">{name}</h1>
          <p className="type-help [overflow-wrap:anywhere]">{note}</p>
        </div>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-2">{children}</div>
    </div>
  );
}

export function ProfileCard({
  children,
  help,
  title,
}: {
  children: ReactNode;
  help: string;
  title: string;
}) {
  return (
    <section className="panel grid min-w-0 content-start gap-4">
      <div className="grid gap-1">
        <h2 className="type-section-title">{title}</h2>
        <p className="type-help">{help}</p>
      </div>
      {children}
    </section>
  );
}

/** What is on the record and not theirs to change here. */
export function Facts({
  rows,
}: {
  rows: readonly { label: string; value: string }[];
}) {
  return (
    <dl className="grid gap-2 border-t pt-4">
      {rows.map(({ label, value }) => (
        <div
          key={label}
          className="flex flex-wrap items-baseline justify-between gap-x-4"
        >
          <dt className="type-help">{label}</dt>
          <dd className="type-body font-medium [overflow-wrap:anywhere]">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Their name, saved on its own. */
export function NameForm({
  error,
  help,
  name,
  onSave,
  saving,
}: {
  error: CallError;
  help: string;
  name: string;
  onSave: (name: string) => void;
  saving: boolean;
}) {
  const id = useId();
  const [typed, setTyped] = useState(name);
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = typed.trim();
    if (next.length < 2) {
      setProblem("Enter your name.");
      return;
    }
    setProblem(undefined);
    onSave(next);
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <ChangeError error={error} />
      <Field {...(problem ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={id}>Your name</FieldLabel>
        <Input
          id={id}
          autoComplete="name"
          maxLength={80}
          placeholder="Ama Mensah"
          value={typed}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
        {problem ? (
          <FieldError>{problem}</FieldError>
        ) : (
          <FieldDescription>{help}</FieldDescription>
        )}
      </Field>
      <div>
        <Button type="submit" disabled={saving || typed.trim() === name}>
          {saving ? "Saving" : "Save name"}
        </Button>
      </div>
    </form>
  );
}

/** A password being typed. */
export function PasswordField({
  autoComplete = "new-password",
  help,
  label,
  onChange,
  problem,
  value,
}: {
  autoComplete?: "current-password" | "new-password";
  help?: string;
  label: string;
  onChange: (value: string) => void;
  problem?: string | undefined;
  value: string;
}) {
  const id = useId();
  return (
    <Field {...(problem ? { "data-invalid": true } : {})}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <PasswordInput
        id={id}
        autoComplete={autoComplete}
        value={value}
        aria-invalid={problem ? true : undefined}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      {problem ? (
        <FieldError>{problem}</FieldError>
      ) : help ? (
        <FieldDescription>{help}</FieldDescription>
      ) : null}
    </Field>
  );
}

/** The browsers they are signed in on, and the way out of all but this one. */
export function Browsers({
  browsers,
  error,
  help,
  loading,
  onRetry,
  onSignOutOthers,
  signingOut,
}: {
  browsers: readonly SignedInBrowser[] | undefined;
  error: CallError;
  help: string;
  loading: boolean;
  onRetry: () => void;
  onSignOutOthers: () => Promise<CallError>;
  signingOut: boolean;
}) {
  return (
    <ProfileCard title="Where you are signed in" help={help}>
      <ListState error={error} loading={loading} onRetry={onRetry} />
      <ul className="grid gap-2">
        {(browsers ?? []).map(({ current, id, signedInAt }) => (
          <li
            key={id}
            className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b pb-2 last:border-b-0"
          >
            <span className="type-body">Signed in {when(signedInAt)}</span>
            {current ? <Badge variant="success">This browser</Badge> : null}
          </li>
        ))}
      </ul>
      {(browsers?.length ?? 0) > 1 ? (
        <div>
          <ConfirmButton
            variant="outline"
            disabled={signingOut}
            title="Sign out the other browsers?"
            ask="Every browser but this one is signed out at once, and needs the password to come back."
            confirmLabel="Sign them out"
            onConfirm={onSignOutOthers}
          >
            {signingOut ? "Signing out" : "Sign out the other browsers"}
          </ConfirmButton>
        </div>
      ) : null}
    </ProfileCard>
  );
}

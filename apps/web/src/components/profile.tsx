"use client";

import type { SignedInBrowser } from "@omari/core";

import {
  Children,
  type ReactNode,
  type SubmitEvent,
  useId,
  useState,
} from "react";

import { FactList } from "@/components/business/detail";
import {
  ConfirmButton,
  type CallError,
  ListState,
  when,
} from "@/components/business/shared";
import { EditActions } from "@/components/edit-part";
import { Face } from "@/components/face";
import { PictureField } from "@/components/picture-field";
import { ListSkeleton } from "@/components/skeletons";
import { Badge } from "@/components/ui/badge";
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

export interface PhotoCalls {
  onRemove: () => Promise<CallError>;
  onSend: (file: File) => Promise<CallError>;
}

/**
 * Who it is, over the cards. At the desk the cards stand in two stacks of
 * their own, so one that opens for a change moves only what is under it.
 */
export function ProfilePage({
  children,
  name,
  note,
  photo,
  photoUrl,
}: {
  children: ReactNode;
  name: string;
  note: string;
  /** How their photo is changed; left out where it is not theirs to change. */
  photo?: PhotoCalls;
  photoUrl: null | string | undefined;
}) {
  const cards = Children.toArray(children);
  const half = Math.ceil(cards.length / 2);
  const face = (
    <Face name={name} photoUrl={photoUrl} className="size-24 text-3xl" />
  );
  return (
    <div className="grid gap-4">
      <header className="panel flex flex-wrap items-center gap-x-6 gap-y-4">
        {photo ? (
          <div className="order-last sm:order-none">
            <PictureField
              round
              noun="photo"
              has={Boolean(photoUrl)}
              src={photoUrl ? `/api/v1${photoUrl}` : null}
              removeAsk="Your initials show in its place."
              {...photo}
            >
              {face}
            </PictureField>
          </div>
        ) : (
          face
        )}
        <div className="grid min-w-0 flex-1 basis-48 gap-0.5 sm:border-l sm:pl-6">
          <h1 className="type-page-title [overflow-wrap:anywhere]">{name}</h1>
          <p className="type-help [overflow-wrap:anywhere]">{note}</p>
        </div>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid min-w-0 gap-4">{cards.slice(0, half)}</div>
        <div className="grid min-w-0 gap-4">{cards.slice(half)}</div>
      </div>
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

/** Their facts, as they stand. */
export function Facts({
  rows,
}: {
  rows: readonly { label: string; value: ReactNode }[];
}) {
  return (
    <FactList rows={rows.map(({ label, value }) => [label, value] as const)} />
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Their name, and their email where they have one to give. */
export function DetailsForm({
  email,
  error,
  help,
  name,
  onCancel,
  onSave,
  saving,
}: {
  /** Left out where the email is not theirs to change. */
  email?: null | string;
  error: CallError;
  help: string;
  name: string;
  onCancel: () => void;
  onSave: (details: { email: null | string; name: string }) => void;
  saving: boolean;
}) {
  const id = useId();
  const [typed, setTyped] = useState(name);
  const [mail, setMail] = useState(email ?? "");
  const [problems, setProblems] = useState<{ email?: string; name?: string }>(
    {},
  );
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = { email: mail.trim() || null, name: typed.trim() };
    const found = {
      ...(next.name.length < 2 ? { name: "Enter your name." } : {}),
      ...(next.email && !EMAIL.test(next.email)
        ? { email: "Enter an email address, such as ama@example.com." }
        : {}),
    };
    setProblems(found);
    if (Object.keys(found).length === 0) onSave(next);
  };
  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <Field {...(problems.name ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-name`}>Your name</FieldLabel>
        <Input
          id={`${id}-name`}
          autoComplete="name"
          maxLength={80}
          placeholder="Ama Mensah"
          value={typed}
          aria-invalid={problems.name ? true : undefined}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
        />
        {problems.name ? (
          <FieldError>{problems.name}</FieldError>
        ) : (
          <FieldDescription>{help}</FieldDescription>
        )}
      </Field>
      {email === undefined ? null : (
        <Field {...(problems.email ? { "data-invalid": true } : {})}>
          <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
          <Input
            id={`${id}-email`}
            type="email"
            autoComplete="email"
            maxLength={254}
            placeholder="ama@example.com"
            value={mail}
            aria-invalid={problems.email ? true : undefined}
            onChange={(event) => {
              setMail(event.target.value);
            }}
          />
          {problems.email ? (
            <FieldError>{problems.email}</FieldError>
          ) : (
            <FieldDescription>
              If you have one. You still sign in with your phone number.
            </FieldDescription>
          )}
        </Field>
      )}
      <EditActions busy={saving} error={error} onCancel={onCancel} />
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
      <ListState
        error={error}
        loading={loading}
        onRetry={onRetry}
        skeleton={<ListSkeleton bare rows={2} lines={1} end="badge" />}
      />
      <ul className="grid gap-2">
        {(browsers ?? []).map(({ current, id, signedInAt }) => (
          <li
            key={id}
            className="list-line flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1"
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

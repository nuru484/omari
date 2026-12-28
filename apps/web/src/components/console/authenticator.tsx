"use client";

import type { AuthenticatorSecret } from "@omari/core";

import { type SubmitEvent, useId, useMemo, useState } from "react";

import {
  type CallError,
  ChangeError,
  errorCode,
} from "@/components/business/shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput as Password } from "@/components/ui/password-input";
import { qrPath } from "@omari/paper/qr";
import {
  useConfirmAuthenticatorMutation,
  useConsoleMeQuery,
  useRemoveAuthenticatorMutation,
  useStartAuthenticatorMutation,
} from "@/redux/console-api";

/** A wrong password here is only that: there is no phone number to doubt. */
function Problem({ error }: { error: CallError }) {
  return errorCode(error) === "INVALID_CREDENTIALS" ? (
    <Alert variant="destructive">
      <AlertDescription>That password is not right.</AlertDescription>
    </Alert>
  ) : (
    <ChangeError error={error} />
  );
}

function PasswordInput({
  onChange,
  value,
}: {
  onChange: (value: string) => void;
  value: string;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>Your password</FieldLabel>
      <Password
        id={id}
        autoComplete="current-password"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </Field>
  );
}

function CodeInput({
  help,
  label,
  onChange,
  value,
}: {
  help: string;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        autoComplete="one-time-code"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={11}
        placeholder="123456"
        value={value}
        onChange={(event) => {
          onChange(event.target.value.trim());
        }}
      />
      <FieldDescription>{help}</FieldDescription>
    </Field>
  );
}

function Secret({ secret, uri }: AuthenticatorSecret) {
  const qr = useMemo(() => qrPath(uri), [uri]);
  return (
    <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
      {/* Black on white whatever the theme, or a camera cannot read it. */}
      <svg
        role="img"
        aria-label="QR code to scan with your authenticator app"
        viewBox={`-2 -2 ${String(qr.size + 4)} ${String(qr.size + 4)}`}
        shapeRendering="crispEdges"
        className="size-44 rounded-control bg-white"
      >
        <path d={qr.path} fill="#000" />
      </svg>
      <div className="grid gap-2">
        <p className="type-body">
          Scan this with Google Authenticator, Authy or your password manager.
          If you cannot scan it, type in this key:
        </p>
        <p className="type-identifier select-all [overflow-wrap:anywhere]">
          {secret.match(/.{1,4}/g)?.join(" ")}
        </p>
      </div>
    </div>
  );
}

type Stage =
  | { codes: string[]; kind: "codes" }
  | { given: AuthenticatorSecret; kind: "scan" }
  | { kind: "add" }
  | { kind: "remove" }
  | { kind: "rest" };

/**
 * An operator's own second step at sign-in, which is theirs to have or not
 * (UI-SPEC 4.1 item 44). Adding it shows the recovery codes, once.
 */
export function Authenticator({ on }: { on: boolean }) {
  const me = useConsoleMeQuery();
  const [start, starting] = useStartAuthenticatorMutation();
  const [confirm, confirming] = useConfirmAuthenticatorMutation();
  const [remove, removing] = useRemoveAuthenticatorMutation();
  const [stage, setStage] = useState<Stage>({ kind: "rest" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const busy = starting.isLoading || confirming.isLoading || removing.isLoading;

  function go(next: Stage) {
    setPassword("");
    setCode("");
    starting.reset();
    confirming.reset();
    removing.reset();
    setStage(next);
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stage.kind === "add") {
      const { data } = await start({ password });
      if (data) go({ given: data, kind: "scan" });
    } else if (stage.kind === "scan") {
      const { data } = await confirm({ code });
      setCode("");
      if (data) {
        go({ codes: data.recoveryCodes, kind: "codes" });
        void me.refetch();
      }
    } else if (stage.kind === "remove") {
      const result = await remove({ code, password });
      setCode("");
      if (!result.error) {
        go({ kind: "rest" });
        void me.refetch();
      }
    }
  }

  return (
    <section className="panel grid min-w-0 content-start gap-4">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="type-section-title">Two-step sign-in</h2>
          <Badge variant={on ? "success" : "secondary"}>
            {on ? "On" : "Off"}
          </Badge>
        </div>
        <p className="type-help">
          {on
            ? "Signing in asks for your password, then a code from your authenticator app."
            : "Signing in asks for your password alone. Add an authenticator app and a stolen password is not enough to get in."}
        </p>
      </div>
      {stage.kind === "rest" ? (
        <div>
          <Button
            variant={on ? "outline" : "default"}
            onClick={() => {
              go({ kind: on ? "remove" : "add" });
            }}
          >
            {on ? "Turn it off" : "Set it up"}
          </Button>
        </div>
      ) : stage.kind === "codes" ? (
        <>
          <Alert variant="warning">
            <AlertTitle>Save your recovery codes now</AlertTitle>
            <AlertDescription>
              Each one signs you in once if you lose your authenticator. They
              are shown only this once. Keep them somewhere safe, away from your
              password.
            </AlertDescription>
          </Alert>
          <ul className="type-identifier grid grid-cols-2 gap-x-6 gap-y-2">
            {stage.codes.map((recoveryCode) => (
              <li key={recoveryCode} className="select-all">
                {recoveryCode}
              </li>
            ))}
          </ul>
          <div>
            <Button
              onClick={() => {
                go({ kind: "rest" });
              }}
            >
              I have saved them
            </Button>
          </div>
        </>
      ) : (
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            void submit(event);
          }}
        >
          <Problem
            error={starting.error ?? confirming.error ?? removing.error}
          />
          {stage.kind === "scan" ? <Secret {...stage.given} /> : null}
          {stage.kind === "scan" ? null : (
            <PasswordInput value={password} onChange={setPassword} />
          )}
          {stage.kind === "add" ? null : (
            <CodeInput
              label="Authenticator code"
              help={
                stage.kind === "scan"
                  ? "The six digits your app now shows for Omari Console."
                  : "The six digits your app shows, or one of your recovery codes."
              }
              value={code}
              onChange={setCode}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant={stage.kind === "remove" ? "destructive" : "default"}
              disabled={
                busy ||
                (stage.kind !== "scan" && password === "") ||
                (stage.kind !== "add" && code.length < 6)
              }
            >
              {busy
                ? "Checking"
                : stage.kind === "add"
                  ? "Continue"
                  : stage.kind === "scan"
                    ? "Turn it on"
                    : "Turn it off"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                go({ kind: "rest" });
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

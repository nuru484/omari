"use client";

import { zOperatorPassword } from "@omari/core";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type SubmitEvent, useId, useState } from "react";

import { HumanCheck, useHuman } from "@/components/human-check";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { shownError } from "@/lib/api-error";

/**
 * Where a sign-in form stands: the console signs in this way, to its own
 * realm.
 */
export interface StaffRealm {
  /** The name the authenticator app shows for this account. */
  authenticatorName: string;
  /** Where a finished sign-in leads. */
  home: string;
  signInHref: string;
  signInLabel: string;
}

/** What a sign-in answers: that a code is needed, or that it is done. */
export interface StaffSignInAnswer {
  step: "DONE" | "TOTP";
}

type Failure = Parameters<typeof shownError>[0];
type Outcome<T> =
  { data: T; error?: undefined } | { data?: undefined; error: Failure };

type Step = "code" | "credentials";

/**
 * UI-SPEC 4.1 item 44: email and password, then the authenticator's code
 * for whoever has turned one on in settings.
 */
export function StaffSignInForm({
  isLoading,
  realm,
  signIn,
}: {
  isLoading: boolean;
  realm: StaffRealm;
  signIn: (credentials: {
    code?: string;
    email: string;
    human?: string | undefined;
    password: string;
  }) => PromiseLike<Outcome<StaffSignInAnswer>>;
}) {
  const router = useRouter();
  const id = useId();
  const human = useHuman();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState("");
  const [usingRecovery, setUsingRecovery] = useState(false);
  const [step, setStep] = useState<Step>("credentials");
  const [problem, setProblem] = useState<string>();

  async function send(withCode?: string) {
    setProblem(undefined);
    const token = await human.take();
    if (token === null) return;
    const result = await signIn({
      human: token,
      email,
      password,
      ...(withCode === undefined ? {} : { code: withCode }),
    });
    if (result.data === undefined) {
      setProblem(shownError(result.error).message);
      setCode("");
      return;
    }
    const answer = result.data;
    if (answer.step === "TOTP") setStep("code");
    else router.replace(realm.home);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === "credentials") {
      if (!email.includes("@") || password === "") {
        setProblem("Enter your email and your password.");
        return;
      }
      void send();
    } else if (usingRecovery) void send(recovery);
    else if (code.length === 6) void send(code);
  }

  const codeField = (
    <Field>
      <FieldLabel htmlFor={`${id}-code`}>Authenticator code</FieldLabel>
      <InputOTP
        id={`${id}-code`}
        maxLength={6}
        value={code}
        onChange={setCode}
        onComplete={(full: string) => {
          void send(full);
        }}
        autoFocus
        autoComplete="one-time-code"
        inputMode="numeric"
        pattern="[0-9]*"
        disabled={isLoading}
      >
        <InputOTPGroup>
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <InputOTPSlot key={index} index={index} />
          ))}
        </InputOTPGroup>
      </InputOTP>
      <FieldDescription>
        The six digits your authenticator app shows for{" "}
        {realm.authenticatorName}.
      </FieldDescription>
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className="relative grid gap-5">
      <HumanCheck human={human} />
      {problem ? (
        <Alert variant="destructive">
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      ) : null}
      {step === "credentials" ? (
        <>
          <Field>
            <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
            <Input
              placeholder="ama@example.com"
              id={`${id}-email`}
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-password`}>Password</FieldLabel>
            <PasswordInput
              id={`${id}-password`}
              autoComplete="current-password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
            />
          </Field>
          <Button type="submit" disabled={isLoading}>
            {isLoading ? "Checking" : "Continue"}
          </Button>
        </>
      ) : (
        <>
          {usingRecovery ? (
            <Field>
              <FieldLabel htmlFor={`${id}-recovery`}>Recovery code</FieldLabel>
              <Input
                id={`${id}-recovery`}
                value={recovery}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="abcde-fghjk"
                onChange={(event) => {
                  setRecovery(event.target.value);
                }}
              />
              <FieldDescription>
                One of the codes you saved when you added your authenticator. It
                works once.
              </FieldDescription>
            </Field>
          ) : (
            codeField
          )}
          <Button
            type="submit"
            disabled={
              isLoading ||
              (usingRecovery ? recovery.length < 10 : code.length < 6)
            }
          >
            {isLoading ? "Checking" : "Sign in"}
          </Button>
          <Button
            type="button"
            variant="link"
            onClick={() => {
              setUsingRecovery((now) => !now);
              setProblem(undefined);
            }}
          >
            {usingRecovery
              ? "Use my authenticator instead"
              : "I do not have my authenticator"}
          </Button>
        </>
      )}
    </form>
  );
}

/** Someone new chooses their password with the one-time link they were given. */
export function StaffSetupForm({
  realm,
  setup,
  state,
}: {
  realm: StaffRealm;
  setup: (input: { password: string; token: string }) => unknown;
  state: { error?: Failure; isLoading: boolean; isSuccess: boolean };
}) {
  const id = useId();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [problem, setProblem] = useState<{ again?: string; password?: string }>(
    {},
  );

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = zOperatorPassword.safeParse(password);
    const found = {
      ...(parsed.success
        ? {}
        : { password: `${parsed.error.issues[0]?.message ?? "Too short"}.` }),
      ...(parsed.success && again !== password
        ? { again: "The two passwords are not the same." }
        : {}),
    };
    setProblem(found);
    if (Object.keys(found).length === 0) void setup({ password, token });
  };

  if (state.isSuccess)
    return (
      <div className="grid gap-4">
        <Alert variant="success">
          <AlertTitle>Your password is set</AlertTitle>
          <AlertDescription>
            Sign in next. You can add an authenticator app in Settings, for a
            code at every sign-in as well.
          </AlertDescription>
        </Alert>
        <Link
          href={realm.signInHref}
          className="type-body font-semibold text-primary-strong underline underline-offset-4"
        >
          {realm.signInLabel}
        </Link>
      </div>
    );
  if (!token)
    return (
      <Alert variant="destructive">
        <AlertTitle>This link is not complete</AlertTitle>
        <AlertDescription>
          Open the whole link you were given, or ask an administrator for a new
          one.
        </AlertDescription>
      </Alert>
    );

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{shownError(state.error).message}</AlertDescription>
        </Alert>
      ) : null}
      <Field {...(problem.password ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-password`}>New password</FieldLabel>
        <PasswordInput
          id={`${id}-password`}
          autoComplete="new-password"
          value={password}
          aria-invalid={problem.password ? true : undefined}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
        {problem.password ? (
          <FieldError>{problem.password}</FieldError>
        ) : (
          <FieldDescription>At least 12 characters.</FieldDescription>
        )}
      </Field>
      <Field {...(problem.again ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-again`}>The same password again</FieldLabel>
        <PasswordInput
          id={`${id}-again`}
          autoComplete="new-password"
          value={again}
          aria-invalid={problem.again ? true : undefined}
          onChange={(event) => {
            setAgain(event.target.value);
          }}
        />
        {problem.again ? <FieldError>{problem.again}</FieldError> : null}
      </Field>
      <Button type="submit" disabled={state.isLoading}>
        {state.isLoading ? "Saving" : "Set password"}
      </Button>
    </form>
  );
}

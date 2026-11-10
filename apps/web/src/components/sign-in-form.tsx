"use client";

import { localPhone, type OtpSent, secondsUntil, zPhone } from "@omari/core";
import { useRouter } from "next/navigation";
import { type SubmitEvent, useEffect, useId, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { shownError } from "@/lib/api-error";
import { useSignInMutation } from "@/redux/auth-api";

/** Ticks once a second while a resend timer is running. */
function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [running]);
  return now;
}

/**
 * UI-SPEC 4.1 item 38: phone and password, then the code texted to the
 * number when this browser is new for the account. Signing in opens /app.
 */
export function SignInForm() {
  const router = useRouter();
  const id = useId();
  const [signIn, { isLoading }] = useSignInMutation();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [sent, setSent] = useState<null | OtpSent>(null);
  const [code, setCode] = useState("");
  const [phoneProblem, setPhoneProblem] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const now = useNow(sent !== null);
  const wait = sent ? secondsUntil(sent.resendAt, now) : 0;

  async function send(withCode?: string) {
    setProblem(undefined);
    const result = await signIn({
      password,
      phone,
      ...(withCode === undefined ? {} : { code: withCode }),
    });
    if (result.error) {
      setProblem(shownError(result.error).message);
      setCode("");
      return;
    }
    if (result.data.step === "CODE") {
      setSent({
        expiresAt: result.data.expiresAt,
        resendAt: result.data.resendAt,
      });
      return;
    }
    router.replace("/app");
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sent) {
      if (code.length === 6) void send(code);
      return;
    }
    const valid = zPhone.safeParse(phone).success;
    setPhoneProblem(
      valid ? undefined : "Enter a Ghana phone number, like 024 123 4567.",
    );
    if (!valid) return;
    if (password === "") {
      setProblem("Enter your password.");
      return;
    }
    void send();
  }

  const parsedPhone = zPhone.safeParse(phone);
  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      {problem ? (
        <Alert variant="destructive">
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      ) : null}
      {sent ? (
        <>
          <p className="type-body">
            This browser is new for your account. Enter the 6-digit code we sent
            to{" "}
            <span className="font-semibold whitespace-nowrap">
              {parsedPhone.success ? localPhone(parsedPhone.data) : phone}
            </span>
            .
          </p>
          <Field>
            <FieldLabel htmlFor={`${id}-code`}>Code</FieldLabel>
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
              Omari will never ask for your mobile money PIN.
            </FieldDescription>
          </Field>
          <Button type="submit" disabled={isLoading || code.length < 6}>
            {isLoading ? "Checking" : "Sign in"}
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {wait > 0 ? (
              <p className="type-help" aria-live="off">
                You can ask for a new code in {wait}{" "}
                {wait === 1 ? "second" : "seconds"}.
              </p>
            ) : (
              <Button
                type="button"
                variant="link"
                disabled={isLoading}
                onClick={() => {
                  setCode("");
                  void send();
                }}
              >
                Send the code again
              </Button>
            )}
            <Button
              type="button"
              variant="link"
              disabled={isLoading}
              onClick={() => {
                setSent(null);
                setCode("");
                setProblem(undefined);
              }}
            >
              Use a different number
            </Button>
          </div>
        </>
      ) : (
        <>
          <Field {...(phoneProblem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-phone`}>Phone number</FieldLabel>
            <Input
              id={`${id}-phone`}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="024 123 4567"
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
              }}
              aria-invalid={phoneProblem ? true : undefined}
            />
            {phoneProblem ? <FieldError>{phoneProblem}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-password`}>Password</FieldLabel>
            <Input
              id={`${id}-password`}
              name="password"
              type={shown ? "text" : "password"}
              autoComplete="current-password"
              autoCapitalize="none"
              spellCheck={false}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
            />
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${id}-show`}
                checked={shown}
                onCheckedChange={(checked) => {
                  setShown(checked);
                }}
              />
              <Label htmlFor={`${id}-show`}>Show password</Label>
            </div>
          </Field>
          <Button type="submit" disabled={isLoading}>
            {isLoading ? "Signing in" : "Sign in"}
          </Button>
          <p className="type-help">
            Forgot your password? Reset it in the Omari app on your phone.
          </p>
        </>
      )}
    </form>
  );
}

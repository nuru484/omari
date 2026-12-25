"use client";

import {
  BUSINESS_CATEGORIES,
  type BusinessCategory,
  localPhone,
  type OtpSent,
  PAYER_NETWORKS,
  type PayerNetwork,
  secondsUntil,
  zPassword,
  zPhone,
} from "@omari/core";
import { ArrowRight, Check, PartyPopper } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SubmitEvent, useEffect, useId, useState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, ButtonLink } from "@/components/ui/button";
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
import { Skeleton } from "@/components/ui/skeleton";
import { shownError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import {
  useMeQuery,
  useRequestSignUpCodeMutation,
  useSignUpMutation,
  useTermsQuery,
} from "@/redux/auth-api";
import {
  useMembershipsQuery,
  useStartBusinessMutation,
} from "@/redux/business-api";

const CATEGORY_WORDS: Record<BusinessCategory, string> = {
  FOOD: "Food",
  MARKET: "Market trader",
  OTHER: "Other",
  PHARMACY: "Pharmacy or chemical shop",
  RETAIL: "Shop",
};
const NETWORK_WORDS: Record<PayerNetwork, string> = {
  AT: "AT",
  MTN: "MTN",
  TELECEL: "Telecel",
};

const STEPS = ["Your number", "Your password", "Your shop"] as const;

/** Where a visitor is in signing up; a signed-in person starts at the shop. */
export type StartStep = "CODE" | "DONE" | "PHONE" | "SHOP";

/** Which of the three steps is being done, for the marks above the form. */
export const stepIndex = (step: StartStep): number =>
  ({ CODE: 1, DONE: 3, PHONE: 0, SHOP: 2 })[step];

function Progress({ step }: { step: StartStep }) {
  const at = stepIndex(step);
  return (
    <ol className="flex items-center gap-2" aria-label="Steps">
      {STEPS.map((label, index) => (
        <li
          key={label}
          aria-current={index === at ? "step" : undefined}
          className="flex flex-1 items-center gap-2"
        >
          <span
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-full border text-xs font-bold transition-surface",
              index < at && "border-success bg-success text-white",
              index === at &&
                "border-primary bg-primary text-primary-foreground",
              index > at && "border-border-strong text-muted-foreground",
            )}
          >
            {index < at ? (
              <Check aria-hidden className="size-3.5" strokeWidth={3} />
            ) : (
              index + 1
            )}
          </span>
          <span
            className={cn(
              "type-help hidden sm:inline",
              index === at && "font-semibold text-foreground",
            )}
          >
            {label}
          </span>
          {index < STEPS.length - 1 ? (
            <span
              aria-hidden
              className={cn(
                "h-px flex-1 transition-surface",
                index < at ? "bg-success" : "bg-border",
              )}
            />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** A choice among a few, each a card to press. */
function Cards<T extends string>({
  columns,
  label,
  onChange,
  options,
  value,
}: {
  columns: string;
  label: string;
  onChange: (value: T) => void;
  options: readonly { label: string; value: T }[];
  value: null | T;
}) {
  const id = useId();
  return (
    <fieldset className="grid gap-2">
      <legend className="type-field-label mb-2">{label}</legend>
      <div className={cn("grid gap-2", columns)}>
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "type-body flex min-h-11 cursor-pointer items-center justify-center rounded-control border px-3 py-2 text-center font-medium transition-surface has-focus-visible:outline-2 has-focus-visible:outline-primary",
              value === option.value
                ? "border-primary bg-primary-tint text-primary-strong"
                : "border-border-strong bg-card hover:bg-muted",
            )}
          >
            <input
              type="radio"
              name={id}
              className="sr-only"
              checked={value === option.value}
              onChange={() => {
                onChange(option.value);
              }}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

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
 * Signing up on the web (design 7.2): the number and its code, a password,
 * then the shop's name, what it sells and the number's network. The shop
 * sells at once; the phone app is where the selling is done.
 */
export function StartForm({
  appUrl,
  phone: given = "",
}: {
  appUrl: null | string;
  /** A number typed before arriving, on the home page. */
  phone?: string;
}) {
  const id = useId();
  const router = useRouter();
  const me = useMeQuery();
  const memberships = useMembershipsQuery(undefined, { skip: !me.data });
  const terms = useTermsQuery();
  const [requestCode, requesting] = useRequestSignUpCodeMutation();
  const [signUp, signingUp] = useSignUpMutation();
  const [startBusiness, starting] = useStartBusinessMutation();

  const [phone, setPhone] = useState(given);
  const [sent, setSent] = useState<null | OtpSent>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<BusinessCategory | null>(null);
  const [network, setNetwork] = useState<null | PayerNetwork>(null);
  const [agreed, setAgreed] = useState(false);
  const [started, setStarted] = useState<null | string>(null);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string>();
  const now = useNow(sent !== null && !me.data);
  const wait = sent ? secondsUntil(sent.resendAt, now) : 0;

  // Someone who already has a business has nothing to start here.
  const owns = memberships.data?.some((m) => m.status !== "CLOSED") ?? false;
  useEffect(() => {
    if (owns && started === null) router.replace("/app");
  }, [owns, router, started]);

  const step: StartStep = started
    ? "DONE"
    : me.data
      ? "SHOP"
      : sent
        ? "CODE"
        : "PHONE";
  const parsedPhone = zPhone.safeParse(phone);
  const number = me.data
    ? localPhone(me.data.person.phone)
    : parsedPhone.success
      ? localPhone(parsedPhone.data)
      : phone;
  const busy =
    requesting.isLoading || signingUp.isLoading || starting.isLoading;

  async function sendCode() {
    setProblem(undefined);
    if (!parsedPhone.success) {
      setProblems({ phone: "Enter a Ghana phone number, like 024 123 4567." });
      return;
    }
    setProblems({});
    const result = await requestCode(parsedPhone.data);
    if (result.error) setProblem(shownError(result.error).message);
    else setSent(result.data);
  }

  async function createAccount() {
    setProblem(undefined);
    const checked = zPassword.safeParse(password);
    if (code.length < 6 || !checked.success) {
      setProblems({
        ...(code.length < 6 ? { code: "Enter the 6-digit code." } : {}),
        ...(checked.success
          ? {}
          : {
              password: `${checked.error.issues[0]?.message ?? "Choose another password"}.`,
            }),
      });
      return;
    }
    setProblems({});
    if (!parsedPhone.success) return;
    const result = await signUp({ code, password, phone: parsedPhone.data });
    if (result.error) {
      setProblem(shownError(result.error).message);
      setCode("");
    }
  }

  async function openShop() {
    setProblem(undefined);
    const trimmed = name.trim();
    const version = terms.data?.version;
    if (trimmed.length < 2 || !category || !network || !agreed || !version) {
      setProblems({
        ...(trimmed.length < 2
          ? { name: "Enter the name of your business." }
          : {}),
        ...(category ? {} : { category: "Choose what you sell." }),
        ...(network ? {} : { network: `Choose the network of ${number}.` }),
        ...(agreed ? {} : { agreed: "Agree to the terms to carry on." }),
      });
      return;
    }
    setProblems({});
    const result = await startBusiness({
      category,
      name: trimmed,
      network,
      termsVersion: version,
    });
    if (result.error) {
      setProblem(shownError(result.error).message);
      // If the terms changed meanwhile, the new ones are agreed to afresh.
      setAgreed(false);
      void terms.refetch();
      return;
    }
    setStarted(result.data.businessId);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === "PHONE") void sendCode();
    else if (step === "CODE") void createAccount();
    else if (step === "SHOP") void openShop();
  }

  if (me.isLoading || (me.data && memberships.isLoading) || owns)
    if (started === null)
      return (
        <div role="status" aria-label="Loading" className="grid gap-4">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      );

  if (step === "DONE" && started)
    return (
      <div className="page-enter grid justify-items-start gap-5">
        <span className="grid size-14 place-items-center rounded-2xl bg-success-tint text-success">
          <PartyPopper aria-hidden className="size-7" />
        </span>
        <div className="grid gap-2">
          <h2 className="type-page-title">{name.trim()} is open on Omari</h2>
          <p className="type-body text-muted-foreground">
            You can sell from today. Selling is done in the Omari app on your
            Android phone: sign in there with {number} and your password. This
            website is where you see reports and manage your shop.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {appUrl ? (
            <ButtonLink href={appUrl}>Get the Android app</ButtonLink>
          ) : null}
          <ButtonLink
            href={`/app/b/${started}/home`}
            variant={appUrl ? "outline" : "default"}
          >
            Open your dashboard
            <ArrowRight aria-hidden />
          </ButtonLink>
        </div>
        <p className="type-help">
          In the next few days, open Verify in the app and send your Ghana Card
          and a few details, so Omari can verify your business.
        </p>
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <Progress step={step} />
      {problem ? (
        <Alert variant="destructive">
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      ) : null}

      {step === "PHONE" ? (
        <div key="phone" className="page-enter grid gap-5">
          <div className="grid gap-1.5">
            <h2 className="type-page-title">Start selling with Omari</h2>
            <p className="type-body text-muted-foreground">
              Give the number you use for mobile money. We text it a code to
              make sure it is yours.
            </p>
          </div>
          <Field {...(problems.phone ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-phone`}>Phone number</FieldLabel>
            <Input
              id={`${id}-phone`}
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              autoFocus
              placeholder="024 123 4567"
              value={phone}
              onChange={(event) => {
                setPhone(event.target.value);
              }}
              aria-invalid={problems.phone ? true : undefined}
            />
            {problems.phone ? <FieldError>{problems.phone}</FieldError> : null}
          </Field>
          <Button type="submit" disabled={busy}>
            {busy ? "Sending the code" : "Send me the code"}
          </Button>
          <p className="type-help">
            Already have an account?{" "}
            <Link
              href="/app/sign-in"
              className="font-semibold text-primary-strong underline underline-offset-4"
            >
              Sign in
            </Link>
          </p>
        </div>
      ) : null}

      {step === "CODE" ? (
        <div key="code" className="page-enter grid gap-5">
          <div className="grid gap-1.5">
            <h2 className="type-page-title">Check your messages</h2>
            <p className="type-body text-muted-foreground">
              Enter the 6-digit code we sent to{" "}
              <span className="font-semibold whitespace-nowrap text-foreground">
                {number}
              </span>
              , and choose a password.
            </p>
          </div>
          <Field {...(problems.code ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-code`}>Code</FieldLabel>
            <InputOTP
              id={`${id}-code`}
              maxLength={6}
              value={code}
              onChange={setCode}
              autoFocus
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]*"
              disabled={busy}
            >
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((index) => (
                  <InputOTPSlot key={index} index={index} />
                ))}
              </InputOTPGroup>
            </InputOTP>
            {problems.code ? <FieldError>{problems.code}</FieldError> : null}
          </Field>
          <Field {...(problems.password ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-password`}>
              Choose a password
            </FieldLabel>
            <Input
              id={`${id}-password`}
              name="password"
              type={shown ? "text" : "password"}
              autoComplete="new-password"
              autoCapitalize="none"
              spellCheck={false}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
              aria-invalid={problems.password ? true : undefined}
            />
            {problems.password ? (
              <FieldError>{problems.password}</FieldError>
            ) : (
              <FieldDescription>
                At least 8 characters, with letters and a number. Not your
                mobile money PIN: Omari never asks for that.
              </FieldDescription>
            )}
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
          <Button type="submit" disabled={busy}>
            {busy ? "Creating your account" : "Create my account"}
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
                disabled={busy}
                onClick={() => {
                  setCode("");
                  void sendCode();
                }}
              >
                Send the code again
              </Button>
            )}
            <Button
              type="button"
              variant="link"
              disabled={busy}
              onClick={() => {
                setSent(null);
                setCode("");
                setProblem(undefined);
                setProblems({});
              }}
            >
              Use a different number
            </Button>
          </div>
        </div>
      ) : null}

      {step === "SHOP" ? (
        <div key="shop" className="page-enter grid gap-5">
          <div className="grid gap-1.5">
            <h2 className="type-page-title">Tell us about your shop</h2>
            <p className="type-body text-muted-foreground">
              One last step, then you can sell.
            </p>
          </div>
          <Field {...(problems.name ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-name`}>Business name</FieldLabel>
            <Input
              id={`${id}-name`}
              name="organization"
              autoComplete="organization"
              autoFocus
              maxLength={120}
              placeholder="Adwoa's Provisions"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
              aria-invalid={problems.name ? true : undefined}
            />
            {problems.name ? (
              <FieldError>{problems.name}</FieldError>
            ) : (
              <FieldDescription>
                Customers see this name when they pay you.
              </FieldDescription>
            )}
          </Field>
          <div className="grid gap-1.5">
            <Cards
              columns="grid-cols-2 sm:grid-cols-3"
              label="What do you sell?"
              options={BUSINESS_CATEGORIES.map((value) => ({
                label: CATEGORY_WORDS[value],
                value,
              }))}
              value={category}
              onChange={setCategory}
            />
            {problems.category ? (
              <FieldError>{problems.category}</FieldError>
            ) : null}
          </div>
          <div className="grid gap-1.5">
            <Cards
              columns="grid-cols-3"
              label={`Which network is ${number} on?`}
              options={PAYER_NETWORKS.map((value) => ({
                label: NETWORK_WORDS[value],
                value,
              }))}
              value={network}
              onChange={setNetwork}
            />
            {problems.network ? (
              <FieldError>{problems.network}</FieldError>
            ) : (
              <p className="type-help">
                Mobile money from your customers is paid to this number. You can
                change the wallet later.
              </p>
            )}
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-start gap-2.5">
              <Checkbox
                id={`${id}-agree`}
                className="mt-0.5"
                checked={agreed}
                onCheckedChange={(checked) => {
                  setAgreed(checked);
                }}
              />
              <Label htmlFor={`${id}-agree`} className="leading-snug">
                <span>
                  I have read and agree to Omari&apos;s{" "}
                  <Link
                    href="/terms"
                    target="_blank"
                    className="font-semibold text-primary-strong underline underline-offset-4"
                  >
                    terms
                  </Link>{" "}
                  and{" "}
                  <Link
                    href="/privacy"
                    target="_blank"
                    className="font-semibold text-primary-strong underline underline-offset-4"
                  >
                    privacy notice
                  </Link>
                  .
                </span>
              </Label>
            </div>
            {problems.agreed ? (
              <FieldError>{problems.agreed}</FieldError>
            ) : null}
            {terms.isError ? (
              <p className="type-help text-warning">
                Omari&apos;s terms could not be loaded, so a shop cannot be
                started just now. Try again shortly.
              </p>
            ) : null}
          </div>
          <Button type="submit" disabled={busy || !terms.data}>
            {busy ? "Opening your shop" : "Start selling"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

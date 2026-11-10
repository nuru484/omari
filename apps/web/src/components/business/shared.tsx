"use client";

import type { DeviceStatus, MemberRole } from "@omari/core";
import type { SerializedError } from "@reduxjs/toolkit";
import type { FetchBaseQueryError } from "@reduxjs/toolkit/query";

import { type ReactNode, useEffect, useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Skeleton } from "@/components/ui/skeleton";
import { shownError } from "@/lib/api-error";
import {
  useRequestStepUpMutation,
  useVerifyStepUpMutation,
} from "@/redux/business-api";

export type CallError = FetchBaseQueryError | SerializedError | undefined;

const ROLE_WORDS: Record<MemberRole, string> = {
  CASHIER: "Cashier",
  MANAGER: "Manager",
  OWNER: "Owner",
  STOCK_KEEPER: "Stock keeper",
};
export const roleWord = (role: MemberRole): string => ROLE_WORDS[role];

/** What a role can do, in plain words, for whoever is choosing one. */
export const ROLE_MEANS: Record<Exclude<MemberRole, "OWNER">, string> = {
  CASHIER: "Sells, takes payments and adds customers.",
  MANAGER:
    "Runs the branches: stock, reports, returns, staff and phones. Cannot change payouts or branches.",
  STOCK_KEEPER: "Receives, counts and moves stock. Does not sell.",
};

export const DEVICE_WORDS: Record<DeviceStatus, string> = {
  ACTIVE: "Working",
  PENDING: "Waiting for approval",
  REVOKED: "Removed",
};

/** The code of a failed call, to branch on. */
export const errorCode = (error: CallError): string | undefined =>
  shownError(error).code;

/** A list that is loading, could not be read, or holds nothing yet. */
export function ListState({
  empty,
  error,
  loading,
  onRetry,
}: {
  /** The one sentence for an empty list; its main action stays beside it. */
  empty?: string | undefined;
  error: CallError;
  loading: boolean;
  onRetry: () => void;
}) {
  if (error)
    return (
      <Alert variant="destructive">
        <AlertTitle>We could not load this</AlertTitle>
        <AlertDescription>{shownError(error).message}</AlertDescription>
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          Try again
        </Button>
      </Alert>
    );
  if (loading)
    return (
      <div role="status" aria-label="Loading" className="grid gap-2">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  return empty ? <p className="type-help py-6">{empty}</p> : null;
}

/** The sentence for a failed change, inside the dialog that made it. */
export function ChangeError({ error }: { error: CallError }) {
  if (!error) return null;
  return (
    <Alert variant="destructive">
      <AlertDescription>{shownError(error).message}</AlertDescription>
    </Alert>
  );
}

/**
 * Asks once, in plain words, before a change that is hard to undo (UI-SPEC
 * 3.6). It stays open while the change runs and when it fails, with why.
 */
export function Confirm({
  children,
  confirmLabel,
  destructive = false,
  onClose,
  onConfirm,
  title,
}: {
  /** What will happen, naming the person or thing. */
  children: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  onClose: () => void;
  /** Runs the change; resolves to the call's error, if it failed. */
  onConfirm: () => Promise<CallError>;
  title: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CallError>();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <ChangeError error={error} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />} disabled={busy}>
            Cancel
          </DialogClose>
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(undefined);
              void onConfirm().then((failed) => {
                setBusy(false);
                if (failed) setError(failed);
                else onClose();
              });
            }}
          >
            {busy ? "Working" : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Asks for the code a sensitive change needs (design 6.2): it is texted to
 * the signed-in person's own number, and `onConfirmed` runs once it is right.
 */
export function StepUp({
  onClose,
  onConfirmed,
}: {
  onClose: () => void;
  onConfirmed: () => void;
}) {
  const [request, requested] = useRequestStepUpMutation();
  const [verify, verified] = useVerifyStepUpMutation();
  const [code, setCode] = useState("");
  // One code per opening, though a development build runs effects twice.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void request();
  }, [request]);
  const submit = (full: string) => {
    void verify(full).then((result) => {
      if (result.error) setCode("");
      else onConfirmed();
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
        <DialogHeader>
          <DialogTitle>Confirm it is you</DialogTitle>
          <DialogDescription>
            This is a sensitive change. Enter the 6-digit code we sent to your
            own phone number.
          </DialogDescription>
        </DialogHeader>
        <ChangeError error={requested.error ?? verified.error} />
        <Field>
          <FieldLabel htmlFor="step-up-code">Code</FieldLabel>
          <InputOTP
            id="step-up-code"
            maxLength={6}
            value={code}
            onChange={setCode}
            onComplete={submit}
            autoFocus
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]*"
            disabled={verified.isLoading}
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
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button
            variant="link"
            disabled={requested.isLoading}
            onClick={() => {
              void request();
            }}
          >
            Send the code again
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const two = (n: number) => String(n).padStart(2, "0");

/** "9 Nov 2026, 14:05", in the reader's own time. */
export function when(iso: null | string): string {
  if (!iso) return "";
  const at = new Date(iso);
  return `${String(at.getDate())} ${MONTHS[at.getMonth()] ?? ""} ${String(at.getFullYear())}, ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/**
 * The way through a list the API hands over a page at a time: on to the
 * next page, and back to the first once past it.
 */
export function Pager({
  after,
  busy,
  next,
  onPage,
  words,
}: {
  after: string | undefined;
  busy: boolean;
  next: null | string | undefined;
  onPage: (after: string | undefined) => void;
  words: { first: string; more: string };
}) {
  if (!after && !next) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {after ? (
        <Button
          variant="outline"
          onClick={() => {
            onPage(undefined);
          }}
        >
          {words.first}
        </Button>
      ) : null}
      {next ? (
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            onPage(next);
          }}
        >
          {words.more}
        </Button>
      ) : null}
    </div>
  );
}

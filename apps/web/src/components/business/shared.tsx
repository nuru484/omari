"use client";

import type { BrandingView, DeviceStatus, MemberRole } from "@omari/core";
import type { SerializedError } from "@reduxjs/toolkit";
import type { FetchBaseQueryError } from "@reduxjs/toolkit/query";

import { ChevronLeft, ChevronRight, ChevronsLeft, Inbox } from "lucide-react";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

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
import { SelectField } from "@/components/ui/select-field";
import { PAGE_SIZES, setPageSize, usePageSize } from "@/hooks/use-page-size";
import { shownError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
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
  skeleton,
}: {
  /** The one sentence for an empty list; its main action stays beside it. */
  empty?: string | undefined;
  error: CallError;
  loading: boolean;
  onRetry: () => void;
  /** The shape of what is coming, from `components/skeletons`. */
  skeleton: ReactNode;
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
  if (loading) return skeleton;
  return empty ? (
    <div className="grid justify-items-center gap-4 px-5 py-10 text-center">
      <span
        aria-hidden
        className="grid size-24 place-items-center rounded-full bg-muted text-muted-foreground"
      >
        <Inbox className="size-10" strokeWidth={1.25} />
      </span>
      <p className="type-body max-w-md text-muted-foreground">{empty}</p>
    </div>
  ) : null;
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

/** A business's own logo, or its first letter until it has one. */
export function BusinessLogo({
  brand,
  className,
  name,
}: {
  brand: BrandingView | undefined;
  className?: string;
  name: string;
}) {
  return brand?.logoUrl ? (
    // Kept by the API at the size it is shown; nothing for next/image to do.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/v1${brand.logoUrl}`}
      alt={`${name}'s logo`}
      className={cn("flex-none rounded-control object-contain", className)}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        "grid flex-none place-items-center rounded-control bg-primary-tint font-display font-bold text-primary-strong",
        className,
      )}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** A button that asks before it does what cannot be taken back. */
export function ConfirmButton({
  ask,
  confirmLabel,
  onConfirm,
  title,
  ...button
}: Omit<ComponentProps<typeof Button>, "onClick" | "title"> & {
  /** What will happen, in a sentence. */
  ask: string;
  confirmLabel: string;
  onConfirm: () => Promise<CallError>;
  title: string;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button
        {...button}
        onClick={() => {
          setAsking(true);
        }}
      />
      {asking ? (
        <Confirm
          title={title}
          confirmLabel={confirmLabel}
          destructive
          onClose={() => {
            setAsking(false);
          }}
          onConfirm={onConfirm}
        >
          {ask}
        </Confirm>
      ) : null}
    </>
  );
}

/** Asks before signing out, wherever that is offered. */
export function ConfirmSignOut({
  onClose,
  onSignOut,
}: {
  onClose: () => void;
  onSignOut: () => Promise<unknown>;
}) {
  return (
    <Confirm
      title="Sign out of Omari?"
      confirmLabel="Sign out"
      destructive
      onClose={onClose}
      onConfirm={async () => {
        await onSignOut();
        return undefined;
      }}
    >
      You will need your password to sign in again on this browser.
    </Confirm>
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

const PAGER =
  "grid size-10 cursor-pointer place-items-center border bg-card first:rounded-l-control last:rounded-r-control transition-surface outline-none hover:bg-muted focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40";

/**
 * The way through a list the API hands over a page at a time: back, on,
 * and how many rows a page holds, which every list then keeps to. Nothing
 * is drawn under a list too short to need any of it.
 */
export function Pager({
  after,
  busy,
  next,
  onPage,
  shown,
  words,
}: {
  after: string | undefined;
  busy: boolean;
  next: null | string | undefined;
  onPage: (after: string | undefined) => void;
  /** How many rows are on this page. */
  shown: number;
  words: { first: string; more: string };
}) {
  const id = useId();
  const size = usePageSize();
  // Where each page before this one began; the first begins at nothing.
  const [before, setBefore] = useState<(string | undefined)[]>([]);
  // A filter that changed took the list back to its start.
  const past = after ? before : [];
  if (!after && !next && shown <= PAGE_SIZES[0]) return null;
  return (
    <nav
      aria-label={words.more}
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 print:hidden"
    >
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="type-help">
          Rows a page
        </label>
        <SelectField
          id={id}
          className="w-20"
          value={String(size)}
          onChange={(chosen) => {
            setPageSize(Number(chosen));
            onPage(undefined);
          }}
        >
          {PAGE_SIZES.map((one) => (
            <option key={one} value={String(one)}>
              {one}
            </option>
          ))}
        </SelectField>
      </div>
      <div className="flex items-center gap-3">
        <p className="type-help">Page {past.length + 1}</p>
        <div className="flex">
          <button
            type="button"
            aria-label={words.first}
            title={words.first}
            disabled={!after}
            className={PAGER}
            onClick={() => {
              onPage(undefined);
            }}
          >
            <ChevronsLeft aria-hidden className="size-5" />
          </button>
          <button
            type="button"
            aria-label="The page before"
            title="The page before"
            disabled={busy || !after}
            className={cn(PAGER, "-ml-px")}
            onClick={() => {
              setBefore(past.slice(0, -1));
              onPage(past.at(-1));
            }}
          >
            <ChevronLeft aria-hidden className="size-5" />
          </button>
          <button
            type="button"
            aria-label={words.more}
            title={words.more}
            disabled={busy || !next}
            className={cn(PAGER, "-ml-px")}
            onClick={() => {
              if (!next) return;
              setBefore([...past, after]);
              onPage(next);
            }}
          >
            <ChevronRight aria-hidden className="size-5" />
          </button>
        </div>
      </div>
    </nav>
  );
}

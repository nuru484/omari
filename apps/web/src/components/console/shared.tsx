"use client";

import { type SubmitEvent, useId, useState } from "react";

import { type CallError, ChangeError } from "@/components/business/shared";

// Shared with the owner web, which keeps them.
export { Pager, when } from "@/components/business/shared";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

/** How long ago, in the largest unit that fits: "3 days", "5 hours", "12 minutes". */
export function age(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  const [count, unit] =
    minutes >= 2880
      ? [Math.floor(minutes / 1440), "days"]
      : minutes >= 120
        ? [Math.floor(minutes / 60), "hours"]
        : [minutes, "minutes"];
  return `${String(count)} ${count === 1 ? unit.slice(0, -1) : unit}`;
}

const STATUS_WORDS: Record<string, string> = {
  APPROVED: "Verified",
  CLOSED: "Closed",
  DRAFT: "Trading, details not sent",
  IN_REVIEW: "In review",
  NEEDS_INFO: "More information asked",
  REJECTED: "Turned away",
  SUBMITTED: "Details sent",
  SUSPENDED: "Suspended",
};
export const statusWord = (status: string): string =>
  STATUS_WORDS[status] ?? status;

export const statusVariant = (
  status: string,
): "destructive" | "info" | "secondary" | "success" | "warning" =>
  status === "APPROVED"
    ? "success"
    : status === "SUSPENDED" || status === "REJECTED"
      ? "destructive"
      : status === "SUBMITTED" || status === "IN_REVIEW"
        ? "warning"
        : status === "NEEDS_INFO"
          ? "info"
          : "secondary";

const CATEGORY_WORDS: Record<string, string> = {
  FOOD: "Food",
  MARKET: "Market trader",
  OTHER: "Other",
  PHARMACY: "Pharmacy or chemical shop",
  RETAIL: "Shop",
};
export const categoryWord = (category: string): string =>
  CATEGORY_WORDS[category] ?? category;

/**
 * Asks an operator why (UI-SPEC 4.1 items 48, 51, 52): the reason is kept
 * in the audit trail, where the merchant sees it too. It stays open while
 * the action runs and when it fails, with why.
 */
export function ReasonDialog({
  children,
  confirmLabel,
  destructive = false,
  help = "Kept in the audit trail. The business can see it.",
  label = "Reason",
  onClose,
  onConfirm,
  title,
}: {
  /** What will happen, and who will see the reason. */
  children: string;
  confirmLabel: string;
  destructive?: boolean;
  /** Who will read what is typed. */
  help?: string;
  label?: string;
  onClose: () => void;
  /** Runs the action; resolves to the call's error, if it failed. */
  onConfirm: (reason: string) => Promise<CallError>;
  title: string;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string>();
  const [error, setError] = useState<CallError>();
  const [busy, setBusy] = useState(false);

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reason.trim().length < 5) {
      setProblem("Say why, in a few words.");
      return;
    }
    setBusy(true);
    setProblem(undefined);
    setError(undefined);
    void onConfirm(reason.trim()).then((failed) => {
      setBusy(false);
      if (failed) setError(failed);
      else onClose();
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              {title}
            </DialogTitle>
            <DialogDescription>{children}</DialogDescription>
          </DialogHeader>
          <ChangeError error={error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>{label}</FieldLabel>
            <Textarea
              placeholder="Checked with the owner by phone"
              id={`${id}-reason`}
              value={reason}
              maxLength={500}
              rows={3}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : (
              <FieldDescription>{help}</FieldDescription>
            )}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />} disabled={busy}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              variant={destructive ? "destructive" : "default"}
              disabled={busy}
            >
              {busy ? "Working" : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

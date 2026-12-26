"use client";

import { PageBody } from "@/components/page-skeletons";
import {
  COLLECTION_MODES,
  COLLECTION_WORDS,
  type CollectionMode,
  type CollectionRow,
  PAYMENT_PROVIDER_WORDS,
} from "@omari/core";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState } from "@/components/business/shared";
import { saved } from "@/components/edit-part";
import { Badge } from "@/components/ui/badge";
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { usePageSize } from "@/hooks/use-page-size";
import {
  useChangeSettingMutation,
  useCollectionQuery,
  useSetCollectionMutation,
  useSettingsQuery,
} from "@/redux/console-api";

import { Pager } from "./shared";

const NEW_KEY = "pay.new_business_own_account";

const MEANS: Record<CollectionMode, string> = {
  ASKED:
    "They are asked to add their own Paystack or Hubtel account. Payments go on through Omari until they do.",
  OMARI:
    "Omari's Paystack account takes the money and pays their mobile money wallet. They need no account.",
  OWN: "Only their own account takes mobile money. Until they add one, they can sell for cash only.",
};

/** What a business starts with on the day it signs up. */
function NewBusinesses() {
  const id = useId();
  const settings = useSettingsQuery();
  const [change, state] = useChangeSettingMutation();
  const setting = settings.data?.find((one) => one.key === NEW_KEY);
  return (
    <section className="panel grid gap-4">
      <div className="grid gap-1">
        <h2 className="type-section-title">New businesses</h2>
        <p className="type-help max-w-prose">
          What a business starts on when it signs up. It changes nothing for
          those already here.
        </p>
      </div>
      <ChangeError error={settings.error ?? state.error} />
      {setting ? (
        <RadioGroup
          aria-label="What new businesses start on"
          value={setting.value === 1 ? "OWN" : "OMARI"}
          disabled={state.isLoading}
          className="grid gap-3 sm:grid-cols-2"
          onValueChange={(next) => {
            void change({ key: NEW_KEY, value: next === "OWN" ? 1 : 0 }).then(
              (result) => {
                if (!result.error) saved("New businesses start on this now");
              },
            );
          }}
        >
          {(["OMARI", "OWN"] as const).map((mode) => (
            <Label
              key={mode}
              htmlFor={`${id}-${mode}`}
              className="flex cursor-pointer items-start gap-3 rounded-control border p-4 has-data-checked:border-primary has-data-checked:bg-primary-tint/40"
            >
              <RadioGroupItem
                id={`${id}-${mode}`}
                value={mode}
                className="mt-0.5"
              />
              <span className="grid gap-1">
                <span>{COLLECTION_WORDS[mode]}</span>
                <span className="type-help font-normal">{MEANS[mode]}</span>
              </span>
            </Label>
          ))}
        </RadioGroup>
      ) : settings.isLoading ? (
        <div
          role="status"
          aria-label="Loading"
          className="grid gap-3 sm:grid-cols-2"
        >
          {[0, 1].map((at) => (
            <div
              key={at}
              className="flex items-start gap-3 rounded-control border p-4"
            >
              <Skeleton className="size-4 flex-none rounded-full" />
              <div className="grid flex-1 gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-3/4" />
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ChangeMode({
  onClose,
  row,
}: {
  onClose: () => void;
  row: CollectionRow;
}) {
  const id = useId();
  const [set, state] = useSetCollectionMutation();
  const [mode, setMode] = useState<CollectionMode>(row.mode);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reason.trim().length < 5) {
      setProblem("Say why, in a few words.");
      return;
    }
    setProblem(undefined);
    void set({ businessId: row.businessId, mode, reason: reason.trim() }).then(
      (result) => {
        if (result.error) return;
        saved(`${row.businessName} is changed`);
        onClose();
      },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Whose account takes {row.businessName}&apos;s payments?
            </DialogTitle>
            <DialogDescription>
              It holds from their next payment. One already started ends where
              it began.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <RadioGroup
            aria-label="Whose account"
            value={mode}
            onValueChange={(next) => {
              setMode(next as CollectionMode);
            }}
          >
            {COLLECTION_MODES.map((one) => (
              <div key={one} className="flex items-start gap-2">
                <RadioGroupItem
                  id={`${id}-${one}`}
                  value={one}
                  className="mt-1"
                />
                <Label htmlFor={`${id}-${one}`} className="grid gap-0.5">
                  <span>{COLLECTION_WORDS[one]}</span>
                  <span className="type-help font-normal">{MEANS[one]}</span>
                </Label>
              </div>
            ))}
          </RadioGroup>
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
            <Textarea
              id={`${id}-reason`}
              rows={2}
              maxLength={500}
              placeholder="They have opened a Paystack account"
              value={reason}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              disabled={state.isLoading || mode === row.mode}
            >
              {state.isLoading ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const COLUMNS = ["Business", "Setting", "Their accounts", "Actions"] as const;

function Accounts({ row }: { row: CollectionRow }) {
  if (row.accounts.length === 0)
    return (
      <span className="type-help">
        {row.mode === "OMARI" ? "None needed" : "None added yet"}
      </span>
    );
  return (
    <span className="flex flex-wrap gap-1.5">
      {row.accounts.map((one) => (
        <Badge key={one.provider} variant={one.inUse ? "success" : "secondary"}>
          {PAYMENT_PROVIDER_WORDS[one.provider]}
          {one.inUse ? ", in use" : ""}
          {one.live ? "" : ", test keys"}
        </Badge>
      ))}
    </span>
  );
}

const setting = (row: CollectionRow) => (
  <Badge
    variant={
      row.mode === "OMARI"
        ? "outline"
        : row.accounts.some((one) => one.inUse)
          ? "success"
          : "warning"
    }
  >
    {COLLECTION_WORDS[row.mode]}
  </Badge>
);

/** Whose account takes each business's mobile money, which Omari decides. */
export function Collection() {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [filter, setFilter] = useState<{
    after?: string;
    mode?: CollectionMode;
    search?: string;
  }>({});
  const limit = usePageSize();
  const found = useCollectionQuery({ ...filter, limit });
  const [editing, setEditing] = useState<CollectionRow>();
  const rows = found.data?.businesses ?? [];
  const change = (row: CollectionRow) => (
    <Button
      size="sm"
      variant="outline"
      aria-label={`Change ${row.businessName}`}
      onClick={() => {
        setEditing(row);
      }}
    >
      Change
    </Button>
  );
  const name = (row: CollectionRow) => (
    <Link
      href={`/console/businesses/${row.businessId}`}
      className="font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline"
    >
      {row.businessName}
    </Link>
  );
  return (
    <div className="grid gap-4">
      <h1 className="sr-only">Payment accounts</h1>
      <NewBusinesses />
      <section className="grid gap-4">
        <form
          role="search"
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const { after: _page, search: _old, ...rest } = filter;
            setFilter(typed.trim() ? { ...rest, search: typed.trim() } : rest);
          }}
        >
          <Field className="w-full sm:w-60">
            <FieldLabel htmlFor={id}>Business</FieldLabel>
            <Input
              id={id}
              type="search"
              placeholder="Name of the business"
              value={typed}
              maxLength={120}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
          </Field>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Setting">
          {([undefined, ...COLLECTION_MODES] as const).map((mode) => (
            <Button
              key={mode ?? "all"}
              size="sm"
              variant={filter.mode === mode ? "default" : "outline"}
              aria-pressed={filter.mode === mode}
              onClick={() => {
                const { after: _page, mode: _old, ...rest } = filter;
                setFilter(mode ? { ...rest, mode } : rest);
              }}
            >
              {mode ? COLLECTION_WORDS[mode] : "All"}
            </Button>
          ))}
        </div>
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          empty={
            found.data && rows.length === 0 ? "No business matches." : undefined
          }
          skeleton={<PageBody of="payment-accounts" side="console" />}
        />
        {rows.length > 0 ? (
          <>
            <ul className="grid gap-3 @[50rem]/main:hidden">
              {rows.map((row) => (
                <li
                  key={row.businessId}
                  className="list-line flex items-start justify-between gap-3"
                >
                  <div className="type-body grid min-w-0 gap-1.5">
                    {name(row)}
                    <div>{setting(row)}</div>
                    <Accounts row={row} />
                  </div>
                  {change(row)}
                </li>
              ))}
            </ul>
            <Table className="hidden @[50rem]/main:table">
              <TableHeader>
                <TableRow>
                  {COLUMNS.map((column) => (
                    <TableHead key={column}>{column}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.businessId}>
                    <TableCell className="whitespace-normal">
                      {name(row)}
                    </TableCell>
                    <TableCell>{setting(row)}</TableCell>
                    <TableCell>
                      <Accounts row={row} />
                    </TableCell>
                    <TableCell>{change(row)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        ) : null}
        <Pager
          shown={rows.length}
          after={filter.after}
          busy={found.isFetching}
          next={found.data?.next}
          words={{ first: "Back to the first", more: "More businesses" }}
          onPage={(after) => {
            const { after: _page, ...rest } = filter;
            setFilter(after ? { ...rest, after } : rest);
          }}
        />
      </section>
      {editing ? (
        <ChangeMode
          row={editing}
          onClose={() => {
            setEditing(undefined);
          }}
        />
      ) : null}
    </div>
  );
}

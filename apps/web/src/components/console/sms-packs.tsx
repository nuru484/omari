"use client";

import { PageBody } from "@/components/page-skeletons";
import { Money, type SmsPackRow } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  useGrantSmsCreditsMutation,
  useSetSmsAllowanceMutation,
  useSaveSmsPackMutation,
  useSmsPacksQuery,
} from "@/redux/console-api";

const count = (n: number) => n.toLocaleString("en-GH");

/** A whole number from 1 to a million as typed, or null. */
const typedCount = (text: string): null | number => {
  const tidy = text.trim().replaceAll(",", "");
  if (!/^[0-9]{1,7}$/.test(tidy)) return null;
  const n = Number(tidy);
  return n >= 1 && n <= 1_000_000 ? n : null;
};

/** Adds a pack, or changes one. */
function PackForm({
  onClose,
  pack,
  position,
}: {
  onClose: () => void;
  pack: null | SmsPackRow;
  /** Where a new pack goes: after the last. */
  position: number;
}) {
  const id = useId();
  const [save, state] = useSaveSmsPackMutation();
  const [name, setName] = useState(pack?.name ?? "");
  const [credits, setCredits] = useState(pack ? String(pack.credits) : "");
  const [price, setPrice] = useState(
    pack ? money(pack.price).replace("GHS ", "").replaceAll(",", "") : "",
  );
  const [active, setActive] = useState(pack?.active ?? true);
  const [problems, setProblems] = useState<{
    credits?: string;
    name?: string;
    price?: string;
  }>({});
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const tidyName = name.replace(/\s+/g, " ").trim();
    const howMany = typedCount(credits);
    let pesewas: null | string = null;
    try {
      const amount = Money.parse(price.trim().replaceAll(",", ""));
      if (amount > 0n) pesewas = Money.toWire(amount);
    } catch {
      pesewas = null;
    }
    const found = {
      ...(tidyName.length < 2 ? { name: "Give the pack a name." } : {}),
      ...(howMany === null
        ? { credits: "Enter a whole number, from 1 to 1,000,000." }
        : {}),
      ...(pesewas === null
        ? { price: "Enter the price in cedis, such as 25 or 49.50." }
        : {}),
    };
    setProblems(found);
    if (howMany === null || pesewas === null || tidyName.length < 2) return;
    void save({
      active,
      credits: howMany,
      ...(pack ? { id: pack.id } : {}),
      name: tidyName,
      position: pack?.position ?? position,
      price: pesewas,
    }).then((result) => {
      if (!result.error) onClose();
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{pack ? "Change the pack" : "Add a pack"}</DialogTitle>
            <DialogDescription>
              A purchase a business has already started keeps the price and
              credits it started at. A change reaches what is bought next.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problems.name ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              placeholder="Starter pack"
              id={`${id}-name`}
              value={name}
              maxLength={60}
              autoComplete="off"
              aria-invalid={problems.name ? true : undefined}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            {problems.name ? (
              <FieldError>{problems.name}</FieldError>
            ) : (
              <FieldDescription>
                What businesses see, such as Starter or 1,000 messages.
              </FieldDescription>
            )}
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field {...(problems.credits ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-credits`}>Texts</FieldLabel>
              <Input
                placeholder="500"
                id={`${id}-credits`}
                value={credits}
                inputMode="numeric"
                maxLength={9}
                autoComplete="off"
                aria-invalid={problems.credits ? true : undefined}
                onChange={(event) => {
                  setCredits(event.target.value);
                }}
              />
              {problems.credits ? (
                <FieldError>{problems.credits}</FieldError>
              ) : null}
            </Field>
            <Field {...(problems.price ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-price`}>Price, in cedis</FieldLabel>
              <Input
                placeholder="25.00"
                id={`${id}-price`}
                value={price}
                inputMode="decimal"
                maxLength={14}
                autoComplete="off"
                aria-invalid={problems.price ? true : undefined}
                onChange={(event) => {
                  setPrice(event.target.value);
                }}
              />
              {problems.price ? (
                <FieldError>{problems.price}</FieldError>
              ) : null}
            </Field>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id={`${id}-active`}
              className="mt-0.5"
              checked={active}
              onCheckedChange={(on) => {
                setActive(on);
              }}
            />
            <Label htmlFor={`${id}-active`} className="min-w-0">
              On sale: businesses can buy it.
            </Label>
          </div>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const COLUMNS = [
  "Pack",
  "Texts",
  "Price",
  "Price of a text",
  "Status",
  "Actions",
] as const;
const AT_RIGHT: readonly string[] = COLUMNS.slice(1, 4);
/** What one text comes to, to a tenth of a pesewa. */
const each = (row: SmsPackRow) =>
  `GHS ${(Number(row.price) / 100 / row.credits).toFixed(3)}`;

/**
 * The bundles of SMS credits Omari sells (design 7.21). Packs are data:
 * a price changes here, not in a release.
 */
export function SmsPacks() {
  const packs = useSmsPacksQuery();
  const [editing, setEditing] = useState<"new" | null | SmsPackRow>(null);
  const rows = packs.data?.packs ?? [];
  const status = (row: SmsPackRow) => (
    <Badge variant={row.active ? "success" : "secondary"}>
      {row.active ? "On sale" : "Not sold"}
    </Badge>
  );
  const change = (row: SmsPackRow) => (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Edit ${row.name}`}
      onClick={() => {
        setEditing(row);
      }}
    >
      Edit
    </Button>
  );
  return (
    <section className="grid gap-4">
      <h1 className="sr-only">SMS packs</h1>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="type-help max-w-prose min-w-0 flex-1 basis-64">
          What a business can buy to send text messages, by mobile money, to
          Omari. One credit sends one part of one message.
        </p>
        <Button
          onClick={() => {
            setEditing("new");
          }}
        >
          Add a pack
        </Button>
      </div>
      <ListState
        error={packs.error}
        loading={packs.isLoading}
        onRetry={() => void packs.refetch()}
        empty={
          packs.data && rows.length === 0
            ? "No pack yet. Businesses cannot buy credits until there is one."
            : undefined
        }
        skeleton={<PageBody of="sms-packs" side="console" />}
      />
      {rows.length > 0 && !rows.some((row) => row.active) ? (
        <Alert variant="warning">
          <AlertDescription>
            No pack is on sale, so no business can top up its SMS.
          </AlertDescription>
        </Alert>
      ) : null}
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li
                key={row.id}
                className="list-line flex items-start justify-between gap-3"
              >
                <div className="grid min-w-0 gap-1">
                  <p className="type-body font-semibold [overflow-wrap:anywhere]">
                    {row.name}
                  </p>
                  <p className="type-body">
                    {count(row.credits)} {row.credits === 1 ? "text" : "texts"}{" "}
                    for {money(row.price)}
                  </p>
                  <p className="type-help">{each(row)} a text</p>
                  <div>{status(row)}</div>
                </div>
                {change(row)}
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                {COLUMNS.map((column) => (
                  <TableHead
                    key={column}
                    className={AT_RIGHT.includes(column) ? "text-right" : ""}
                  >
                    {column}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="font-medium whitespace-normal [overflow-wrap:anywhere]">
                    {row.name}
                  </TableCell>
                  {[count(row.credits), money(row.price), each(row)].map(
                    (value, at) => (
                      <TableCell key={at} className="text-right tabular-nums">
                        {value}
                      </TableCell>
                    ),
                  )}
                  <TableCell>{status(row)}</TableCell>
                  <TableCell>{change(row)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      {editing ? (
        <PackForm
          pack={editing === "new" ? null : editing}
          position={rows.length}
          onClose={() => {
            setEditing(null);
          }}
        />
      ) : null}
    </section>
  );
}

/** A person at Omari gives a business credits, saying why (design 7.21). */
export function GrantSmsCredits({
  businessId,
  businessName,
  onClose,
}: {
  businessId: string;
  businessName: string;
  onClose: () => void;
}) {
  const id = useId();
  const [grant, state] = useGrantSmsCreditsMutation();
  const [credits, setCredits] = useState("");
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{
    credits?: string;
    reason?: string;
  }>({});
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const howMany = typedCount(credits);
    const why = reason.trim();
    setProblems({
      ...(howMany === null
        ? { credits: "Enter a whole number, from 1 to 1,000,000." }
        : {}),
      ...(why.length < 3 ? { reason: "Say why, in a few words." } : {}),
    });
    if (howMany === null || why.length < 3) return;
    void grant({ businessId, credits: howMany, reason: why }).then((result) => {
      if (!result.error) onClose();
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Give {businessName} extra texts?
            </DialogTitle>
            <DialogDescription>
              They are added at once and cannot be taken back. The business sees
              them as given by Omari, with your reason, and it is kept in the
              audit trail.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problems.credits ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-credits`}>Extra texts</FieldLabel>
            <Input
              placeholder="100"
              id={`${id}-credits`}
              value={credits}
              inputMode="numeric"
              maxLength={9}
              autoComplete="off"
              className="sm:max-w-40"
              aria-invalid={problems.credits ? true : undefined}
              onChange={(event) => {
                setCredits(event.target.value);
              }}
            />
            {problems.credits ? (
              <FieldError>{problems.credits}</FieldError>
            ) : null}
          </Field>
          <Field {...(problems.reason ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
            <Textarea
              placeholder="Promised after a delayed payment"
              id={`${id}-reason`}
              value={reason}
              rows={3}
              maxLength={300}
              aria-invalid={problems.reason ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {problems.reason ? (
              <FieldError>{problems.reason}</FieldError>
            ) : null}
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Giving" : "Give the credits"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** How many texts a month one business has, whatever its plan says. */
export function MonthlyTexts({
  businessId,
  businessName,
  onClose,
  own,
  texts,
}: {
  businessId: string;
  businessName: string;
  onClose: () => void;
  /** It has a number of its own now, so it can go back to the plan's. */
  own: boolean;
  texts: number;
}) {
  const id = useId();
  const [save, state] = useSetSmsAllowanceMutation();
  const [typed, setTyped] = useState(String(texts));
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{ reason?: string; texts?: string }>(
    {},
  );
  const send = (followPlan: boolean) => {
    const digits = typed.replaceAll(",", "").trim();
    const many = /^\d{1,7}$/.test(digits) ? Number(digits) : null;
    const wrong = !followPlan && (many === null || many > 1_000_000);
    const why = reason.trim();
    setProblems({
      ...(wrong ? { texts: "Enter a whole number, up to 1,000,000." } : {}),
      ...(why.length < 3 ? { reason: "Say why, in a few words." } : {}),
    });
    if (wrong || why.length < 3) return;
    void save({
      allowance: followPlan ? null : many,
      businessId,
      reason: why,
    }).then((result) => {
      if (!result.error) onClose();
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
            event.preventDefault();
            send(false);
          }}
        >
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Monthly texts for {businessName}
            </DialogTitle>
            <DialogDescription>
              It counts from now, for this business only, and starts again on
              the 1st of each month. Texts it has bought are not touched. The
              business sees the change, with your reason.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problems.texts ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-texts`}>Texts a month</FieldLabel>
            <Input
              placeholder="500"
              id={`${id}-texts`}
              value={typed}
              inputMode="numeric"
              maxLength={9}
              autoComplete="off"
              className="sm:max-w-40"
              aria-invalid={problems.texts ? true : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
            {problems.texts ? <FieldError>{problems.texts}</FieldError> : null}
          </Field>
          <Field {...(problems.reason ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
            <Textarea
              placeholder="Agreed with the owner for the festive season"
              id={`${id}-reason`}
              value={reason}
              rows={3}
              maxLength={300}
              aria-invalid={problems.reason ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {problems.reason ? (
              <FieldError>{problems.reason}</FieldError>
            ) : null}
          </Field>
          <DialogFooter>
            {own ? (
              <Button
                type="button"
                variant="outline"
                disabled={state.isLoading}
                onClick={() => {
                  send(true);
                }}
              >
                Use the plan&apos;s number
              </Button>
            ) : null}
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

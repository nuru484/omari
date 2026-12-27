"use client";

import {
  ageWord,
  can,
  type CreditAccount,
  type CreditEntryView,
  creditEntryWord,
  localPhone,
  type MembershipView,
  Money,
  newId,
  termsWord,
} from "@omari/core";
import Link from "next/link";
import {
  FactsSkeleton,
  ListSkeleton,
  Loading,
  TableSkeleton,
} from "@/components/skeletons";
import { DateField } from "@/components/ui/date-field";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState, when } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { todayInGhana } from "@/components/stock/shared";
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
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
  useCreditAccountQuery,
  useCreditBookQuery,
  usePayCreditMutation,
  useReminderPreviewQuery,
  useRemindersPreviewQuery,
  useSendReminderMutation,
  useSendRemindersMutation,
  useSetCreditTermsMutation,
  useWriteOffCreditMutation,
} from "@/redux/customers-api";

import { owesWords } from "./customers";

/** Cedis as typed, in pesewas on the wire; null when it is not an amount above nothing. */
function typedAmount(text: string, least = 1n): null | string {
  try {
    const amount = Money.parse(text.trim().replaceAll(",", ""));
    return amount >= least ? Money.toWire(amount) : null;
  } catch {
    return null;
  }
}

/** A signed entry as the book reads: what was added, or what came off. */
const entryAmount = (entry: CreditEntryView) =>
  entry.amount.startsWith("-")
    ? `${money(entry.amount.slice(1))} off`
    : `${money(entry.amount)} added`;

type Doing = "pay" | "remind" | "terms" | "write-off" | null;

/** Cash a customer paid, recorded by the shop. */
function Pay({
  account,
  businessId,
  customerId,
  onClose,
}: {
  account: CreditAccount;
  businessId: string;
  customerId: string;
  onClose: () => void;
}) {
  const id = useId();
  // One id for this dialog: recorded twice, it is one payment.
  const [entryId] = useState(newId);
  const [pay, state] = usePayCreditMutation();
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  const amount = typedAmount(typed);
  const over = amount !== null && BigInt(amount) > BigInt(account.balance);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (amount === null) {
      setProblem("Enter what they paid, such as 50 or 120.50.");
      return;
    }
    setProblem(undefined);
    void pay({
      amount,
      businessId,
      customerId,
      id: entryId,
      note: note.trim() || null,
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
            <DialogTitle>Record a payment</DialogTitle>
            <DialogDescription>
              Cash, or money they sent you themselves. Omari records it: it is
              your shop&apos;s own word, not a payment Omari saw.{" "}
              {owesWords(account.balance)}.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-amount`}>
              Amount paid, in cedis
            </FieldLabel>
            <Input
              placeholder="50.00"
              id={`${id}-amount`}
              value={typed}
              inputMode="decimal"
              autoComplete="off"
              maxLength={14}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
            {problem ? (
              <FieldError>{problem}</FieldError>
            ) : over ? (
              <FieldDescription>
                That is more than they owe. It will be recorded, and the book
                will show your shop owing them the rest.
              </FieldDescription>
            ) : null}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>Note (optional)</FieldLabel>
            <Input
              placeholder="Paid in cash at the counter"
              id={`${id}-note`}
              value={note}
              maxLength={300}
              autoComplete="off"
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Recording" : "Record the payment"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A manager forgives some or all of what is owed, saying why. */
function WriteOff({
  account,
  businessId,
  customerId,
  onClose,
}: {
  account: CreditAccount;
  businessId: string;
  customerId: string;
  onClose: () => void;
}) {
  const id = useId();
  const [entryId] = useState(newId);
  const [writeOff, state] = useWriteOffCreditMutation();
  const [typed, setTyped] = useState(
    Money.format(Money.fromWire(account.balance)).replace(/^GHS\s*/, ""),
  );
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{
    amount?: string;
    reason?: string;
  }>({});
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = typedAmount(typed);
    const found = {
      ...(amount === null
        ? { amount: "Enter how much to write off, such as 50 or 120.50." }
        : BigInt(amount) > BigInt(account.balance)
          ? { amount: `No more than the ${money(account.balance)} they owe.` }
          : {}),
      ...(reason.trim().length < 3
        ? { reason: "Say why, in a few words." }
        : {}),
    };
    setProblems(found);
    if (amount === null || Object.keys(found).length > 0) return;
    void writeOff({
      amount,
      businessId,
      customerId,
      id: entryId,
      reason: reason.trim(),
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
            <DialogTitle>Write off what they owe</DialogTitle>
            <DialogDescription>
              Writing off forgives a debt you do not expect to be paid. It comes
              off what they owe and stays in their book as a write-off, with
              your reason. It cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problems.amount ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-amount`}>
              Amount to write off, in cedis
            </FieldLabel>
            <Input
              placeholder="20.00"
              id={`${id}-amount`}
              value={typed}
              inputMode="decimal"
              autoComplete="off"
              maxLength={14}
              aria-invalid={problems.amount ? true : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
              }}
            />
            {problems.amount ? (
              <FieldError>{problems.amount}</FieldError>
            ) : null}
          </Field>
          <Field {...(problems.reason ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Why</FieldLabel>
            <Textarea
              placeholder="They have moved away and cannot pay"
              id={`${id}-reason`}
              value={reason}
              maxLength={300}
              rows={3}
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
            <Button
              type="submit"
              variant="destructive"
              disabled={state.isLoading}
            >
              {state.isLoading ? "Writing off" : "Write it off"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The most they may owe, and the day it is due. Either may be left empty. */
function Terms({
  account,
  businessId,
  customerId,
  onClose,
}: {
  account: CreditAccount;
  businessId: string;
  customerId: string;
  onClose: () => void;
}) {
  const id = useId();
  const [save, state] = useSetCreditTermsMutation();
  const [limit, setLimit] = useState(
    account.limit === null
      ? ""
      : Money.format(Money.fromWire(account.limit)).replace(/^GHS\s*/, ""),
  );
  const [dueOn, setDueOn] = useState(account.dueOn ?? "");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = limit.trim() === "" ? null : typedAmount(limit, 0n);
    if (limit.trim() !== "" && amount === null) {
      setProblem(
        "Enter the limit as an amount, such as 500, or leave it empty.",
      );
      return;
    }
    setProblem(undefined);
    void save({
      businessId,
      customerId,
      dueOn: dueOn || null,
      limit: amount,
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
            <DialogTitle>Limit and due date</DialogTitle>
            <DialogDescription>
              A sale on credit that takes them over the limit still goes
              through, and is marked for you to look at. Leave either empty to
              set none.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-limit`}>
              The most they may owe, in cedis
            </FieldLabel>
            <Input
              placeholder="500.00"
              id={`${id}-limit`}
              value={limit}
              inputMode="decimal"
              autoComplete="off"
              maxLength={14}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setLimit(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-due`}>
              What they owe is due on
            </FieldLabel>
            <DateField
              id={`${id}-due`}
              value={dueOn}
              onChange={(next) => {
                setDueOn(next);
              }}
            />
          </Field>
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

const creditsWord = (n: number | string) =>
  `${Number(n).toLocaleString("en-GH")} ${Number(n) === 1 ? "credit" : "credits"}`;
/** "now", or "at 8 in the morning" for one written at night. */
const goes = (sendsAt: string) =>
  new Date(sendsAt) > new Date() ? "at 8 in the morning" : "now";

/**
 * UI-SPEC item 194: a reminder to one customer of what they owe, shown
 * as it will read, with what it uses, before it is sent.
 */
function Remind({
  businessId,
  customerId,
  onClose,
}: {
  businessId: string;
  customerId: string;
  onClose: () => void;
}) {
  const found = useReminderPreviewQuery({ businessId, customerId });
  const [send, state] = useSendReminderMutation();
  const view = found.data;
  const short = view ? BigInt(view.available) < BigInt(view.credits) : false;
  // Not loaded yet, reminded in the last day, or no credit for it.
  const blocked = view?.remindedAt !== null || short;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send a reminder</DialogTitle>
          <DialogDescription>
            A text message about what they owe. It is yours to send or not:
            Omari sends none by itself.
          </DialogDescription>
        </DialogHeader>
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={
            <Loading>
              <FactsSkeleton rows={2} />
            </Loading>
          }
        />
        <ChangeError error={state.error} />
        {view ? (
          <div className="grid gap-3">
            <p className="type-body rounded-control border bg-card p-3 [overflow-wrap:anywhere]">
              {view.text}
            </p>
            <p className="type-help">
              Uses {creditsWord(view.credits)}. You have{" "}
              {creditsWord(view.available)}. It goes {goes(view.sendsAt)}.
            </p>
            {view.remindedAt ? (
              <p className="type-body text-warning font-semibold">
                They were reminded on {when(view.remindedAt)}. You can remind
                them again a day after that.
              </p>
            ) : short ? (
              <p className="type-body text-warning font-semibold">
                You have no SMS credit for it. Buy credits under Messages.
              </p>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <DialogClose
            render={<Button variant="outline" />}
            disabled={state.isLoading}
          >
            Cancel
          </DialogClose>
          <Button
            disabled={blocked || state.isLoading}
            onClick={() => {
              void send({ businessId, customerId }).then((result) => {
                if (!result.error) onClose();
              });
            }}
          >
            {state.isLoading ? "Sending" : "Send the reminder"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** UI-SPEC item 210: a reminder to everyone who owes, with what it comes to first. */
function RemindAll({
  businessId,
  onClose,
}: {
  businessId: string;
  onClose: () => void;
}) {
  const found = useRemindersPreviewQuery(businessId);
  const [send, state] = useSendRemindersMutation();
  const [sent, setSent] = useState<null | number>(null);
  const view = found.data;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !state.isLoading) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remind everyone who owes</DialogTitle>
          <DialogDescription>
            Each gets a text message with what they owe, and the link to pay by
            mobile money where you take it.
          </DialogDescription>
        </DialogHeader>
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<ListSkeleton bare rows={3} end="money" />}
        />
        <ChangeError error={state.error} />
        {sent !== null ? (
          <p role="status" className="type-body font-semibold">
            {sent === 1 ? "1 customer was" : `${String(sent)} customers were`}{" "}
            reminded.
          </p>
        ) : view ? (
          <div className="grid gap-2">
            <p className="type-body">
              {view.customers === 0
                ? "There is nobody to remind now."
                : `${view.customers === 1 ? "1 customer" : `${String(view.customers)} customers`} will be reminded, ${goes(view.sendsAt)}. It uses ${creditsWord(view.credits)}; you have ${creditsWord(view.available)}.`}
            </p>
            {view.reminded > 0 ? (
              <p className="type-help">
                {view.reminded === 1
                  ? "1 was reminded in the last day and is left out."
                  : `${String(view.reminded)} were reminded in the last day and are left out.`}
              </p>
            ) : null}
            {view.more ? (
              <p className="type-help">
                The 200 who owe the most go first. Press again for the rest.
              </p>
            ) : null}
            {view.short !== "0" ? (
              <p className="type-body text-warning font-semibold">
                You are {creditsWord(view.short)} short, so none would be sent.
                Buy credits under Messages.
              </p>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <DialogClose
            render={<Button variant="outline" />}
            disabled={state.isLoading}
          >
            {sent === null ? "Cancel" : "Close"}
          </DialogClose>
          {sent === null ? (
            <Button
              disabled={
                !view ||
                view.customers === 0 ||
                view.short !== "0" ||
                state.isLoading
              }
              onClick={() => {
                void send(businessId).then((result) => {
                  if (result.data) setSent(result.data.sent);
                });
              }}
            >
              {state.isLoading ? "Sending" : "Send the reminders"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A customer's credit account, on their record: where they stand, every
 * entry newest first, and what the reader may do about it.
 */
export function CreditSection({
  customerId,
  forgotten,
  me,
}: {
  customerId: string;
  forgotten: boolean;
  me: MembershipView;
}) {
  const { businessId } = me;
  const [after, setAfter] = useState<string>();
  const found = useCreditAccountQuery({
    businessId,
    customerId,
    ...(after ? { after } : {}),
  });
  const [doing, setDoing] = useState<Doing>(null);
  const account = found.data;
  const approved = me.status === "APPROVED" && !forgotten;
  const collects = approved && can(me, "credit.collect");
  const writesOff = approved && can(me, "credit.write_off");
  const setsTerms = approved && can(me, "credit.terms");
  const close = () => {
    setDoing(null);
  };
  return (
    <section className="panel grid content-start gap-3">
      <h2 className="type-section-title">Credit book</h2>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={<ListSkeleton bare rows={4} end="money" />}
      />
      {account ? (
        <>
          <div className="grid gap-1">
            {account.owingSince ? (
              <p className="type-body">
                {ageWord(account.owingSince, new Date())}
              </p>
            ) : null}
            {termsWord(account, todayInGhana()) ? (
              <p className="type-body [overflow-wrap:anywhere]">
                {termsWord(account, todayInGhana())}
              </p>
            ) : null}
            {account.balance.startsWith("-") ? (
              <p className="type-body text-warning font-semibold">
                They paid more than they owed: your shop owes them{" "}
                {money(account.balance.slice(1))}.
              </p>
            ) : null}
          </div>
          {collects || writesOff || setsTerms ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {collects ? (
                <Button
                  onClick={() => {
                    setDoing("pay");
                  }}
                >
                  Record a payment
                </Button>
              ) : null}
              {collects && BigInt(account.balance) > 0n ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setDoing("remind");
                  }}
                >
                  Send a reminder
                </Button>
              ) : null}
              {setsTerms ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setDoing("terms");
                  }}
                >
                  Limit and due date
                </Button>
              ) : null}
              {writesOff && BigInt(account.balance) > 0n ? (
                <Button
                  variant="outline"
                  className="text-destructive"
                  onClick={() => {
                    setDoing("write-off");
                  }}
                >
                  Write off
                </Button>
              ) : null}
            </div>
          ) : null}
          {account.entries.length === 0 ? (
            <p className="type-body text-muted-foreground">
              {after
                ? "No older entries."
                : "Nothing in their credit book yet. Selling to them on credit starts it."}
            </p>
          ) : (
            <ul className="grid gap-3">
              {account.entries.map((entry) => (
                <li
                  key={entry.id}
                  className="list-line flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5"
                >
                  <div className="grid min-w-0 gap-0.5">
                    <p className="type-body flex flex-wrap items-center gap-2 font-semibold">
                      {creditEntryWord(entry.type)}
                      {entry.verified ? (
                        <Badge variant="success">Confirmed</Badge>
                      ) : null}
                    </p>
                    <p className="type-help [overflow-wrap:anywhere]">
                      {when(entry.at)}
                      {entry.by ? `, by ${entry.by}` : ""}
                      {entry.sale ? (
                        <>
                          , sale{" "}
                          <Link
                            href={`/app/b/${businessId}/sales/${entry.sale.id}`}
                            className="type-identifier underline-offset-4 hover:underline"
                          >
                            {entry.sale.number}
                          </Link>
                        </>
                      ) : null}
                    </p>
                    {entry.note ? (
                      <p className="type-help [overflow-wrap:anywhere]">
                        {entry.note}
                      </p>
                    ) : null}
                  </div>
                  <span className="type-body flex-none font-semibold">
                    {entryAmount(entry)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            {after ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setAfter(undefined);
                }}
              >
                Newest entries
              </Button>
            ) : null}
            {account.next ? (
              <Button
                variant="outline"
                size="sm"
                disabled={found.isFetching}
                onClick={() => {
                  setAfter(account.next ?? undefined);
                }}
              >
                Older entries
              </Button>
            ) : null}
          </div>
          {doing === "pay" ? (
            <Pay
              account={account}
              businessId={businessId}
              customerId={customerId}
              onClose={close}
            />
          ) : null}
          {doing === "remind" ? (
            <Remind
              businessId={businessId}
              customerId={customerId}
              onClose={close}
            />
          ) : null}
          {doing === "write-off" ? (
            <WriteOff
              account={account}
              businessId={businessId}
              customerId={customerId}
              onClose={close}
            />
          ) : null}
          {doing === "terms" ? (
            <Terms
              account={account}
              businessId={businessId}
              customerId={customerId}
              onClose={close}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

/**
 * UI-SPEC 4.7 item 210: who owes the shop, the largest first, with how old
 * each debt is and what is owed in all; or whom the shop owes, where a
 * payment went over.
 */
export function CreditBookPage({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const base = `/app/b/${businessId}/customers`;
  const [show, setShow] = useState<"OWED" | "OWING">("OWING");
  const found = useCreditBookQuery({ businessId, show });
  const [reminding, setReminding] = useState(false);
  const reminds = me.status === "APPROVED" && can(me, "credit.collect");
  const rows = found.data?.customers ?? [];
  const now = new Date();
  const today = todayInGhana();
  const owed = (balance: string) =>
    money(balance.startsWith("-") ? balance.slice(1) : balance);
  return (
    <section className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Credit book</h1>
        <p className="type-help max-w-prose">
          What your customers owe, the largest first, and how long each has been
          owing. A payment settles the oldest credit first.
        </p>
      </div>
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Show"
      >
        {(["OWING", "OWED"] as const).map((option) => (
          <Button
            key={option}
            size="sm"
            variant={show === option ? "default" : "outline"}
            aria-pressed={show === option}
            onClick={() => {
              setShow(option);
            }}
          >
            {option === "OWING" ? "Who owes you" : "Whom you owe"}
          </Button>
        ))}
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && rows.length === 0
            ? show === "OWING"
              ? "Nobody owes you anything."
              : "You owe no customer anything."
            : undefined
        }
        skeleton={
          <TableSkeleton
            columns={["Customer", "Owes", "How long", "Limit and due date"]}
            right={["Owes"]}
            two={["Customer"]}
          />
        }
      />
      {found.data && rows.length > 0 ? (
        <>
          <p className="type-amount">
            {owed(found.data.total)}{" "}
            <span className="type-help">
              {show === "OWING" ? "owed to you in all" : "you owe in all"}
            </span>
          </p>
          {show === "OWING" && reminds ? (
            <div>
              <Button
                variant="outline"
                onClick={() => {
                  setReminding(true);
                }}
              >
                Remind everyone who owes
              </Button>
            </div>
          ) : null}
          {reminding ? (
            <RemindAll
              businessId={businessId}
              onClose={() => {
                setReminding(false);
              }}
            />
          ) : null}
          <ul className="grid gap-3 @[50rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-0.5">
                <Link
                  href={`${base}/${row.id}`}
                  className="type-body font-medium underline-offset-4 hover:underline line-clamp-2 [overflow-wrap:anywhere]"
                >
                  {row.name}
                </Link>
                <p className="type-help">{localPhone(row.phone)}</p>
                <p className="type-body font-semibold">{owed(row.balance)}</p>
                <p className="type-help [overflow-wrap:anywhere]">
                  {[ageWord(row.owingSince, now), termsWord(row, today)]
                    .filter(Boolean)
                    .join(". ")}
                </p>
              </li>
            ))}
          </ul>
          <Table className="hidden @[50rem]/main:table">
            <TableHeader>
              <TableRow>
                <TableHead className="w-2/5">Customer</TableHead>
                <TableHead className="text-right">
                  {show === "OWING" ? "Owes" : "You owe"}
                </TableHead>
                <TableHead>How long</TableHead>
                <TableHead>Limit and due date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="w-2/5 max-w-0">
                    <span
                      title={row.name}
                      className="line-clamp-1 min-w-0 whitespace-normal"
                    >
                      <Link
                        href={`${base}/${row.id}`}
                        className="font-medium underline-offset-4 hover:underline line-clamp-2 [overflow-wrap:anywhere]"
                      >
                        {row.name}
                      </Link>
                    </span>
                    <span className="type-help">{localPhone(row.phone)}</span>
                  </TableCell>
                  <TableCell className="text-right font-semibold whitespace-nowrap">
                    {owed(row.balance)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {ageWord(row.owingSince, now)}
                  </TableCell>
                  <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                    {termsWord(row, today)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {found.data.more ? (
            <p className="type-help">
              The 200 largest are listed. The total is of everyone.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

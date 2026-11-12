"use client";

import type { BankRow, BankUserRow } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import {
  type CallError,
  ChangeError,
  Confirm,
  ListState,
} from "@/components/business/shared";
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
import {
  useAddBankUserMutation,
  useBanksQuery,
  useCreateBankMutation,
  useSetBankActiveMutation,
  useSetBankUserActiveMutation,
} from "@/redux/console-api";

const STATUS_WORDS: Record<BankUserRow["status"], string> = {
  ACTIVE: "Active",
  DEACTIVATED: "Deactivated",
  INVITED: "Has not chosen a password",
};

type Action =
  | { bank: BankRow; kind: "add-user" }
  | { bank: BankRow; kind: "toggle-bank" }
  | { bank: BankRow; kind: "toggle-user"; user: BankUserRow }
  | { kind: "add-bank" };

function AddBank({ onClose }: { onClose: () => void }) {
  const id = useId();
  const [create, state] = useCreateBankMutation();
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string>();

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 2) {
      setProblem("Enter the bank's name.");
      return;
    }
    setProblem(undefined);
    void create({ name: name.trim() }).then((result) => {
      if (!result.error) onClose();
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
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Add a bank</DialogTitle>
            <DialogDescription>
              A bank the client has agreed to work with. Owners can then choose
              it when they authorise a bank to see their records.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>The bank&apos;s name</FieldLabel>
            <Input
              placeholder="Sika Community Bank"
              id={`${id}-name`}
              autoComplete="off"
              maxLength={120}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Adding" : "Add bank"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddUser({ bank, onClose }: { bank: BankRow; onClose: () => void }) {
  const id = useId();
  const [add, state] = useAddBankUserMutation();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string>();
  const link = state.data
    ? `${window.location.origin}/bank/setup?token=${state.data.setupToken}`
    : null;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email.includes("@") || name.trim().length < 2) {
      setProblem("Enter their work email and their name.");
      return;
    }
    setProblem(undefined);
    void add({ bankId: bank.id, email: email.trim(), name: name.trim() });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        {link ? (
          <div className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Give them this link</DialogTitle>
              <DialogDescription>
                They choose a password with it, within seven days. It works once
                and is shown only now.
              </DialogDescription>
            </DialogHeader>
            <p className="type-identifier rounded-control border bg-muted p-3 select-all [overflow-wrap:anywhere]">
              {link}
            </p>
            <DialogFooter>
              <DialogClose render={<Button />}>Done</DialogClose>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Add a person at {bank.name}</DialogTitle>
              <DialogDescription>
                You get a link to pass on. They add an authenticator app at
                their first sign-in. They see only the businesses that authorise{" "}
                {bank.name}.
              </DialogDescription>
            </DialogHeader>
            <ChangeError error={state.error} />
            <Field>
              <FieldLabel htmlFor={`${id}-email`}>Work email</FieldLabel>
              <Input
                placeholder="kwame@example.com"
                id={`${id}-email`}
                type="email"
                autoComplete="off"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                placeholder="Kwame Mensah"
                id={`${id}-name`}
                autoComplete="off"
                maxLength={80}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                }}
              />
            </Field>
            {problem ? <FieldError>{problem}</FieldError> : null}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>
                Cancel
              </DialogClose>
              <Button type="submit" disabled={state.isLoading}>
                {state.isLoading ? "Adding" : "Add person"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * UI-SPEC 4.11 item 271: the banks Omari works with and their people. Each
 * is added here by hand; nobody signs themselves up to read businesses'
 * records.
 */
export function Banks() {
  const found = useBanksQuery();
  const [setBankActive] = useSetBankActiveMutation();
  const [setUserActive] = useSetBankUserActiveMutation();
  const [action, setAction] = useState<Action | null>(null);
  const close = () => {
    setAction(null);
  };
  const failed = (result: { error?: CallError }) => result.error;
  const banks = found.data?.banks ?? [];

  return (
    <section className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid gap-1">
          <h1 className="type-page-title">Banks</h1>
          <p className="type-help max-w-prose">
            A bank sees a business&apos;s records only while that business
            authorises it. Adding a bank here shows it nothing.
          </p>
        </div>
        <Button
          onClick={() => {
            setAction({ kind: "add-bank" });
          }}
        >
          Add a bank
        </Button>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        empty={
          found.data && banks.length === 0
            ? "No bank has been added."
            : undefined
        }
      />
      <ul className="grid gap-4">
        {banks.map((bank) => (
          <li
            key={bank.id}
            className="grid gap-3 rounded-control border bg-card p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="type-section-title min-w-0 [overflow-wrap:anywhere]">
                  {bank.name}
                </h2>
                {bank.active ? null : (
                  <Badge variant="secondary">No longer worked with</Badge>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {bank.active ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setAction({ bank, kind: "add-user" });
                    }}
                  >
                    Add a person
                  </Button>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  className={bank.active ? "text-destructive" : ""}
                  onClick={() => {
                    setAction({ bank, kind: "toggle-bank" });
                  }}
                >
                  {bank.active ? "Stop working with it" : "Work with it again"}
                </Button>
              </div>
            </div>
            {bank.users.length === 0 ? (
              <p className="type-help">Nobody at this bank has been added.</p>
            ) : (
              <ul className="grid gap-2">
                {bank.users.map((user) => (
                  <li
                    key={user.id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t pt-2"
                  >
                    <div className="grid min-w-0 gap-1">
                      <p className="type-body font-semibold [overflow-wrap:anywhere]">
                        {user.name}
                      </p>
                      <p className="type-help [overflow-wrap:anywhere]">
                        {user.email}
                      </p>
                      <div className="flex flex-wrap gap-1">
                        <Badge
                          variant={
                            user.status === "ACTIVE"
                              ? "success"
                              : user.status === "INVITED"
                                ? "warning"
                                : "secondary"
                          }
                        >
                          {STATUS_WORDS[user.status]}
                        </Badge>
                        {user.status === "ACTIVE" && !user.twoFactor ? (
                          <Badge variant="warning">No authenticator yet</Badge>
                        ) : null}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className={
                        user.status === "DEACTIVATED" ? "" : "text-destructive"
                      }
                      onClick={() => {
                        setAction({ bank, kind: "toggle-user", user });
                      }}
                    >
                      {user.status === "DEACTIVATED"
                        ? "Reactivate"
                        : "Deactivate"}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>

      {action?.kind === "add-bank" ? <AddBank onClose={close} /> : null}
      {action?.kind === "add-user" ? (
        <AddUser bank={action.bank} onClose={close} />
      ) : null}
      {action?.kind === "toggle-bank" ? (
        <Confirm
          title={
            action.bank.active
              ? `Stop working with ${action.bank.name}?`
              : `Work with ${action.bank.name} again?`
          }
          confirmLabel={action.bank.active ? "Stop" : "Work with it again"}
          destructive={action.bank.active}
          onClose={close}
          onConfirm={() =>
            setBankActive({
              active: !action.bank.active,
              bankId: action.bank.id,
            }).then(failed)
          }
        >
          {action.bank.active
            ? "Its people are signed out at once and cannot sign in, and no business can authorise it. What they read stays on record."
            : "Its people can sign in again, and see the businesses that still authorise it."}
        </Confirm>
      ) : null}
      {action?.kind === "toggle-user" ? (
        <Confirm
          title={
            action.user.status === "DEACTIVATED"
              ? `Reactivate ${action.user.name}?`
              : `Deactivate ${action.user.name}?`
          }
          confirmLabel={
            action.user.status === "DEACTIVATED" ? "Reactivate" : "Deactivate"
          }
          destructive={action.user.status !== "DEACTIVATED"}
          onClose={close}
          onConfirm={() =>
            setUserActive({
              active: action.user.status === "DEACTIVATED",
              bankId: action.bank.id,
              userId: action.user.id,
            }).then(failed)
          }
        >
          {action.user.status === "DEACTIVATED"
            ? `They can sign in for ${action.bank.name} again.`
            : "They are signed out at once and cannot sign in until reactivated. What they read stays on record."}
        </Confirm>
      ) : null}
    </section>
  );
}

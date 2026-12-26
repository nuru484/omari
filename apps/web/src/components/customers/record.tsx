"use client";

import {
  can,
  CONSENT_WORDING,
  consentWord,
  type CustomerRecord,
  localPhone,
  type MembershipView,
  newId,
  zCustomerEdit,
} from "@omari/core";
import Link from "next/link";
import { useParams } from "next/navigation";
import { dayWord } from "@/lib/day";
import { type SubmitEvent, useId, useState } from "react";

import {
  BackTo,
  FigureRow,
  Part,
  RecordHead,
} from "@/components/business/detail";
import {
  ChangeError,
  errorCode,
  ListState,
  StepUp,
  when,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { statusWord } from "@/components/sales/register";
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
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  useCustomerQuery,
  useEditCustomerMutation,
  useForgetCustomerMutation,
  useNoteCustomerMutation,
  useSetConsentMutation,
} from "@/redux/customers-api";

import { CreditSection } from "./credit";
import { CustomerFields, customerProblems } from "./customers";

function EditCustomer({
  businessId,
  customer,
  onClose,
}: {
  businessId: string;
  customer: CustomerRecord;
  onClose: () => void;
}) {
  const id = useId();
  const [save, state] = useEditCustomerMutation();
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(localPhone(customer.phone));
  const [checked, setChecked] = useState(false);
  const taken = errorCode(state.error) === "CONFLICT";
  const problems = {
    ...(checked ? customerProblems(name, phone) : {}),
    ...(taken ? { phone: "Another customer already has that number." } : {}),
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    const read = zCustomerEdit.safeParse({ name, phone });
    if (!read.success) return;
    void save({ businessId, customerId: customer.id, ...read.data }).then(
      (result) => {
        if (!result.error) onClose();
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
        <form onSubmit={submit} noValidate className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Change this customer</DialogTitle>
            <DialogDescription>
              Put a name or a number right. Their sales and what they owe stay
              with them.
            </DialogDescription>
          </DialogHeader>
          {taken ? null : <ChangeError error={state.error} />}
          <CustomerFields
            id={id}
            name={name}
            phone={phone}
            onName={setName}
            onPhone={(text) => {
              setPhone(text);
              state.reset();
            }}
            problems={problems}
          />
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The owner forgets a customer who asked to be, saying who asked. */
function ForgetCustomer({
  businessId,
  customer,
  onClose,
}: {
  businessId: string;
  customer: CustomerRecord;
  onClose: () => void;
}) {
  const id = useId();
  const [forget, state] = useForgetCustomerMutation();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string>();
  const [needsCode, setNeedsCode] = useState(false);
  const run = () => {
    void forget({
      businessId,
      customerId: customer.id,
      reason: reason.trim(),
    }).then((result) => {
      if (errorCode(result.error) === "STEP_UP_REQUIRED") setNeedsCode(true);
      else if (!result.error) onClose();
    });
  };
  if (needsCode)
    return (
      <StepUp
        onClose={onClose}
        onConfirmed={() => {
          setNeedsCode(false);
          run();
        }}
      />
    );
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
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length < 3) {
              setProblem("Say who asked, in a few words.");
              return;
            }
            setProblem(undefined);
            run();
          }}
        >
          <DialogHeader>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Forget {customer.name}?
            </DialogTitle>
            <DialogDescription>
              Their name, number and notes are removed from Omari and from your
              phones, and cannot be brought back. Their sales and credit book
              stay, under no name, because the money moved whoever they were. Do
              this when a customer asks you to remove their details.
            </DialogDescription>
          </DialogHeader>
          {errorCode(state.error) === "STEP_UP_REQUIRED" ? null : errorCode(
              state.error,
            ) === "CONFLICT" ? (
            <Alert variant="destructive">
              <AlertDescription>
                Their credit book is not at nothing. Settle what is owed, or
                write it off, and then forget them.
              </AlertDescription>
            </Alert>
          ) : (
            <ChangeError error={state.error} />
          )}
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Who asked, and how</FieldLabel>
            <Textarea
              placeholder="Ama asked at the shop counter"
              id={`${id}-reason`}
              value={reason}
              maxLength={300}
              rows={3}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Keep them
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              disabled={state.isLoading}
            >
              {state.isLoading ? "Forgetting" : "Forget this customer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Whether a customer agrees to marketing messages, and staff recording
 * what the customer said (UI-SPEC item 196): agreeing shows the exact
 * words agreed to; asking to stop takes effect at once.
 */
function Messages({
  business,
  businessId,
  customer,
  writes,
}: {
  business: string;
  businessId: string;
  customer: CustomerRecord;
  writes: boolean;
}) {
  const id = useId();
  const [save, state] = useSetConsentMutation();
  // One id an act being recorded: saved twice, it is one event.
  const [actId, setActId] = useState(newId);
  const [asking, setAsking] = useState<"agree" | "stop" | null>(null);
  const [said, setSaid] = useState(false);
  const { consent } = customer;
  const record = (agreed: boolean) => {
    void save({
      agreed,
      businessId,
      customerId: customer.id,
      id: actId,
      wordingVersion: agreed ? CONSENT_WORDING.version : null,
    }).then((result) => {
      if (result.error) return;
      setActId(newId());
      setAsking(null);
      setSaid(false);
    });
  };
  return (
    <section className="panel grid content-start gap-3">
      <h2 className="type-section-title">Messages</h2>
      <div className="grid gap-1">
        <p className="type-body [overflow-wrap:anywhere]">
          {consentWord(consent)}
          {consent.at ? `, ${when(consent.at)}` : ""}
          {consent.by ? `, by ${consent.by}` : ""}.
        </p>
        <p className="type-help max-w-prose">
          Offers and news go only to customers who agreed. Receipts, and
          reminders of what is owed, are not offers and go to anyone.
        </p>
      </div>
      {writes ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {consent.state === "GRANTED" ? null : (
            <Button
              variant="outline"
              onClick={() => {
                setAsking("agree");
              }}
            >
              Record that they agreed
            </Button>
          )}
          {consent.state === "WITHDRAWN" ? null : (
            <Button
              variant="outline"
              onClick={() => {
                setAsking("stop");
              }}
            >
              They asked to stop
            </Button>
          )}
        </div>
      ) : null}
      {asking ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !state.isLoading) {
              setAsking(null);
              setSaid(false);
            }
          }}
        >
          <DialogContent>
            <div className="grid gap-5">
              <DialogHeader>
                <DialogTitle>
                  {asking === "agree"
                    ? "Record that they agreed"
                    : "Stop their messages?"}
                </DialogTitle>
                <DialogDescription>
                  {asking === "agree"
                    ? "Read these words to the customer, or show them. Record it only if they said yes: Omari keeps that you recorded it."
                    : `${customer.name} will get no more offers or news from your business, from this moment. Receipts and reminders of what they owe still reach them.`}
                </DialogDescription>
              </DialogHeader>
              {asking === "agree" ? (
                <>
                  <blockquote className="type-body border-l-2 pl-3 [overflow-wrap:anywhere]">
                    {CONSENT_WORDING.text(business)}
                  </blockquote>
                  <label
                    htmlFor={`${id}-said`}
                    className="type-body flex min-h-11 items-start gap-2"
                  >
                    <Checkbox
                      id={`${id}-said`}
                      className="mt-1"
                      checked={said}
                      onCheckedChange={(on) => {
                        setSaid(on);
                      }}
                    />
                    <span>The customer agreed to this.</span>
                  </label>
                </>
              ) : null}
              <ChangeError error={state.error} />
              <DialogFooter>
                <DialogClose
                  render={<Button variant="outline" />}
                  disabled={state.isLoading}
                >
                  Cancel
                </DialogClose>
                <Button
                  disabled={state.isLoading || (asking === "agree" && !said)}
                  onClick={() => {
                    record(asking === "agree");
                  }}
                >
                  {state.isLoading
                    ? "Saving"
                    : asking === "agree"
                      ? "Record their agreement"
                      : "Stop their messages"}
                </Button>
              </DialogFooter>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </section>
  );
}

/** Something to remember about a customer: written once, with who wrote it. */
function Notes({
  businessId,
  customer,
  writes,
}: {
  businessId: string;
  customer: CustomerRecord;
  writes: boolean;
}) {
  const id = useId();
  const [add, state] = useNoteCustomerMutation();
  // One id a note being written: saved twice, it is one note.
  const [noteId, setNoteId] = useState(newId);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (text.trim() === "") {
      setProblem("Write the note first.");
      return;
    }
    setProblem(undefined);
    void add({
      businessId,
      customerId: customer.id,
      id: noteId,
      text: text.trim(),
    }).then((result) => {
      if (result.error) return;
      setText("");
      setNoteId(newId());
    });
  };
  return (
    <section className="panel grid content-start gap-3">
      <h2 className="type-section-title">Notes</h2>
      {customer.notes.length === 0 ? (
        <p className="type-body text-muted-foreground">No notes yet.</p>
      ) : (
        <ul className="grid gap-3">
          {customer.notes.map((note) => (
            <li key={note.id} className="grid gap-0.5 border-b pb-3">
              <p className="type-body whitespace-pre-line [overflow-wrap:anywhere]">
                {note.text}
              </p>
              <p className="type-help [overflow-wrap:anywhere]">
                {when(note.at)}
                {note.by ? `, by ${note.by}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      {writes ? (
        <form onSubmit={submit} noValidate className="grid gap-3">
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-note`}>Add a note</FieldLabel>
            <Textarea
              placeholder="Likes to pay at the end of the month"
              id={`${id}-note`}
              value={text}
              maxLength={500}
              rows={3}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <div>
            <Button type="submit" variant="outline" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "Save the note"}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

/**
 * UI-SPEC 4.7 item 207: one customer. Who they are, what they owe, what
 * they bought, and what staff wrote down about them.
 */
export function CustomerRecordPage({ me }: { me: MembershipView }) {
  const { businessId } = me;
  const { customerId } = useParams<{ customerId: string }>();
  const found = useCustomerQuery({ businessId, customerId });
  const [doing, setDoing] = useState<"edit" | "forget" | null>(null);
  const customer = found.data;
  const writes = can(me.role, "customer.create") && me.status === "APPROVED";
  const forgets = can(me.role, "customer.erase") && me.status === "APPROVED";
  const base = `/app/b/${businessId}`;
  return (
    <section className="grid gap-5">
      <BackTo href={`${base}/customers`}>Back to customers</BackTo>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
      />
      {customer ? (
        <>
          {customer.anonymised ? (
            <Alert variant="warning">
              <AlertDescription>
                This customer asked to be forgotten. Their name, number and
                notes are gone; their sales and credit book are kept under no
                name.
              </AlertDescription>
            </Alert>
          ) : null}
          <RecordHead
            title={customer.name}
            subtitle={
              customer.anonymised ? undefined : localPhone(customer.phone)
            }
          >
            {writes && !customer.anonymised ? (
              <Button
                variant="outline"
                onClick={() => {
                  setDoing("edit");
                }}
              >
                Edit
              </Button>
            ) : null}
            {forgets && !customer.anonymised ? (
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => {
                  setDoing("forget");
                }}
              >
                Forget this customer
              </Button>
            ) : null}
          </RecordHead>
          <FigureRow
            items={[
              {
                label: customer.balance.startsWith("-")
                  ? "You owe them"
                  : "Owes you",
                tone:
                  customer.balance === "0" || customer.balance.startsWith("-")
                    ? "plain"
                    : "wait",
                value: money(customer.balance.replace("-", "")),
              },
              { label: "Spent in all", value: money(customer.spent) },
              { label: "Sales", value: String(customer.sales) },
              {
                label: "Customer since",
                value: dayWord(customer.createdAt.slice(0, 10)),
              },
            ]}
          />
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="grid min-w-0 gap-5">
              <CreditSection
                customerId={customer.id}
                forgotten={customer.anonymised}
                me={me}
              />

              <Part title="What they bought">
                {customer.purchases.length === 0 ? (
                  <p className="type-body text-muted-foreground">
                    Nothing yet at the branches you work at.
                  </p>
                ) : (
                  <ul className="grid gap-3">
                    {customer.purchases.map((sale) => (
                      <li
                        key={sale.id}
                        className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b pb-3"
                      >
                        <div className="grid min-w-0 gap-0.5">
                          <Link
                            href={`${base}/sales/${sale.id}`}
                            className="type-identifier w-fit font-semibold underline underline-offset-4"
                          >
                            {sale.number}
                          </Link>
                          <p className="type-help">{when(sale.occurredAt)}</p>
                        </div>
                        <div className="flex flex-none items-center gap-2">
                          {sale.status === "COMPLETED" ? null : (
                            <Badge variant="secondary">
                              {statusWord(sale.status)}
                            </Badge>
                          )}
                          <span className="type-body font-semibold">
                            {money(sale.total)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {customer.sales > customer.purchases.length ? (
                  <p className="type-help">The latest 20 are shown.</p>
                ) : null}
              </Part>
            </div>

            {customer.anonymised ? null : (
              <div className="grid min-w-0 gap-5">
                <Messages
                  business={me.name}
                  businessId={businessId}
                  customer={customer}
                  writes={writes}
                />
                <Notes
                  businessId={businessId}
                  customer={customer}
                  writes={writes}
                />
              </div>
            )}
          </div>

          {doing === "edit" ? (
            <EditCustomer
              businessId={businessId}
              customer={customer}
              onClose={() => {
                setDoing(null);
              }}
            />
          ) : null}
          {doing === "forget" ? (
            <ForgetCustomer
              businessId={businessId}
              customer={customer}
              onClose={() => {
                setDoing(null);
              }}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

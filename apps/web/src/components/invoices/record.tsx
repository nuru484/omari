"use client";

import {
  can,
  type CustomerInvoiceView,
  INVOICE_PAYMENT_WORDS,
  INVOICE_PAYMENTS,
  type InvoicePaymentMethod,
  type MembershipView,
  Money,
  newId,
  Quantity,
  rateWord,
} from "@omari/core";
import { Download, FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type SubmitEvent, useId, useState } from "react";

import { BackTo, Part, RecordPage } from "@/components/business/detail";
import {
  ChangeError,
  Confirm,
  ListState,
  when,
} from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { saved } from "@/components/edit-part";
import { PageBody } from "@/components/page-skeletons";
import { ShareLink } from "@/components/share-dialog";
import { Button, ButtonLink } from "@/components/ui/button";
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
import { SelectField } from "@/components/ui/select-field";
import { Textarea } from "@/components/ui/textarea";
import { dayWord } from "@/lib/day";
import {
  useInvoiceQuery,
  useMoveInvoiceMutation,
  usePayInvoiceMutation,
  useRemoveInvoiceMutation,
  useVoidInvoiceMutation,
} from "@/redux/invoices-api";

import { kindWord, StateBadge } from "./shared";

/** Money taken for an invoice, all of what is left or part of it. */
function TakePayment({
  businessId,
  invoice,
  onClose,
}: {
  businessId: string;
  invoice: CustomerInvoiceView;
  onClose: () => void;
}) {
  const id = useId();
  const [pay, state] = usePayInvoiceMutation();
  const [paymentId] = useState(newId);
  const [typed, setTyped] = useState("");
  const [method, setMethod] = useState<InvoicePaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    let amount = Money.fromWire(invoice.left);
    if (typed.trim())
      try {
        amount = Money.parse(typed.trim().replaceAll(",", ""));
      } catch {
        amount = Money.of(0n);
      }
    if (amount <= 0n) {
      setProblem("Enter an amount in cedis, such as 200 or 49.50.");
      return;
    }
    if (amount > Money.fromWire(invoice.left)) {
      setProblem(`Only ${money(invoice.left)} is left to pay.`);
      return;
    }
    void pay({
      businessId,
      id: invoice.id,
      payment: {
        amount: Money.toWire(amount),
        id: paymentId,
        method,
        reference: reference.trim() || null,
      },
    }).then((result) => {
      if (!result.data) return;
      saved("Payment recorded");
      onClose();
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
              {money(invoice.left)} is left on {invoice.number}. A payment by
              the invoice&apos;s own link records itself.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-amount`}>Amount (GHS)</FieldLabel>
            <Input
              id={`${id}-amount`}
              inputMode="decimal"
              autoComplete="off"
              maxLength={14}
              placeholder={money(invoice.left).replace("GHS ", "")}
              value={typed}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setTyped(event.target.value);
                setProblem(undefined);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field className="min-w-0">
              <FieldLabel htmlFor={`${id}-method`}>How they paid</FieldLabel>
              <SelectField
                id={`${id}-method`}
                value={method}
                onChange={(next) => {
                  setMethod(next as InvoicePaymentMethod);
                }}
              >
                {INVOICE_PAYMENTS.map((one) => (
                  <option key={one} value={one}>
                    {INVOICE_PAYMENT_WORDS[one]}
                  </option>
                ))}
              </SelectField>
            </Field>
            <Field className="min-w-0">
              <FieldLabel htmlFor={`${id}-reference`}>
                Reference (if you want)
              </FieldLabel>
              <Input
                id={`${id}-reference`}
                placeholder="GCB 004512"
                autoComplete="off"
                maxLength={80}
                value={reference}
                onChange={(event) => {
                  setReference(event.target.value);
                }}
              />
            </Field>
          </div>
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" />}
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

function CancelInvoice({
  businessId,
  invoice,
  onClose,
}: {
  businessId: string;
  invoice: CustomerInvoiceView;
  onClose: () => void;
}) {
  const id = useId();
  const [cancel, state] = useVoidInvoiceMutation();
  const [returnId] = useState(newId);
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const wrong = checked && reason.trim().length < 3;
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    if (reason.trim().length < 3) return;
    void cancel({
      businessId,
      id: invoice.id,
      reason: reason.trim(),
      returnId,
    }).then((result) => {
      if (result.data) onClose();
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
            <DialogTitle>Cancel {invoice.number}?</DialogTitle>
            <DialogDescription>
              Its goods go back into stock and {invoice.customer.name} no longer
              owes it. The number stays used, and the customer&apos;s link says
              it was cancelled.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(wrong ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Why</FieldLabel>
            <Textarea
              id={`${id}-reason`}
              rows={3}
              maxLength={300}
              placeholder="Sent to the wrong customer"
              value={reason}
              aria-invalid={wrong ? true : undefined}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
            {wrong ? (
              <FieldError>Say why, so the record explains itself.</FieldError>
            ) : null}
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" />}
              disabled={state.isLoading}
            >
              Keep it
            </DialogClose>
            <Button
              type="submit"
              variant="destructive"
              disabled={state.isLoading}
            >
              {state.isLoading ? "Cancelling" : "Cancel the invoice"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const each = (label: string, value: string, strong = false) => (
  <div
    key={label}
    className={`flex justify-between gap-6 ${strong ? "text-lg font-semibold" : "type-body"}`}
  >
    <dt>{label}</dt>
    <dd className="tabular-nums">{value}</dd>
  </div>
);

/** A quote or an invoice as it was written, what was paid, and what to do next. */
export function InvoiceRecord({ id, me }: { id: string; me: MembershipView }) {
  const router = useRouter();
  const { businessId } = me;
  const app = `/app/b/${businessId}`;
  const base = `${app}/invoices`;
  const found = useInvoiceQuery({ businessId, id });
  const [move, moving] = useMoveInvoiceMutation();
  const [remove] = useRemoveInvoiceMutation();
  const [open, setOpen] = useState<
    "cancel" | "decline" | "download" | "issue" | "pay" | "remove"
  >();
  const close = () => {
    setOpen(undefined);
  };
  const invoice = found.data;
  if (!invoice)
    return (
      <section className="grid gap-4">
        <BackTo href={base} />
        <ListState
          error={found.error}
          loading={found.isLoading}
          onRetry={() => void found.refetch()}
          skeleton={<PageBody of="invoices/:id" />}
        />
      </section>
    );
  const { kind, state } = invoice;
  const word = kindWord(kind).toLowerCase();
  const draft = state === "DRAFT";
  const waits = kind === "INVOICE" && invoice.left !== "0";
  const quoteOpen =
    kind === "QUOTE" && (state === "SENT" || state === "LAPSED");
  const title = invoice.number ?? `Draft ${word}`;
  return (
    <section className="grid gap-4">
      <BackTo href={base} />
      <ChangeError error={moving.error} />
      <RecordPage
        icon={FileText}
        title={title}
        badge={<StateBadge state={state} />}
        subtitle={
          <span className="[overflow-wrap:anywhere]">
            For {invoice.customer.name}
          </span>
        }
        actions={
          draft ? (
            <>
              <Button
                onClick={() => {
                  setOpen("issue");
                }}
              >
                Issue the {word}
              </Button>
              <ButtonLink variant="outline" href={`${base}/${id}/edit`}>
                Edit
              </ButtonLink>
              <Button
                variant="destructive-outline"
                onClick={() => {
                  setOpen("remove");
                }}
              >
                Delete the draft
              </Button>
            </>
          ) : (
            <>
              {quoteOpen ? (
                <Button
                  disabled={moving.isLoading}
                  onClick={() => {
                    void move({ businessId, id, to: "invoice" }).then(
                      (result) => {
                        if (result.data)
                          router.push(`${base}/${result.data.id}`);
                      },
                    );
                  }}
                >
                  Make the invoice
                </Button>
              ) : null}
              {waits && can(me, "credit.collect") ? (
                <Button
                  onClick={() => {
                    setOpen("pay");
                  }}
                >
                  Record a payment
                </Button>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <ShareLink
                  link={`${window.location.origin}${invoice.path}`}
                  name={`${kindWord(kind)} ${title}`}
                  words={`Your ${word} from ${me.name}`}
                />
                <Button
                  variant="outline"
                  onClick={() => {
                    setOpen("download");
                  }}
                >
                  <Download aria-hidden />
                  PDF
                </Button>
              </div>
              <ButtonLink
                variant="outline"
                href={invoice.path}
                target="_blank"
                rel="noreferrer"
              >
                See it as the customer does
              </ButtonLink>
              {quoteOpen ? (
                <Button
                  variant="destructive-outline"
                  onClick={() => {
                    setOpen("decline");
                  }}
                >
                  They said no
                </Button>
              ) : null}
              {waits && invoice.payments.length === 0 ? (
                <Button
                  variant="destructive-outline"
                  onClick={() => {
                    setOpen("cancel");
                  }}
                >
                  Cancel the invoice
                </Button>
              ) : null}
            </>
          )
        }
        facts={[
          ["Total", money(invoice.total)],
          ["Paid", invoice.paid === "0" ? null : money(invoice.paid)],
          ["Left to pay", waits ? money(invoice.left) : null],
          [
            "Customer",
            <Link
              key="customer"
              href={`${app}/customers/${invoice.customerId}`}
              className="underline underline-offset-4"
            >
              {invoice.customer.name}
            </Link>,
          ],
          ["Their number", invoice.customerPhone],
          ["Sent", invoice.issuedOn ? dayWord(invoice.issuedOn) : null],
          [kind === "QUOTE" ? "Good until" : "Due on", dayWord(invoice.dueOn)],
          ["Their order number", invoice.reference],
          [
            kind === "QUOTE" ? "Its invoice" : "From quote",
            invoice.linked ? (
              <Link
                key="linked"
                href={`${base}/${invoice.linked.id}`}
                className="underline underline-offset-4"
              >
                {invoice.linked.number ?? "Draft invoice"}
              </Link>
            ) : null,
          ],
          [
            "Its sale",
            invoice.saleId ? (
              <Link
                key="sale"
                href={`${app}/sales/${invoice.saleId}`}
                className="underline underline-offset-4"
              >
                Open the sale
              </Link>
            ) : null,
          ],
          ["Why it was cancelled", invoice.voidReason],
        ]}
      >
        <Part title="What it is for">
          <ul className="divide-y">
            {invoice.lines.map((line) => (
              <li
                key={line.id}
                className="flex items-start justify-between gap-4 py-2.5"
              >
                <span className="grid min-w-0 gap-0.5">
                  <span className="type-body font-medium [overflow-wrap:anywhere]">
                    {line.name}
                  </span>
                  <span className="type-help [overflow-wrap:anywhere]">
                    {Quantity.format(Quantity.fromWire(line.count))} {line.unit}{" "}
                    at {money(line.unitPrice)}
                    {line.discount === "0"
                      ? ""
                      : `, less ${money(line.discount)}`}
                  </span>
                </span>
                <span className="flex-none font-medium tabular-nums">
                  {money(line.lineTotal)}
                </span>
              </li>
            ))}
          </ul>
          <dl className="grid gap-1.5 border-t border-dashed border-border-strong pt-3">
            {invoice.tax?.parts.map((part) =>
              each(
                `${part.name}, ${rateWord(part.rateBp)}`,
                money(part.amount),
              ),
            )}
            {each("Total", money(invoice.total), true)}
          </dl>
          {invoice.tax?.inclusive ? (
            <p className="type-help">The prices already hold the tax.</p>
          ) : null}
        </Part>
        {invoice.payments.length > 0 ? (
          <Part title="Payments">
            <ul className="divide-y">
              {invoice.payments.map((payment) => (
                <li
                  key={payment.id}
                  className="flex items-start justify-between gap-4 py-2.5"
                >
                  <span className="grid min-w-0 gap-0.5">
                    <span className="type-body">{when(payment.at)}</span>
                    <span className="type-help [overflow-wrap:anywhere]">
                      {payment.verified
                        ? "Confirmed by the mobile money provider"
                        : `Recorded by you${payment.note ? `. ${payment.note}` : ""}`}
                    </span>
                  </span>
                  <span className="flex-none font-medium tabular-nums">
                    {money(payment.amount)}
                  </span>
                </li>
              ))}
            </ul>
          </Part>
        ) : null}
        {invoice.note || invoice.terms ? (
          <Part title="Words to the customer">
            {invoice.note ? (
              <p className="type-body whitespace-pre-line [overflow-wrap:anywhere]">
                {invoice.note}
              </p>
            ) : null}
            {invoice.terms ? (
              <p className="type-help whitespace-pre-line [overflow-wrap:anywhere]">
                {invoice.terms}
              </p>
            ) : null}
          </Part>
        ) : null}
      </RecordPage>

      {open === "pay" ? (
        <TakePayment
          businessId={businessId}
          invoice={invoice}
          onClose={close}
        />
      ) : null}
      {open === "cancel" ? (
        <CancelInvoice
          businessId={businessId}
          invoice={invoice}
          onClose={close}
        />
      ) : null}
      {open === "issue" ? (
        <Confirm
          title={`Issue this ${word} for ${money(invoice.total)}?`}
          confirmLabel={`Issue the ${word}`}
          onClose={close}
          onConfirm={async () => {
            const { error } = await move({ businessId, id, to: "issue" });
            if (!error) saved(`Issued. Share it with ${invoice.customer.name}`);
            return error;
          }}
        >
          {kind === "QUOTE"
            ? "It gets its number and can be shared. Nothing leaves your stock and nothing is owed."
            : `It gets its number and can be shared. Its goods leave your stock now, and ${invoice.customer.name} owes ${money(invoice.total)}. After this it cannot be changed, only paid or cancelled.`}
        </Confirm>
      ) : null}
      {open === "remove" ? (
        <Confirm
          title="Delete this draft?"
          confirmLabel="Delete it"
          destructive
          onClose={close}
          onConfirm={async () => {
            const { error } = await remove({ businessId, id });
            if (!error) router.push(base);
            return error;
          }}
        >
          Nobody was sent it. It is gone for good.
        </Confirm>
      ) : null}
      {open === "decline" ? (
        <Confirm
          title="Did they turn this quote down?"
          confirmLabel="They said no"
          onClose={close}
          onConfirm={async () =>
            (await move({ businessId, id, to: "decline" })).error
          }
        >
          It is kept, marked as declined.
        </Confirm>
      ) : null}
      {open === "download" ? (
        <Confirm
          title={`Download ${title}?`}
          confirmLabel="Download"
          onClose={close}
          onConfirm={() => {
            const link = document.createElement("a");
            link.href = `${invoice.path}/pdf`;
            link.download = "";
            link.click();
            return Promise.resolve(undefined);
          }}
        >
          A PDF with your logo, ready to print or to send.
        </Confirm>
      ) : null}
    </section>
  );
}

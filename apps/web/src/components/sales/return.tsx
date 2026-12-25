"use client";

import {
  Money,
  newId,
  Quantity,
  REFUND_METHODS,
  type RefundMethod,
  refundWord,
  RETURN_REASONS,
  type ReturnReason,
  returnReasonWord,
  returnWorth,
  type SaleView,
} from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { SelectField } from "@/components/ui/select-field";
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
import { Textarea } from "@/components/ui/textarea";
import { useReturnSaleMutation } from "@/redux/sales-api";

type MoneyBack = Exclude<RefundMethod, "CREDIT_REDUCTION">;
const MONEY_BACK = REFUND_METHODS.filter(
  (method): method is MoneyBack => method !== "CREDIT_REDUCTION",
);

const count = (wire: bigint | string) =>
  Quantity.format(Quantity.of(BigInt(wire)));

/** What was typed as a count, or null when it does not read as one. */
const typed = (text: string): null | Quantity => {
  try {
    const value = Quantity.parse(text.trim());
    return value < 0n ? null : value;
  } catch {
    return null;
  }
};

/**
 * UI-SPEC 4.3 item 114: take goods back. How many of each line, whether
 * they go back on the shelf, why, and how the customer gets their money.
 * The sale itself is never changed.
 */
export function ReturnDialog({
  businessId,
  managesReturns,
  onClose,
  sale,
}: {
  businessId: string;
  /** May say a made-to-order item's ingredients go back: a manager's choice. */
  managesReturns: boolean;
  onClose: () => void;
  sale: SaleView;
}) {
  const id = useId();
  // One id for this dialog: a second press sends the same return, not another.
  const [returnId] = useState(newId);
  const [send, state] = useReturnSaleMutation();
  const left = sale.lines
    .map((line) => ({
      ...line,
      left: BigInt(line.count) - BigInt(line.returned),
    }))
    .filter((line) => line.left > 0n);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});
  // For a made-to-order item: its ingredients go back only when a manager
  // says it was never made.
  const [unmade, setUnmade] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState<ReturnReason>("CHANGED_MIND");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<MoneyBack>("CASH");
  const [checked, setChecked] = useState(false);
  const whole = sale.kind === "AMOUNT_ONLY";

  const picks = left.flatMap((line) => {
    const text = counts[line.id]?.trim() ?? "";
    if (text === "") return [];
    const value = typed(text);
    return [
      {
        count: value,
        line,
        problem:
          value === null || value === 0n
            ? "Enter how many, such as 1 or 0.5."
            : value > line.left
              ? `Only ${count(line.left)} can still come back.`
              : undefined,
      },
    ];
  });
  const sound = picks.every((pick) => !pick.problem);
  const nothing = !whole && picks.length === 0;
  const worth =
    sound && !nothing
      ? returnWorth(
          sale,
          picks.map((pick) => ({
            count: pick.count ?? Quantity.of(0n),
            saleLineId: pick.line.id,
          })),
          method,
        )
      : null;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setChecked(true);
    if (!worth) return;
    void send({
      body: {
        id: returnId,
        lines: picks.map((pick) => ({
          count: (pick.count ?? 0n).toString(),
          id: newId(),
          ingredientsBack:
            managesReturns &&
            pick.line.made === true &&
            (unmade[pick.line.id] ?? false),
          restock: !damaged[pick.line.id],
          saleLineId: pick.line.id,
        })),
        note: note.trim() || null,
        overrideId: null,
        reason,
        refunds: worth.refunds.map((refund) => ({
          amount: Money.toWire(refund.amount),
          id: newId(),
          method: refund.method,
        })),
      },
      businessId,
      saleId: sale.id,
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
          onSubmit={submit}
          noValidate
          className="grid grid-cols-[minmax(0,1fr)] gap-5"
        >
          <DialogHeader>
            <DialogTitle>Return from sale {sale.number}</DialogTitle>
            <DialogDescription>
              {whole
                ? "This sale was an amount with no items, so all of it comes back."
                : "Enter how many of each item came back. The sale itself stays as it was."}
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          {left.map((line) => {
            const pick = picks.find((one) => one.line.id === line.id);
            const problem = checked ? pick?.problem : undefined;
            return (
              <div key={line.id} className="grid gap-2">
                <Field {...(problem ? { "data-invalid": true } : {})}>
                  <FieldLabel
                    htmlFor={`${id}-${line.id}`}
                    className="[overflow-wrap:anywhere]"
                  >
                    {line.name}
                  </FieldLabel>
                  <Input
                    id={`${id}-${line.id}`}
                    value={counts[line.id] ?? ""}
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={12}
                    placeholder="0"
                    className="sm:max-w-40"
                    aria-invalid={problem ? true : undefined}
                    onChange={(event) => {
                      setCounts((held) => ({
                        ...held,
                        [line.id]: event.target.value,
                      }));
                    }}
                  />
                  {problem ? (
                    <FieldError>{problem}</FieldError>
                  ) : (
                    <FieldDescription>
                      {count(line.left)} of {count(line.count)} can come back,
                      at {money(line.unitPrice)} each
                      {line.discount !== "0" ? " less the discount" : ""}.
                    </FieldDescription>
                  )}
                </Field>
                {line.made ? (
                  managesReturns ? (
                    <label className="type-body flex min-h-11 items-center gap-2">
                      <Checkbox
                        checked={unmade[line.id] ?? false}
                        onCheckedChange={(on) => {
                          setUnmade((held) => ({ ...held, [line.id]: on }));
                        }}
                      />
                      It was never made: put its ingredients back in stock
                    </label>
                  ) : (
                    <p className="type-help">
                      Made to order: nothing goes back in stock.
                    </p>
                  )
                ) : (
                  <label className="type-body flex min-h-11 items-center gap-2">
                    <Checkbox
                      checked={damaged[line.id] ?? false}
                      onCheckedChange={(on) => {
                        setDamaged((held) => ({ ...held, [line.id]: on }));
                      }}
                    />
                    Damaged: do not put it back in stock
                  </label>
                )}
              </div>
            );
          })}
          {checked && nothing ? (
            <p role="alert" className="type-help text-destructive">
              Enter how many came back of at least one item.
            </p>
          ) : null}
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${id}-reason`}>Why</FieldLabel>
            <SelectField
              id={`${id}-reason`}
              value={reason}
              onChange={(next) => {
                setReason(next as ReturnReason);
              }}
            >
              {RETURN_REASONS.map((option) => (
                <option key={option} value={option}>
                  {returnReasonWord(option)}
                </option>
              ))}
            </SelectField>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>Note (optional)</FieldLabel>
            <Textarea
              placeholder="Customer brought it back unopened"
              id={`${id}-note`}
              value={note}
              maxLength={300}
              rows={2}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </Field>
          <Field className="min-w-0">
            <FieldLabel htmlFor={`${id}-method`}>
              How the money goes back
            </FieldLabel>
            <SelectField
              id={`${id}-method`}
              value={method}
              onChange={(next) => {
                setMethod(next as MoneyBack);
              }}
            >
              {MONEY_BACK.map((option) => (
                <option key={option} value={option}>
                  {refundWord(option)}
                </option>
              ))}
            </SelectField>
            <FieldDescription>
              Omari records it. You give the money yourself. What the customer
              still owes on this sale comes off their credit first.
            </FieldDescription>
          </Field>
          {worth ? (
            <div className="grid gap-1 border-t pt-3" aria-live="polite">
              <p className="type-body flex justify-between gap-3 font-semibold">
                <span>Gives back</span>
                <span className="flex-none">{Money.format(worth.total)}</span>
              </p>
              {worth.refunds.map((refund) => (
                <p
                  key={refund.method}
                  className="type-help flex justify-between gap-3"
                >
                  <span className="min-w-0">{refundWord(refund.method)}</span>
                  <span className="flex-none">
                    {Money.format(refund.amount)}
                  </span>
                </p>
              ))}
            </div>
          ) : null}
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Working" : "Record the return"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

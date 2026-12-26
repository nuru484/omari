"use client";

import { Money, type PlanRow } from "@omari/core";
import Link from "next/link";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, ListState } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { saved } from "@/components/edit-part";
import { ListSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  usePlansQuery,
  useSavePlanMutation,
  useSmsPacksQuery,
} from "@/redux/console-api";

const percent = (basisPoints: number) =>
  `${(basisPoints / 100).toLocaleString("en-GH", { maximumFractionDigits: 2 })}%`;

/** A percentage as typed, from 0 to 10 with two decimals at most, in hundredths; or null. */
export const typedPercent = (text: string): null | number => {
  const tidy = text.trim().replace(/%$/, "").trim();
  if (!/^[0-9]{1,2}(\.[0-9]{1,2})?$/.test(tidy)) return null;
  const basisPoints = Math.round(Number(tidy) * 100);
  return basisPoints <= 1000 ? basisPoints : null;
};

/** One plan's fee, changed where it is read. */
function Fee({ plan }: { plan: PlanRow }) {
  const id = useId();
  const [save, state] = useSavePlanMutation();
  const [text, setText] = useState(String(plan.feeBasisPoints / 100));
  const [problem, setProblem] = useState<string>();
  const [editing, setEditing] = useState(false);
  const typed = typedPercent(text);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (typed === null) {
      setProblem("Enter 0 to 10, such as 1 or 1.5.");
      return;
    }
    setProblem(undefined);
    const { businesses: _businesses, ...kept } = plan;
    void save({ ...kept, feeBasisPoints: typed }).then((result) => {
      if (result.error) return;
      saved(`${plan.name} is now charged ${percent(typed)}`);
      setEditing(false);
    });
  };
  return (
    <li className="list-line grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
      <div className="grid min-w-0 gap-0.5">
        <p className="type-body font-semibold [overflow-wrap:anywhere]">
          {plan.name}
        </p>
        <p className="type-help">
          {plan.businesses === 1
            ? "1 business"
            : `${plan.businesses.toLocaleString("en-GH")} businesses`}
          .
        </p>
      </div>
      {editing ? (
        <form
          onSubmit={submit}
          noValidate
          className="flex flex-wrap items-end gap-2"
        >
          <Field
            className="w-28"
            {...(problem ? { "data-invalid": true } : {})}
          >
            <FieldLabel htmlFor={id}>Fee, in %</FieldLabel>
            <Input
              id={id}
              value={text}
              inputMode="decimal"
              maxLength={5}
              placeholder="1.5"
              autoComplete="off"
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          </Field>
          <Button
            type="submit"
            variant="outline"
            disabled={state.isLoading || typed === plan.feeBasisPoints}
          >
            {state.isLoading ? "Saving" : "Save"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setText(String(plan.feeBasisPoints / 100));
              setProblem(undefined);
              setEditing(false);
            }}
          >
            Cancel
          </Button>
          {problem ? (
            <FieldError className="basis-full">{problem}</FieldError>
          ) : null}
        </form>
      ) : (
        <div className="flex items-center gap-4">
          <p className="text-xl font-semibold tabular-nums">
            {percent(plan.feeBasisPoints)}
          </p>
          <Button
            variant="outline"
            size="sm"
            aria-label={`Change the fee on ${plan.name}`}
            onClick={() => {
              setEditing(true);
            }}
          >
            Change
          </Button>
        </div>
      )}
      <div className="sm:col-span-2 empty:hidden">
        <ChangeError error={state.error} />
      </div>
    </li>
  );
}

/** What each side takes from one payment, worked out as it is typed. */
function Example({ plans }: { plans: readonly PlanRow[] }) {
  const id = useId();
  const [amount, setAmount] = useState("100");
  const [provider, setProvider] = useState("1.95");
  let pesewas = 0n;
  try {
    pesewas = Money.parse(amount.trim().replaceAll(",", "") || "0");
  } catch {
    pesewas = 0n;
  }
  const share = (basisPoints: number) =>
    (pesewas * BigInt(basisPoints) + 5_000n) / 10_000n;
  const theirs = share(typedPercent(provider) ?? 0);
  return (
    <section className="grid gap-4 panel">
      <div className="grid gap-1">
        <h2 className="type-section-title">What everyone gets</h2>
        <p className="type-help max-w-prose">
          An example only. Put in what Paystack or Hubtel agrees to charge you.
        </p>
      </div>
      <div className="flex flex-wrap gap-4">
        <Field className="w-40">
          <FieldLabel htmlFor={`${id}-amount`}>Customer pays, GHS</FieldLabel>
          <Input
            id={`${id}-amount`}
            value={amount}
            inputMode="decimal"
            placeholder="100"
            maxLength={10}
            onChange={(event) => {
              setAmount(event.target.value);
            }}
          />
        </Field>
        <Field className="w-40">
          <FieldLabel htmlFor={`${id}-provider`}>Provider takes, %</FieldLabel>
          <Input
            id={`${id}-provider`}
            value={provider}
            inputMode="decimal"
            placeholder="1.95"
            maxLength={5}
            onChange={(event) => {
              setProvider(event.target.value);
            }}
          />
        </Field>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-96 text-left text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2 pr-4 font-semibold">Plan</th>
              <th className="py-2 pr-4 text-right font-semibold">Provider</th>
              <th className="py-2 pr-4 text-right font-semibold">Omari</th>
              <th className="py-2 text-right font-semibold">The shop</th>
            </tr>
          </thead>
          <tbody>
            {plans.map((plan) => {
              const ours = share(plan.feeBasisPoints);
              return (
                <tr key={plan.id} className="border-b last:border-b-0">
                  <td className="py-2.5 pr-4">{plan.name}</td>
                  <td className="py-2.5 pr-4 text-right">
                    {Money.format(Money.of(theirs))}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-semibold">
                    {Money.format(Money.of(ours))}
                  </td>
                  <td className="py-2.5 text-right">
                    {Money.format(Money.of(pesewas - theirs - ours))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * How Omari earns, in one place: its fee on each mobile money payment,
 * the texts it sells and the plans businesses pay for. A payment already
 * started keeps the fee it started with.
 */
export function Pricing() {
  const plans = usePlansQuery();
  const packs = useSmsPacksQuery();
  const rows = plans.data?.plans ?? [];
  const onSale = (packs.data?.packs ?? []).filter((pack) => pack.active);
  const card = (title: string, said: string, href: string, label: string) => (
    <section className="grid content-between gap-4 panel">
      <div className="grid gap-1">
        <h2 className="type-section-title">{title}</h2>
        <p className="type-body text-muted-foreground">{said}</p>
      </div>
      <Link
        href={href}
        className="type-body w-fit font-semibold text-primary-strong underline underline-offset-4"
      >
        {label}
      </Link>
    </section>
  );
  const paid = rows.filter((plan) => plan.active && plan.price !== "0");
  const prices = paid.map((plan) => BigInt(plan.price));
  const least = prices.reduce((a, b) => (b < a ? b : a), prices[0] ?? 0n);
  return (
    <div className="grid gap-5">
      <h1 className="sr-only">Pricing</h1>
      <section className="grid gap-3">
        <div className="grid gap-1">
          <h2 className="type-section-title">Fee on mobile money</h2>
          <p className="type-help max-w-prose">
            Taken from each payment a customer makes, beside the provider&apos;s
            own charge. A change counts from the next payment.
          </p>
        </div>
        <ListState
          error={plans.error}
          loading={plans.isLoading}
          onRetry={() => void plans.refetch()}
          skeleton={<ListSkeleton rows={4} end="button" />}
        />
        {rows.length > 0 ? (
          <ul className="grid">
            {rows.map((plan) => (
              <Fee
                key={`${plan.id}:${String(plan.feeBasisPoints)}`}
                plan={plan}
              />
            ))}
          </ul>
        ) : null}
      </section>
      {rows.length > 0 ? <Example plans={rows} /> : null}
      <div className="grid gap-5 sm:grid-cols-2">
        {card(
          "Texts",
          onSale.length === 0
            ? "No bundle is on sale."
            : `${String(onSale.length)} ${onSale.length === 1 ? "bundle" : "bundles"} on sale, from ${money(String(onSale.map((pack) => BigInt(pack.price)).reduce((a, b) => (b < a ? b : a))))}.`,
          "/console/sms-packs",
          "Change the bundles",
        )}
        {card(
          "Plans",
          paid.length === 0
            ? "Every plan is free."
            : `${String(paid.length)} paid ${paid.length === 1 ? "plan" : "plans"}, from ${money(String(least))} a month.`,
          "/console/plans",
          "Change the plans",
        )}
      </div>
    </div>
  );
}

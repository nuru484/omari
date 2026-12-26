"use client";

import { Money, type PlanRow } from "@omari/core";
import { type SubmitEvent, useId, useState } from "react";

import { TableSkeleton } from "@/components/skeletons";
import { ChangeError, ListState } from "@/components/business/shared";
import { money } from "@/components/catalogue/shared";
import { SelectField } from "@/components/ui/select-field";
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
  useGiveSubscriptionTimeMutation,
  useMoveToPlanMutation,
  usePlansQuery,
  useSavePlanMutation,
} from "@/redux/console-api";

const count = (n: number) => n.toLocaleString("en-GH");

/** Hundredths of a percent as a percentage, such as 1.5%. */
const percent = (basisPoints: number) =>
  `${(basisPoints / 100).toLocaleString("en-GH", { maximumFractionDigits: 2 })}%`;

/** A percentage as typed, from 0 to 10 with two decimals at most, in hundredths; or null. */
const typedPercent = (text: string): null | number => {
  const tidy = text.trim().replace(/%$/, "").trim();
  if (!/^[0-9]{1,2}(\.[0-9]{1,2})?$/.test(tidy)) return null;
  const basisPoints = Math.round(Number(tidy) * 100);
  return basisPoints <= 1000 ? basisPoints : null;
};

/** A whole number as typed, from least to most; or null. */
const typedWhole = (text: string, least: number, most: number) => {
  const tidy = text.trim().replaceAll(",", "");
  if (!/^[0-9]{1,7}$/.test(tidy)) return null;
  const n = Number(tidy);
  return n >= least && n <= most ? n : null;
};

const LIMITS = [
  ["maxBranches", "Branches", "Open branches.", 1],
  [
    "maxStaff",
    "Staff",
    "People besides the owner. An invitation still open counts.",
    0,
  ],
  ["maxDevices", "Phones", "Phones approved to sell.", 1],
] as const;

type LimitKey = (typeof LIMITS)[number][0];

/** Adds a plan, or changes one. */
export function PlanForm({
  onClose,
  plan,
  position,
}: {
  onClose: () => void;
  plan: null | PlanRow;
  /** Where a new plan goes: after the last. */
  position: number;
}) {
  const id = useId();
  const [save, state] = useSavePlanMutation();
  const [name, setName] = useState(plan?.name ?? "");
  const [price, setPrice] = useState(
    plan ? money(plan.price).replace("GHS ", "").replaceAll(",", "") : "",
  );
  const [fee, setFee] = useState(plan ? String(plan.feeBasisPoints / 100) : "");
  const [allowance, setAllowance] = useState(
    plan ? String(plan.smsAllowance) : "0",
  );
  const [limits, setLimits] = useState<Record<LimitKey, string>>({
    maxBranches:
      plan?.maxBranches === null || !plan ? "" : String(plan.maxBranches),
    maxDevices:
      plan?.maxDevices === null || !plan ? "" : String(plan.maxDevices),
    maxStaff: plan?.maxStaff === null || !plan ? "" : String(plan.maxStaff),
  });
  const [active, setActive] = useState(plan?.active ?? true);
  const [isDefault, setIsDefault] = useState(plan?.isDefault ?? false);
  const [problems, setProblems] = useState<Partial<Record<string, string>>>({});
  const wasDefault = plan?.isDefault ?? false;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const tidyName = name.replace(/\s+/g, " ").trim();
    let pesewas: null | string = null;
    try {
      const amount = Money.parse(price.trim().replaceAll(",", "") || "x");
      if (amount >= 0n) pesewas = Money.toWire(amount);
    } catch {
      pesewas = null;
    }
    const basisPoints = typedPercent(fee);
    const credits = typedWhole(allowance, 0, 1_000_000);
    const bounds = Object.fromEntries(
      LIMITS.map(([key, , , least]) => [
        key,
        limits[key].trim() === ""
          ? null
          : (typedWhole(limits[key], least, 100_000) ?? Number.NaN),
      ]),
    ) as Record<LimitKey, null | number>;
    const found: Partial<Record<string, string>> = {
      ...(tidyName.length < 2 ? { name: "Give the plan a name." } : {}),
      ...(pesewas === null
        ? { price: "Enter the price in cedis, such as 0, 50 or 149.50." }
        : {}),
      ...(basisPoints === null
        ? { fee: "Enter a percentage from 0 to 10, such as 1 or 1.5." }
        : {}),
      ...(credits === null
        ? { allowance: "Enter a whole number, from 0 to 1,000,000." }
        : {}),
      ...(isDefault && !active
        ? { active: "The plan new businesses start on must be offered." }
        : {}),
    };
    for (const [key, , , least] of LIMITS)
      if (Number.isNaN(bounds[key]))
        found[key] =
          `Leave it empty for no limit, or enter a whole number from ${String(least)}.`;
    setProblems(found);
    if (
      Object.keys(found).length > 0 ||
      pesewas === null ||
      basisPoints === null ||
      credits === null
    )
      return;
    void save({
      active,
      feeBasisPoints: basisPoints,
      ...(plan ? { id: plan.id } : {}),
      isDefault,
      ...bounds,
      name: tidyName,
      position: plan?.position ?? position,
      price: pesewas,
      smsAllowance: credits,
    }).then((result) => {
      if (!result.error) onClose();
    });
  };

  const textField = (
    key: string,
    label: string,
    value: string,
    set: (text: string) => void,
    options: {
      help?: string;
      inputMode: "decimal" | "numeric";
      placeholder?: string;
    },
  ) => (
    <Field key={key} {...(problems[key] ? { "data-invalid": true } : {})}>
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${key}`}
        value={value}
        inputMode={options.inputMode}
        maxLength={14}
        autoComplete="off"
        {...(options.placeholder ? { placeholder: options.placeholder } : {})}
        aria-invalid={problems[key] ? true : undefined}
        onChange={(event) => {
          set(event.target.value);
        }}
      />
      {problems[key] ? (
        <FieldError>{problems[key]}</FieldError>
      ) : options.help ? (
        <FieldDescription>{options.help}</FieldDescription>
      ) : null}
    </Field>
  );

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
            <DialogTitle>{plan ? "Change the plan" : "Add a plan"}</DialogTitle>
            <DialogDescription>
              A change reaches every business on the plan. A mobile money
              payment already started keeps the fee it started with.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problems.name ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              placeholder="Growth"
              id={`${id}-name`}
              value={name}
              maxLength={60}
              autoComplete="off"
              aria-invalid={problems.name ? true : undefined}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            {problems.name ? <FieldError>{problems.name}</FieldError> : null}
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            {textField("price", "Price a month, in cedis", price, setPrice, {
              help: "0 for a free plan.",
              placeholder: "49.00",
              inputMode: "decimal",
            })}
            {textField("fee", "Fee on mobile money, in %", fee, setFee, {
              help: "Omari's share of each payment.",
              placeholder: "1.5",
              inputMode: "decimal",
            })}
          </div>
          <div className="grid gap-5 sm:grid-cols-3">
            {LIMITS.map(([key, label, help]) =>
              textField(
                key,
                label,
                limits[key],
                (text) => {
                  setLimits((was) => ({ ...was, [key]: text }));
                },
                { help, inputMode: "numeric", placeholder: "No limit" },
              ),
            )}
          </div>
          {textField("allowance", "Texts a month", allowance, setAllowance, {
            help: "It starts again on the 1st, and a change counts at once. 0 for none.",
            placeholder: "200",
            inputMode: "numeric",
          })}
          <div className="grid gap-3">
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
                Offered: a business can be put on it.
              </Label>
            </div>
            {problems.active ? (
              <p className="type-help text-destructive">{problems.active}</p>
            ) : null}
            <div className="flex items-start gap-2">
              <Checkbox
                id={`${id}-default`}
                className="mt-0.5"
                checked={isDefault}
                disabled={wasDefault}
                onCheckedChange={(on) => {
                  setIsDefault(on);
                }}
              />
              <div className="grid min-w-0 gap-1">
                <Label htmlFor={`${id}-default`}>
                  New businesses start on it.
                </Label>
                <p className="type-help">
                  {wasDefault
                    ? "To change this, choose another plan for new businesses."
                    : "Only one plan is. Choosing this one stops the other being it; businesses already on a plan stay on it."}
                </p>
              </div>
            </div>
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
  "Plan",
  "A month",
  "Mobile money fee",
  "Branches",
  "Staff",
  "Phones",
  "Texts a month",
  "Businesses",
  "Status",
  "Actions",
] as const;
const AT_RIGHT: readonly string[] = COLUMNS.slice(1, 8);
const most = (n: null | number) => (n === null ? "No limit" : count(n));

/**
 * What a business pays Omari each month and may do (design 7.25). Plans
 * are data: a price or a limit changes here, not in a release. A plan is
 * never deleted, since businesses may be on it; it stops being offered.
 */
export function Plans() {
  const plans = usePlansQuery();
  const [editing, setEditing] = useState<"new" | null | PlanRow>(null);
  const rows = plans.data?.plans ?? [];
  const price = (row: PlanRow) =>
    row.price === "0" ? "Free" : money(row.price);
  const status = (row: PlanRow) => (
    <Badge variant={row.active ? "success" : "secondary"}>
      {row.active ? "Offered" : "Not offered"}
    </Badge>
  );
  const change = (row: PlanRow) => (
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
      <h1 className="sr-only">Plans</h1>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="type-help max-w-prose min-w-0 flex-1 basis-64">
          What a business pays each month, what it may have, and Omari&apos;s
          fee on its mobile money payments. A business above a limit keeps what
          it has and cannot add more.
        </p>
        <Button
          onClick={() => {
            setEditing("new");
          }}
        >
          Add a plan
        </Button>
      </div>
      <ListState
        error={plans.error}
        loading={plans.isLoading}
        onRetry={() => void plans.refetch()}
        skeleton={
          <TableSkeleton
            columns={COLUMNS}
            right={AT_RIGHT}
            rows={4}
            end="button"
          />
        }
      />
      {rows.length > 0 ? (
        <>
          <ul className="grid gap-3 @[64rem]/main:hidden">
            {rows.map((row) => (
              <li key={row.id} className="list-line grid gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="grid min-w-0 gap-1">
                    <p className="type-body font-semibold [overflow-wrap:anywhere]">
                      {row.name}
                    </p>
                    <p className="type-body">
                      {price(row)}
                      {row.price === "0" ? "" : " a month"}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {status(row)}
                      {row.isDefault ? (
                        <span className="type-help">
                          New businesses start here
                        </span>
                      ) : null}
                    </div>
                  </div>
                  {change(row)}
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                  {(
                    [
                      ["Mobile money fee", percent(row.feeBasisPoints)],
                      ["Branches", most(row.maxBranches)],
                      ["Staff", most(row.maxStaff)],
                      ["Phones", most(row.maxDevices)],
                      ["Texts a month", count(row.smsAllowance)],
                      ["Businesses", count(row.businesses)],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label}>
                      <dt className="type-help">{label}</dt>
                      <dd className="type-body font-medium tabular-nums">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
          <Table className="hidden @[64rem]/main:table [&_td]:px-3 [&_th]:px-3">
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
                  <TableCell className="whitespace-normal">
                    <p className="font-medium [overflow-wrap:anywhere]">
                      {row.name}
                    </p>
                    {row.isDefault ? (
                      <p className="type-help">New businesses start here</p>
                    ) : null}
                  </TableCell>
                  {[
                    price(row),
                    percent(row.feeBasisPoints),
                    most(row.maxBranches),
                    most(row.maxStaff),
                    most(row.maxDevices),
                    count(row.smsAllowance),
                    count(row.businesses),
                  ].map((value, at) => (
                    <TableCell key={at} className="text-right tabular-nums">
                      {value}
                    </TableCell>
                  ))}
                  <TableCell>{status(row)}</TableCell>
                  <TableCell>{change(row)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : null}
      {editing ? (
        <PlanForm
          plan={editing === "new" ? null : editing}
          position={rows.length}
          onClose={() => {
            setEditing(null);
          }}
        />
      ) : null}
    </section>
  );
}

/** A person at Omari moves a business to another plan, saying why. */
export function MoveToPlan({
  businessId,
  businessName,
  current,
  onClose,
}: {
  businessId: string;
  businessName: string;
  current: string;
  onClose: () => void;
}) {
  const id = useId();
  const plans = usePlansQuery();
  const [move, state] = useMoveToPlanMutation();
  const offered = (plans.data?.plans ?? []).filter(
    (plan) => plan.active && plan.id !== current,
  );
  const [planId, setPlanId] = useState("");
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{ plan?: string; reason?: string }>(
    {},
  );
  const chosen = planId === "" ? (offered[0]?.id ?? "") : planId;
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const why = reason.trim();
    setProblems({
      ...(chosen ? {} : { plan: "Choose a plan." }),
      ...(why.length < 3 ? { reason: "Say why, in a few words." } : {}),
    });
    if (!chosen || why.length < 3) return;
    void move({ businessId, planId: chosen, reason: why }).then((result) => {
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
            <DialogTitle>Move {businessName} to another plan?</DialogTitle>
            <DialogDescription>
              Its limits and fee change from now on; what it already has above a
              limit stays. The business sees the move, and your reason is kept
              in the audit trail.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error ?? plans.error} />
          <Field {...(problems.plan ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-plan`}>Plan</FieldLabel>
            {plans.data && offered.length === 0 ? (
              <p className="type-help">
                No other plan is offered. Add one under Plans first.
              </p>
            ) : (
              <SelectField
                id={`${id}-plan`}
                value={chosen}
                disabled={!plans.data}
                onChange={(next) => {
                  setPlanId(next);
                }}
              >
                {offered.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </SelectField>
            )}
            {problems.plan ? <FieldError>{problems.plan}</FieldError> : null}
          </Field>
          <Field {...(problems.reason ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
            <Textarea
              placeholder="The owner asked for a bigger plan"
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
            <Button
              type="submit"
              disabled={state.isLoading || offered.length === 0}
            >
              {state.isLoading ? "Moving" : "Move the business"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A person at Omari gives a business days of its plan, saying why. */
export function GiveDays({
  businessId,
  businessName,
  onClose,
}: {
  businessId: string;
  businessName: string;
  onClose: () => void;
}) {
  const id = useId();
  const [give, state] = useGiveSubscriptionTimeMutation();
  const [days, setDays] = useState("");
  const [reason, setReason] = useState("");
  const [problems, setProblems] = useState<{ days?: string; reason?: string }>(
    {},
  );
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const howMany = typedWhole(days, 1, 366);
    const why = reason.trim();
    setProblems({
      ...(howMany === null
        ? { days: "Enter a whole number of days, from 1 to 366." }
        : {}),
      ...(why.length < 3 ? { reason: "Say why, in a few words." } : {}),
    });
    if (howMany === null || why.length < 3) return;
    void give({ businessId, days: howMany, reason: why }).then((result) => {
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
            <DialogTitle>Give {businessName} days of its plan?</DialogTitle>
            <DialogDescription>
              Added to the time it has, or from today where that has run out. A
              suspended business has mobile money and messages back at once.
              Your reason is kept in the audit trail.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problems.days ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-days`}>Days</FieldLabel>
            <Input
              placeholder="30"
              id={`${id}-days`}
              value={days}
              inputMode="numeric"
              maxLength={3}
              autoComplete="off"
              className="sm:max-w-40"
              aria-invalid={problems.days ? true : undefined}
              onChange={(event) => {
                setDays(event.target.value);
              }}
            />
            {problems.days ? <FieldError>{problems.days}</FieldError> : null}
          </Field>
          <Field {...(problems.reason ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
            <Textarea
              placeholder="Payment was delayed by the network"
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
              {state.isLoading ? "Giving" : "Give the days"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

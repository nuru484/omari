"use client";

import {
  can,
  type MembershipView,
  newId,
  rateWord,
  type TaxCategoryView,
  type TaxRuleView,
  type TaxSettingsView,
  zTin,
} from "@omari/core";
import { dayWord } from "@/lib/day";
import { DateField } from "@/components/ui/date-field";
import { type SubmitEvent, useId, useState } from "react";

import { ChangeError, Confirm, ListState } from "@/components/business/shared";
import { SelectField } from "@/components/ui/select-field";
import { todayInGhana } from "@/components/stock/shared";
import { FactList } from "@/components/business/detail";
import { EditActions, EditPart, saved } from "@/components/edit-part";
import {
  FactsSkeleton,
  ListSkeleton,
  Loading,
  PanelSkeleton,
} from "@/components/skeletons";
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
  useAddTaxRuleMutation,
  useEndTaxRuleMutation,
  useProductTaxQuery,
  useRemoveTaxRuleMutation,
  useSaveTaxCategoryMutation,
  useSaveTaxSettingsMutation,
  useSetProductTaxMutation,
  useTaxSettingsQuery,
} from "@/redux/tax-api";

const STATE_WORDS = {
  ENDED: "Ended",
  IN_FORCE: "In force",
  TO_COME: "To come",
} as const;

/** A percentage as typed, "15" or "2.5", in hundredths of a percent; null when it is not one. */
function typedRate(text: string): null | number {
  const tidy = text.trim().replace("%", "");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(tidy)) return null;
  const rateBp = Math.round(Number(tidy) * 100);
  return rateBp >= 1 && rateBp <= 10_000 ? rateBp : null;
}

/** On or off, how prices are set, and the TIN that goes on receipts. */
function SettingsForm({
  businessId,
  onDone,
  view,
}: {
  businessId: string;
  onDone: () => void;
  view: TaxSettingsView;
}) {
  const id = useId();
  const [save, state] = useSaveTaxSettingsMutation();
  const [enabled, setEnabled] = useState(view.enabled);
  const [inclusive, setInclusive] = useState(view.inclusive);
  const [tin, setTin] = useState(view.tin ?? "");
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = tin.trim() === "" ? null : zTin.safeParse(tin);
    if (typed && !typed.success) {
      setProblem(
        "A TIN is a letter and ten digits, such as C0012345679, or a Ghana Card number.",
      );
      return;
    }
    if (enabled && !typed) {
      setProblem("Enter your TIN to charge tax.");
      return;
    }
    setProblem(undefined);
    void save({
      businessId,
      enabled,
      inclusive,
      tin: typed?.data ?? null,
    }).then((result) => {
      if (!result.data) return;
      saved("Saved. Your phones charge by it once they next sync.");
      onDone();
    });
  };
  return (
    <form onSubmit={submit} noValidate className="grid gap-5 sm:max-w-xl">
      <Field {...(problem ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-tin`}>
          Taxpayer identification number (TIN)
        </FieldLabel>
        <Input
          placeholder="C0012345679"
          id={`${id}-tin`}
          value={tin}
          maxLength={20}
          autoComplete="off"
          autoCapitalize="characters"
          className="sm:max-w-xs"
          aria-invalid={problem ? true : undefined}
          onChange={(event) => {
            setTin(event.target.value);
          }}
        />
        {problem ? (
          <FieldError>{problem}</FieldError>
        ) : (
          <FieldDescription>
            It is printed on your receipts once tax is on.
          </FieldDescription>
        )}
      </Field>
      <div className="flex items-start gap-2">
        <Checkbox
          id={`${id}-on`}
          className="mt-0.5"
          checked={enabled}
          onCheckedChange={setEnabled}
        />
        <Label htmlFor={`${id}-on`} className="min-w-0">
          Charge tax on sales
        </Label>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-how`}>How your prices are set</FieldLabel>
        <SelectField
          id={`${id}-how`}
          value={inclusive ? "in" : "out"}
          onChange={(next) => {
            setInclusive(next === "in");
          }}
        >
          <option value="in">My prices already include the tax</option>
          <option value="out">Tax is added on top at the counter</option>
        </SelectField>
        <FieldDescription>
          {inclusive
            ? "A price of GHS 120.00 stays GHS 120.00: the receipt shows the tax inside it."
            : "A price of GHS 100.00 is charged with the tax on top of it."}
        </FieldDescription>
      </Field>
      <EditActions
        busy={state.isLoading}
        error={state.error}
        onCancel={onDone}
      />
    </form>
  );
}

/** A new rule for a category: a name, a rate and the day it starts. */
function AddRule({
  businessId,
  category,
  onClose,
}: {
  businessId: string;
  category: TaxCategoryView;
  onClose: () => void;
}) {
  const id = useId();
  // One id for this form: sent twice, it is one rule.
  const [ruleId] = useState(newId);
  const [add, state] = useAddTaxRuleMutation();
  const [name, setName] = useState("");
  const [rate, setRate] = useState("");
  const [from, setFrom] = useState(todayInGhana());
  const [problems, setProblems] = useState<{
    from?: string;
    name?: string;
    rate?: string;
  }>({});
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const rateBp = typedRate(rate);
    const tidy = name.replace(/\s+/g, " ").trim();
    const day = /^\d{4}-\d{2}-\d{2}$/.test(from);
    setProblems({
      ...(day ? {} : { from: "Choose the day it starts." }),
      ...(tidy.length < 2 ? { name: "Give the tax its name." } : {}),
      ...(rateBp === null
        ? { rate: "Enter the rate as a percentage, such as 15 or 2.5." }
        : {}),
    });
    if (rateBp === null || tidy.length < 2 || !day) return;
    void add({
      businessId,
      categoryId: category.id,
      effectiveFrom: from,
      id: ruleId,
      name: tidy,
      rateBp,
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
            <DialogTitle className="[overflow-wrap:anywhere]">
              Add a tax to {category.name}
            </DialogTitle>
            <DialogDescription>
              It is charged on sales from the day it starts. A rule is never
              edited afterwards: to change a rate, end the rule and add another.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problems.name ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              placeholder="VAT"
              id={`${id}-name`}
              value={name}
              maxLength={40}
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
                As it reads on a receipt, such as VAT.
              </FieldDescription>
            )}
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field {...(problems.rate ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-rate`}>Rate, in percent</FieldLabel>
              <Input
                placeholder="15"
                id={`${id}-rate`}
                value={rate}
                inputMode="decimal"
                maxLength={6}
                autoComplete="off"
                aria-invalid={problems.rate ? true : undefined}
                onChange={(event) => {
                  setRate(event.target.value);
                }}
              />
              {problems.rate ? <FieldError>{problems.rate}</FieldError> : null}
            </Field>
            <Field {...(problems.from ? { "data-invalid": true } : {})}>
              <FieldLabel htmlFor={`${id}-from`}>Starts on</FieldLabel>
              <DateField
                id={`${id}-from`}
                value={from}
                aria-invalid={problems.from ? true : undefined}
                onChange={(next) => {
                  setFrom(next);
                }}
              />
              {problems.from ? <FieldError>{problems.from}</FieldError> : null}
            </Field>
          </div>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Adding" : "Add the tax"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The last day a rule is in force. */
function EndRule({
  businessId,
  onClose,
  rule,
}: {
  businessId: string;
  onClose: () => void;
  rule: TaxRuleView;
}) {
  const id = useId();
  const [end, state] = useEndTaxRuleMutation();
  const [to, setTo] = useState(
    rule.effectiveFrom > todayInGhana() ? rule.effectiveFrom : todayInGhana(),
  );
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to < rule.effectiveFrom) {
      setProblem(
        `Choose a day on or after ${dayWord(rule.effectiveFrom)}, when it started.`,
      );
      return;
    }
    setProblem(undefined);
    void end({ businessId, effectiveTo: to, id: rule.id }).then((result) => {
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
              End {rule.name} at {rateWord(rule.rateBp)}?
            </DialogTitle>
            <DialogDescription>
              It is charged up to the end of the day you choose, and not after.
              Sales already made keep what they were charged.
            </DialogDescription>
          </DialogHeader>
          <ChangeError error={state.error} />
          <Field {...(problem ? { "data-invalid": true } : {})}>
            <FieldLabel htmlFor={`${id}-to`}>Its last day</FieldLabel>
            <DateField
              id={`${id}-to`}
              value={to}
              min={rule.effectiveFrom}
              className="sm:max-w-xs"
              aria-invalid={problem ? true : undefined}
              onChange={(next) => {
                setTo(next);
              }}
            />
            {problem ? <FieldError>{problem}</FieldError> : null}
          </Field>
          <DialogFooter>
            <DialogClose
              render={<Button variant="outline" />}
              disabled={state.isLoading}
            >
              Cancel
            </DialogClose>
            <Button type="submit" disabled={state.isLoading}>
              {state.isLoading ? "Saving" : "End the rule"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Doing =
  | { category: TaxCategoryView; kind: "add" }
  | { kind: "end" | "remove"; rule: TaxRuleView }
  | null;

/** One category: its name, what is charged under it, and its rules newest first. */
function Category({
  businessId,
  category,
  onDo,
}: {
  businessId: string;
  category: TaxCategoryView;
  onDo: (doing: Doing) => void;
}) {
  const [save, saving] = useSaveTaxCategoryMutation();
  const [end, ending] = useEndTaxRuleMutation();
  const [renaming, setRenaming] = useState<null | string>(null);
  const charged = category.rules
    .filter((rule) => rule.state === "IN_FORCE")
    .reduce((sum, rule) => sum + rule.rateBp, 0);
  return (
    <li className="list-line grid gap-3">
      {renaming === null ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="grid min-w-0 gap-1">
            <p className="type-body font-semibold [overflow-wrap:anywhere]">
              {category.name}
            </p>
            <p className="type-help">
              {charged === 0
                ? "No tax is charged under it now."
                : `${rateWord(charged)} is charged under it now.`}{" "}
              {category.isDefault
                ? "Every product is under it unless you set it otherwise."
                : category.products === 1
                  ? "1 product is set to it."
                  : `${String(category.products)} products are set to it.`}
            </p>
            {category.isDefault ? (
              <div>
                <Badge variant="outline">Default</Badge>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setRenaming(category.name);
              }}
            >
              Rename
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onDo({ category, kind: "add" });
              }}
            >
              Add a tax
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            void save({
              adding: false,
              businessId,
              id: category.id,
              name: renaming,
            }).then((result) => {
              if (!result.error) setRenaming(null);
            });
          }}
        >
          <Input
            placeholder="Basic foodstuffs"
            aria-label={`New name for ${category.name}`}
            value={renaming}
            maxLength={60}
            autoComplete="off"
            onChange={(event) => {
              setRenaming(event.target.value);
            }}
          />
          <Button type="submit" size="sm" disabled={saving.isLoading}>
            Save
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setRenaming(null);
            }}
          >
            Cancel
          </Button>
        </form>
      )}
      <ChangeError error={saving.error ?? ending.error} />
      {category.rules.length > 0 ? (
        <ul className="grid gap-2">
          {category.rules.map((rule) => (
            <li
              key={rule.id}
              className="flex flex-col gap-2 border-t pt-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="grid min-w-0 gap-0.5">
                <p className="type-body flex flex-wrap items-center gap-2 [overflow-wrap:anywhere]">
                  <span className="font-semibold">
                    {rule.name}, {rateWord(rule.rateBp)}
                  </span>
                  <Badge
                    variant={
                      rule.state === "IN_FORCE"
                        ? "success"
                        : rule.state === "TO_COME"
                          ? "outline"
                          : "secondary"
                    }
                  >
                    {STATE_WORDS[rule.state]}
                  </Badge>
                </p>
                <p className="type-help">
                  From {dayWord(rule.effectiveFrom)}
                  {rule.effectiveTo
                    ? ` to ${dayWord(rule.effectiveTo)}`
                    : ", with no last day"}
                </p>
              </div>
              {rule.state === "ENDED" ? null : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      onDo({ kind: "end", rule });
                    }}
                  >
                    {rule.effectiveTo ? "Change its last day" : "End"}
                  </Button>
                  {rule.effectiveTo ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={ending.isLoading}
                      onClick={() => {
                        void end({
                          businessId,
                          effectiveTo: null,
                          id: rule.id,
                        });
                      }}
                    >
                      Let it run on
                    </Button>
                  ) : null}
                  {rule.state === "TO_COME" ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      onClick={() => {
                        onDo({ kind: "remove", rule });
                      }}
                    >
                      Take away
                    </Button>
                  ) : null}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * UI-SPEC item 245: tax settings. The TIN, tax on or off, whether prices
 * hold the tax or it is added on top, the categories products are taxed
 * under and their dated rules, and where the rules it started from came
 * from. The owner's to change.
 */
export function TaxSettings({ me }: { me: MembershipView }) {
  const id = useId();
  const { businessId } = me;
  const found = useTaxSettingsQuery(businessId);
  const [saveCategory, savingCategory] = useSaveTaxCategoryMutation();
  const [remove] = useRemoveTaxRuleMutation();
  const [doing, setDoing] = useState<Doing>(null);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const view = found.data;
  const close = () => {
    setDoing(null);
  };
  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="sr-only">Tax</h1>
        <p className="type-help max-w-prose">
          For a business registered for VAT. Until you turn it on, Omari charges
          and shows no tax on your sales.
        </p>
      </div>
      <ListState
        error={found.error}
        loading={found.isLoading}
        onRetry={() => void found.refetch()}
        skeleton={
          <Loading>
            <PanelSkeleton action>
              <FactsSkeleton rows={3} />
            </PanelSkeleton>
            <PanelSkeleton>
              <ListSkeleton bare rows={3} end="button" />
            </PanelSkeleton>
          </Loading>
        }
      />
      {view ? (
        <>
          <EditPart
            title="Charging tax"
            view={
              <FactList
                rows={[
                  ["Tax on sales", view.enabled ? "On" : "Off"],
                  ["Your TIN", view.tin ?? "Not added"],
                  [
                    "Your prices",
                    view.inclusive
                      ? "Already include the tax"
                      : "Tax is added on top",
                  ],
                ]}
              />
            }
          >
            {(done) => (
              <SettingsForm businessId={businessId} view={view} onDone={done} />
            )}
          </EditPart>

          <section className="panel grid gap-4">
            <div className="grid gap-1">
              <h2 className="type-section-title">Categories and rules</h2>
              <p className="type-help max-w-prose">
                A product is taxed by the rules of its category. Set a
                product&apos;s category on its own page, under Products.
              </p>
            </div>
            {view.categories.length === 0 ? (
              <p className="type-help">
                Turn tax on to start from the usual rules, which you can then
                change.
              </p>
            ) : (
              <>
                <ul className="grid gap-3">
                  {view.categories.map((category) => (
                    <Category
                      key={category.id}
                      businessId={businessId}
                      category={category}
                      onDo={setDoing}
                    />
                  ))}
                </ul>
                {adding ? (
                  <form
                    className="grid gap-2 sm:max-w-xl sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (name.trim().length < 2) return;
                      void saveCategory({
                        adding: true,
                        businessId,
                        id: newId(),
                        name,
                      }).then((result) => {
                        if (result.error) return;
                        setName("");
                        setAdding(false);
                      });
                    }}
                  >
                    <Field>
                      <FieldLabel htmlFor={`${id}-category`}>
                        Add a category
                      </FieldLabel>
                      <Input
                        placeholder="Drinks"
                        id={`${id}-category`}
                        value={name}
                        maxLength={60}
                        autoComplete="off"
                        onChange={(event) => {
                          setName(event.target.value);
                        }}
                      />
                    </Field>
                    <Button
                      type="submit"
                      variant="outline"
                      disabled={savingCategory.isLoading}
                    >
                      Add
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setAdding(false);
                      }}
                    >
                      Cancel
                    </Button>
                  </form>
                ) : (
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setAdding(true);
                      }}
                    >
                      Add a category
                    </Button>
                  </div>
                )}
                <ChangeError error={savingCategory.error} />
              </>
            )}
          </section>

          <section className="panel grid gap-2">
            <h2 className="type-section-title">
              Where the usual rules come from
            </h2>
            <p className="type-body max-w-prose">{view.defaultsSource}</p>
            <p className="type-help max-w-prose">
              They are a starting point, not advice. Confirm what your business
              must charge with your accountant or the Ghana Revenue Authority
              before you turn tax on, and change the rules here when the law
              does.
            </p>
          </section>
        </>
      ) : null}

      {doing?.kind === "add" ? (
        <AddRule
          businessId={businessId}
          category={doing.category}
          onClose={close}
        />
      ) : null}
      {doing?.kind === "end" ? (
        <EndRule businessId={businessId} rule={doing.rule} onClose={close} />
      ) : null}
      {doing?.kind === "remove" ? (
        <Confirm
          title={`Take away ${doing.rule.name} at ${rateWord(doing.rule.rateBp)}?`}
          confirmLabel="Take it away"
          destructive
          onClose={close}
          onConfirm={() =>
            remove({ businessId, id: doing.rule.id }).then(
              (result) => result.error,
            )
          }
        >
          It has not started, so nothing was ever charged by it.
        </Confirm>
      ) : null}
    </div>
  );
}

/**
 * On a product's page: what it is taxed as. Shown to the owner once tax
 * is on; a product is under the default category until it is set here.
 */
export function ProductTax({
  me,
  productId,
}: {
  me: MembershipView;
  productId: string;
}) {
  const id = useId();
  const { businessId } = me;
  const owns = me.status === "APPROVED" && can(me.role, "settings.business");
  const settings = useTaxSettingsQuery(businessId, { skip: !owns });
  const tax = owns && settings.data?.enabled ? settings.data : null;
  const held = useProductTaxQuery(
    { businessId, productId },
    { skip: tax === null },
  );
  const [set, state] = useSetProductTaxMutation();
  if (!tax || !held.data) return null;
  return (
    <div className="grid gap-1 sm:max-w-xs">
      <Field>
        <FieldLabel htmlFor={`${id}-tax`}>Taxed as</FieldLabel>
        <SelectField
          id={`${id}-tax`}
          value={held.data.categoryId ?? ""}
          disabled={state.isLoading}
          onChange={(next) => {
            void set({
              businessId,
              categoryId: next || null,
              productId,
            });
          }}
        >
          {tax.categories.map((category) => (
            <option
              key={category.id}
              value={category.isDefault ? "" : category.id}
            >
              {category.name}
            </option>
          ))}
        </SelectField>
      </Field>
      <ChangeError error={state.error} />
    </div>
  );
}

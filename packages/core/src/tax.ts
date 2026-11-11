import { z } from "zod";

import { Money } from "./amounts";
import { zTin } from "./onboarding";
import { zId } from "./schemas";

/*
 * Tax on sales (design 7.23, D14). Off until a business that is
 * registered for VAT enters its TIN and turns it on. A rule is a name
 * and a rate in force from a day; rates are data the business can
 * change, never code. Every rule in force is charged on the same value,
 * as Ghana's VAT Act, 2025 (Act 1151) has it since 1 January 2026. The
 * calculation is here so the phone, with no network, and the server
 * agree to the pesewa.
 */

/** One rate applied to a line. Rates are in hundredths of a percent: 1500 is 15%. */
export interface TaxRate {
  id: string;
  name: string;
  rateBp: number;
}

/** What one rule came to on a line or a sale, in pesewas. */
export interface TaxPart extends TaxRate {
  amount: Money;
}

export interface TaxAmounts {
  parts: TaxPart[];
  /** All the parts together. */
  tax: Money;
}

const NONE: TaxAmounts = { parts: [], tax: Money.of(0n) };

/**
 * The tax on an amount, and each rule's share of it.
 *
 * `inclusive` says how the business prices: true when its prices already
 * hold the tax, so the tax is found inside the amount; false when tax is
 * added on top at the counter. The total is rounded half up to the
 * pesewa once, and the shares add up to it exactly: the pesewas rounding
 * leaves go to the rules that lost most, the first rule first.
 */
export function taxOf(
  amount: Money,
  rates: readonly TaxRate[],
  inclusive: boolean,
): TaxAmounts {
  const all = rates.reduce((sum, rate) => sum + BigInt(rate.rateBp), 0n);
  if (amount <= 0n || all === 0n) return NONE;
  const over = inclusive ? 10_000n + all : 10_000n;
  return splitTax(Money.of((amount * all + over / 2n) / over), rates);
}

/**
 * Shares an amount of tax over the rules it was charged by, in proportion
 * to their rates, to the pesewa: the shares add up to it exactly. Used for
 * a sale's tax, and for the part of it that goes back with a return.
 */
export function splitTax(tax: Money, rates: readonly TaxRate[]): TaxAmounts {
  const all = rates.reduce((sum, rate) => sum + BigInt(rate.rateBp), 0n);
  if (tax <= 0n || all === 0n) return NONE;
  const shares = rates.map((rate, index) => {
    const exact = tax * BigInt(rate.rateBp);
    return { floor: exact / all, index, left: exact % all, rate };
  });
  let spare = tax - shares.reduce((sum, share) => sum + share.floor, 0n);
  for (const share of [...shares].sort((a, b) =>
    a.left === b.left ? a.index - b.index : a.left > b.left ? -1 : 1,
  )) {
    if (spare === 0n) break;
    share.floor += 1n;
    spare -= 1n;
  }
  return {
    parts: shares.map((share) => ({
      ...share.rate,
      amount: Money.of(share.floor),
    })),
    tax: Money.of(tax),
  };
}

/** Parts of several lines added up by rule, in the order the rules first appear. */
export function sumTaxParts(lines: readonly (readonly TaxPart[])[]): TaxPart[] {
  const byRule = new Map<string, TaxPart>();
  for (const part of lines.flat()) {
    const held = byRule.get(part.id);
    byRule.set(
      part.id,
      held ? { ...held, amount: Money.of(held.amount + part.amount) } : part,
    );
  }
  return [...byRule.values()];
}

/** A rule as it is kept: in force from a day, to a day where it was ended. Days as YYYY-MM-DD. */
export interface DatedRule extends TaxRate {
  effectiveFrom: string;
  effectiveTo: null | string;
}

/** The rules in force on a day, in the order given. */
export const rulesOn = <T extends DatedRule>(
  rules: readonly T[],
  day: string,
): T[] =>
  rules.filter(
    (rule) =>
      rule.effectiveFrom <= day &&
      (rule.effectiveTo === null || day <= rule.effectiveTo),
  );

/**
 * The tax a phone holds to charge with no network: whether the business
 * charges it, how its prices are set, and each category's dated rules,
 * the default category first known by its mark.
 */
export const zPhoneTax = z.object({
  categories: z.array(
    z.object({
      id: zId,
      isDefault: z.boolean(),
      rules: z.array(
        z.object({
          effectiveFrom: z.iso.date(),
          effectiveTo: z.iso.date().nullable(),
          id: zId,
          name: z.string(),
          rateBp: z.number().int(),
        }),
      ),
    }),
  ),
  enabled: z.boolean(),
  inclusive: z.boolean(),
});
export type PhoneTax = z.infer<typeof zPhoneTax>;

export const NO_PHONE_TAX: PhoneTax = {
  categories: [],
  enabled: false,
  inclusive: true,
};

/**
 * The rates a product is charged by on a day: its category's rules in
 * force, or the default category's where it has none or its category is
 * not known. None where the business charges no tax.
 */
export function ratesFor(
  tax: PhoneTax,
  categoryId: null | string,
  day: string,
): TaxRate[] {
  if (!tax.enabled) return [];
  const category =
    tax.categories.find((one) => one.id === categoryId) ??
    tax.categories.find((one) => one.isDefault);
  return rulesOn(category?.rules ?? [], day).map(({ id, name, rateBp }) => ({
    id,
    name,
    rateBp,
  }));
}

export type TaxRuleState = "ENDED" | "IN_FORCE" | "TO_COME";
export const ruleState = (rule: DatedRule, today: string): TaxRuleState =>
  rule.effectiveFrom > today
    ? "TO_COME"
    : rule.effectiveTo !== null && rule.effectiveTo < today
      ? "ENDED"
      : "IN_FORCE";

/** "15%", "2.5%". */
export const rateWord = (rateBp: number): string => `${String(rateBp / 100)}%`;

/**
 * The rules a business starts from when it turns tax on. They are
 * editable defaults with their source, not advice: a business confirms
 * its own rates with its accountant or the Ghana Revenue Authority.
 */
export const DEFAULT_TAX = {
  effectiveFrom: "2026-01-01",
  // As they are listed everywhere: the largest rate first, then by name.
  rules: [
    { name: "VAT", rateBp: 1500 },
    { name: "GETFund Levy", rateBp: 250 },
    { name: "NHIL", rateBp: 250 },
  ],
  source:
    "Value Added Tax Act, 2025 (Act 1151), in force from 1 January 2026, as the Ghana Revenue Authority explains it: VAT at 15%, the National Health Insurance Levy at 2.5% and the GETFund Levy at 2.5%, all charged on the same value, 20% in all.",
} as const;

/** The two categories a business starts with: everything is standard until it says otherwise. */
export const DEFAULT_TAX_CATEGORIES = {
  exempt: "Exempt",
  standard: "Standard",
};

const zName = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(2, "Give it a name").max(max));

/** Turning tax on or off, how prices are set, and the TIN that goes on receipts. */
export const zTaxSettings = z
  .strictObject({
    enabled: z.boolean(),
    /** True when prices already hold the tax; false when it is added on top. */
    inclusive: z.boolean(),
    tin: zTin.nullable(),
  })
  .refine((settings) => !settings.enabled || settings.tin !== null, {
    message: "Enter your TIN to charge tax",
    path: ["tin"],
  });
export type TaxSettingsInput = z.infer<typeof zTaxSettings>;

/** A new rule. It is never edited: to change a rate, end the rule and add another. */
export const zTaxRule = z.strictObject({
  categoryId: zId,
  effectiveFrom: z.iso.date(),
  id: zId,
  name: zName(40),
  rateBp: z.number().int().min(1).max(10_000),
});
export type TaxRuleInput = z.infer<typeof zTaxRule>;

/** The last day a rule is in force; null lets one whose last day has not passed run on. */
export const zTaxRuleEnd = z.strictObject({
  effectiveTo: z.iso.date().nullable(),
});

export const zTaxCategory = z.strictObject({ id: zId, name: zName(60) });
export const zTaxCategoryName = z.strictObject({ name: zName(60) });

/** Which category a product is taxed under; null for the business's default. */
export const zProductTax = z.strictObject({ categoryId: zId.nullable() });

export interface TaxRuleView extends DatedRule {
  state: TaxRuleState;
}

export interface TaxCategoryView {
  id: string;
  /** What a product is taxed under unless it says otherwise. */
  isDefault: boolean;
  name: string;
  /** Products set to this category by name; the default also covers those set to none. */
  products: number;
  /** Newest first. */
  rules: TaxRuleView[];
}

/** A business's tax settings, whole. */
export interface TaxSettingsView {
  categories: TaxCategoryView[];
  /** Where the rules it started from came from. */
  defaultsSource: string;
  enabled: boolean;
  inclusive: boolean;
  tin: null | string;
}

/** Parts as they travel and are kept: amounts as strings of pesewas. */
export const zTaxPartWire = z.strictObject({
  amount: z.string().regex(/^\d{1,15}$/),
  id: zId,
  name: z.string().min(1).max(40),
  rateBp: z.number().int().min(1).max(10_000),
});
export type TaxPartWire = z.infer<typeof zTaxPartWire>;

export const taxPartToWire = (part: TaxPart): TaxPartWire => ({
  amount: part.amount.toString(),
  id: part.id,
  name: part.name,
  rateBp: part.rateBp,
});
export const taxPartFromWire = (part: TaxPartWire): TaxPart => ({
  amount: Money.of(BigInt(part.amount)),
  id: part.id,
  name: part.name,
  rateBp: part.rateBp,
});

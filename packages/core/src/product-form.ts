import { z } from "zod";

import { Money, Quantity } from "./amounts";
import {
  BASE_FACTOR,
  type ProductKind,
  type ProductView,
  zProductInput,
} from "./catalogue";

/** A product as a form sends it: amounts as digits, in pesewas and thousandths. */
export type ProductBody = z.input<typeof zProductInput>;

/** A selling unit as it is typed: every field a string until the form is checked. */
export interface UnitDraft {
  barcode: string;
  /** Base units it holds, as typed: "24", "0.5". */
  holds: string;
  id?: string;
  key: string;
  name: string;
  /** Cedis as typed: "4.50". */
  price: string;
}

export interface VariantDraft {
  baseUnit: string;
  id?: string;
  key: string;
  name: string;
  units: UnitDraft[];
}

export interface ProductDraft {
  categoryId: string;
  kind: ProductKind;
  name: string;
  tracksBatches: boolean;
  variants: VariantDraft[];
}

let made = 0;
/** A key for a row that has no id yet, so React can tell rows apart. */
const key = () => `new-${String(++made)}`;

export const newUnit = (baseUnit = "piece"): UnitDraft => ({
  barcode: "",
  holds: "1",
  key: key(),
  name: baseUnit,
  price: "",
});

export const newVariant = (): VariantDraft => ({
  baseUnit: "piece",
  key: key(),
  name: "",
  units: [newUnit()],
});

export const emptyDraft = (): ProductDraft => ({
  categoryId: "",
  kind: "STOCKED",
  name: "",
  tracksBatches: false,
  variants: [newVariant()],
});

/** Cedis with no currency word, for a field: "4.50". */
const cedis = (wire: string) => Money.format(Money.fromWire(wire)).slice(4);

/** A saved product as its form starts. */
export const draftOf = (product: ProductView): ProductDraft => ({
  categoryId: product.categoryId ?? "",
  kind: product.kind,
  name: product.name,
  tracksBatches: product.tracksBatches,
  variants: product.variants.map((variant) => ({
    baseUnit: variant.baseUnit,
    id: variant.id,
    key: variant.id,
    name: variant.name ?? "",
    units: variant.units.map((unit) => ({
      barcode: unit.barcode ?? "",
      holds: Quantity.format(Quantity.fromWire(unit.factor)),
      id: unit.id,
      key: unit.id,
      name: unit.name,
      price: cedis(unit.price).replaceAll(",", ""),
    })),
  })),
});

/** Where a problem sits: a field of the product, of a variant, or of a unit. */
export type ProductFormProblems = Record<string, string>;

const typed = (read: () => bigint): null | string => {
  try {
    return read().toString();
  } catch {
    return null;
  }
};

/**
 * Checks a draft and turns it into what the API takes. Problems are keyed
 * by where they sit: "name", "v0.name", "v0.u1.price".
 */
export function readDraft(
  draft: ProductDraft,
):
  | { body: ProductBody; ok: true }
  | { ok: false; problems: ProductFormProblems } {
  const problems: ProductFormProblems = {};
  const several = draft.variants.length > 1;
  const variants = draft.variants.map((variant, v) => {
    const at = `v${String(v)}`;
    if (several && !variant.name.trim())
      problems[`${at}.name`] = "Name each variant, such as Small or Red.";
    if (!variant.baseUnit.trim())
      problems[`${at}.baseUnit`] = "Say what it is counted in, such as piece.";
    return {
      baseUnit: variant.baseUnit,
      ...(variant.id ? { id: variant.id } : {}),
      name: several ? variant.name : null,
      units: variant.units.map((unit, u) => {
        const where = `${at}.u${String(u)}`;
        const factor = typed(() => Quantity.parse(unit.holds));
        const price = typed(() => Money.parse(unit.price));
        if (!unit.name.trim())
          problems[`${where}.name`] = "Name the unit, such as piece or carton.";
        if (factor === null || BigInt(factor) <= 0n)
          problems[`${where}.holds`] =
            "Enter how many it holds, such as 1, 24 or 0.5.";
        if (price === null || BigInt(price) < 0n)
          problems[`${where}.price`] = "Enter a price, such as 4.50.";
        if (
          unit.barcode.trim() &&
          !/^[0-9A-Za-z.-]{4,32}$/.test(unit.barcode.trim())
        )
          problems[`${where}.barcode`] =
            "A barcode is 4 to 32 letters and digits, with no spaces.";
        return {
          barcode: unit.barcode.trim() || null,
          factor: factor ?? String(BASE_FACTOR),
          ...(unit.id ? { id: unit.id } : {}),
          name: unit.name,
          price: price ?? "0",
        };
      }),
    };
  });
  if (!draft.name.trim()) problems.name = "Give the product a name.";
  const body: ProductBody = {
    categoryId: draft.categoryId || null,
    kind: draft.kind,
    name: draft.name,
    tracksBatches: draft.kind === "STOCKED" && draft.tracksBatches,
    variants,
  };
  if (Object.keys(problems).length === 0) {
    // The same rules the API applies: two names alike, a barcode used twice.
    const checked = zProductInput.safeParse(body);
    if (!checked.success)
      problems.form = checked.error.issues[0]?.message ?? "Check the form.";
  }
  return Object.keys(problems).length === 0
    ? { body, ok: true }
    : { ok: false, problems };
}

import { z } from "zod";

import { Quantity } from "./amounts";
import { zId, zMoney, zQuantity } from "./schemas";

/**
 * How a product is kept (design 7.4): counted in stock, sold without a
 * count (a service), or made to order from ingredients that are counted
 * (design 7.7): a plate of food that uses up rice and chicken.
 */
export const PRODUCT_KINDS = ["STOCKED", "UNTRACKED", "RECIPE"] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

/** How a product is kept, in a word or two. */
export const PRODUCT_KIND_WORDS: Record<ProductKind, string> = {
  RECIPE: "Made to order",
  STOCKED: "Counted in stock",
  UNTRACKED: "Not counted",
};

/** Nothing in the catalogue is deleted once it may have been sold: it is archived. */
export const CATALOGUE_STATUSES = ["ACTIVE", "ARCHIVED"] as const;
export type CatalogueStatus = (typeof CATALOGUE_STATUSES)[number];

const zName = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1).max(max));

/** What a scanner reads: EAN, UPC or a shop's own code. Kept exactly as scanned. */
export const zBarcode = z
  .string()
  .trim()
  .regex(/^[0-9A-Za-z.-]{4,32}$/, "Not a barcode");

/** One base unit, as a factor. */
export const BASE_FACTOR = Quantity.fromWire("1000");

/**
 * A way a variant is sold: its name, how many base units it holds, its
 * price and, if it has one, its barcode. A carton and a piece of the same
 * thing are two selling units, and both can scan.
 */
export const zSellingUnitInput = z.strictObject({
  barcode: zBarcode.nullable(),
  /** Thousandths of the base unit: "24000" is 24 pieces, "500" is half a kilo. */
  factor: zQuantity.refine(
    (factor) => factor > 0n,
    "Must be more than nothing",
  ),
  /** Absent for a unit being added. */
  id: zId.optional(),
  name: zName(30),
  /** Pesewas. Nothing is sold for less than nothing. */
  price: zMoney.refine((price) => price >= 0n, "Cannot be below zero"),
});

export const zVariantInput = z.strictObject({
  /** What stock is counted in: piece, kg, litre, yard. */
  baseUnit: zName(20),
  id: zId.optional(),
  /** "Large", "Red, 2 yards". Null for a product with one variant. */
  name: zName(80).nullable(),
  units: z.array(zSellingUnitInput).min(1).max(10),
});

const lower = (text: string) => text.toLowerCase();
const repeats = (values: readonly string[]) =>
  new Set(values).size !== values.length;

/** A product as its form sends it: everything it is, in one piece. */
export const zProductInput = z
  .strictObject({
    categoryId: zId.nullable(),
    kind: z.enum(PRODUCT_KINDS),
    name: zName(120),
    /** Opt-in per product, so a shop that needs no expiry dates never sees them. */
    tracksBatches: z.boolean(),
    variants: z.array(zVariantInput).min(1).max(50),
  })
  .superRefine((product, ctx) => {
    const issue = (path: (number | string)[], message: string) => {
      ctx.addIssue({ code: "custom", message, path });
    };
    if (product.kind !== "STOCKED" && product.tracksBatches)
      issue(["tracksBatches"], "Only counted stock has batches");
    const names = product.variants.map((variant) => variant.name);
    if (product.variants.length > 1) {
      if (names.includes(null))
        issue(["variants"], "Name each variant when there is more than one");
      else if (repeats((names as string[]).map(lower)))
        issue(["variants"], "Two variants have the same name");
    }
    product.variants.forEach((variant, at) => {
      if (repeats(variant.units.map((unit) => lower(unit.name))))
        issue(["variants", at, "units"], "Two units have the same name");
    });
    const barcodes = product.variants.flatMap((variant) =>
      variant.units.flatMap((unit) => unit.barcode ?? []),
    );
    if (repeats(barcodes)) issue(["variants"], "A barcode is used twice");
  });
export type ProductInput = z.infer<typeof zProductInput>;

/** A change names the version it was made from, so two editors cannot overwrite each other. */
export const zProductChange = z.strictObject({
  product: zProductInput,
  version: z.number().int().min(1),
});

export const zCategoryInput = z.strictObject({ name: zName(60) });
/** The categories in their new order: every id, once. */
export const zCategoryOrder = z.strictObject({
  ids: z.array(zId).min(1).max(200),
});

/** A branch's own price for a selling unit; null goes back to the business's price. */
export const zBranchPrice = z.strictObject({
  price: zMoney
    .refine((price) => price >= 0n, "Cannot be below zero")
    .nullable(),
});

export const zProductFilter = z.strictObject({
  after: zId.optional(),
  /** "none" lists the products with no category. */
  categoryId: z.union([zId, z.literal("none")]).optional(),
  /** Part of a name, or a whole barcode. */
  search: z.string().trim().min(1).max(120).optional(),
  status: z.enum(CATALOGUE_STATUSES).optional(),
});

export interface SellingUnitView {
  barcode: null | string;
  /** Prices that differ at a branch. */
  branchPrices: { branchId: string; price: string }[];
  factor: string;
  id: string;
  name: string;
  price: string;
  status: CatalogueStatus;
}

export interface VariantView {
  baseUnit: string;
  id: string;
  name: null | string;
  status: CatalogueStatus;
  units: SellingUnitView[];
}

export interface ProductView {
  categoryId: null | string;
  id: string;
  /** Where its picture is served from, when it has one. */
  imageUrl: null | string;
  kind: ProductKind;
  name: string;
  status: CatalogueStatus;
  tracksBatches: boolean;
  updatedAt: string;
  variants: VariantView[];
  version: number;
}

/** A product in a list: enough to find it and see what it sells for. */
export interface ProductRow {
  categoryId: null | string;
  id: string;
  imageUrl: null | string;
  kind: ProductKind;
  name: string;
  /** The lowest and highest price among its active selling units. */
  priceFrom: null | string;
  priceTo: null | string;
  status: CatalogueStatus;
  variants: number;
}

export interface CategoryView {
  id: string;
  name: string;
  /** Active products in it. */
  products: number;
}

export interface PriceChangeView {
  at: string;
  /** The branch whose own price changed; null for the business's price. */
  branchId: null | string;
  /** Who changed it, as the business knows them. */
  by: null | string;
  id: string;
  /** Null when a branch's own price was removed. */
  price: null | string;
  unit: string;
  variant: null | string;
}

const digits = (factor: Quantity) => Quantity.format(factor);

/**
 * A selling unit in plain words beside its base unit: "1 carton = 24
 * piece", "1 half bag = 0.5 bag". Null when the unit is the base unit
 * itself, which needs no explaining.
 */
export function unitExample(
  unit: { factor: string; name: string },
  baseUnit: string,
): null | string {
  const factor = Quantity.fromWire(unit.factor);
  if (factor === BASE_FACTOR && lower(unit.name) === lower(baseUnit))
    return null;
  return `1 ${unit.name} = ${digits(factor)} ${baseUnit}`;
}

/** What is wrong with one row of an imported sheet. */
export interface ImportProblem {
  /** The column at fault, when one is. */
  column: null | string;
  /** The line in the sheet, counting the header as 1. 0 is the file itself. */
  line: number;
  message: string;
}

/** What importing a products sheet will do, or did (design 12). */
export interface ImportPlan {
  /** Categories the sheet names that the business does not have yet. */
  newCategories: string[];
  /** How many problems there are in all; `problems` holds the first 500. */
  problemCount: number;
  problems: ImportProblem[];
  /** Products the import will create, or did. */
  products: number;
  /** Rows of the sheet that hold something. */
  rows: number;
  /** Products left alone because the business already has one of that name. */
  skipped: { line: number; name: string }[];
  units: number;
  variants: number;
  /** Variants that open with stock. */
  withStock: number;
}

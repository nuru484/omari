import { z } from "zod";

import { Cost, Quantity } from "./amounts";
import { zId, zQuantity } from "./schemas";

/*
 * Recipes (design 7.7): what a made-to-order product uses up when it is
 * sold. A recipe belongs to one variant of a RECIPE product, the small
 * plate and the large one each having their own, and says how much of each
 * ingredient one of it takes. Changing a recipe makes a new version; a
 * sale keeps the version it was sold under.
 */

/** A recipe as its form sends it: every ingredient, in one piece. */
export const zRecipeInput = z
  .strictObject({
    components: z
      .array(
        z.strictObject({
          /** Thousandths of the ingredient's base unit one of the product takes: 250 g of rice is "250000" where rice is counted in grams, "250" in kilograms. */
          quantity: zQuantity.refine(
            (n) => n > 0n,
            "Must be more than nothing",
          ),
          /** The ingredient: a variant of a product counted in stock. */
          variantId: zId,
        }),
      )
      .max(50),
  })
  .superRefine((recipe, ctx) => {
    const ids = recipe.components.map((one) => one.variantId);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({
        code: "custom",
        message: "An ingredient is there twice",
        path: ["components"],
      });
  });
export type RecipeInput = z.infer<typeof zRecipeInput>;

export const zRecipeFilter = z.strictObject({ after: zId.optional() });

/** One ingredient of a recipe. */
export interface RecipeComponentView {
  baseUnit: string;
  /**
   * What this much of it costs now, in thousandths of a pesewa: for who
   * may see cost, and null where no cost is on record.
   */
  cost?: null | string;
  product: string;
  /** Thousandths of the ingredient's base unit. */
  quantity: string;
  variant: null | string;
  variantId: string;
}

/** A made-to-order item in the list of recipes. */
export interface RecipeRow {
  baseUnit: string;
  /** How many ingredients the recipe in force has. */
  components: number;
  product: string;
  productId: string;
  variant: null | string;
  /** The item sold: a recipe is one variant's. */
  variantId: string;
  /** The version in force; null while it has no recipe yet. */
  version: null | number;
}

/** One version of a recipe, as it was written. */
export interface RecipeVersionView {
  components: RecipeComponentView[];
  createdAt: string;
  createdBy: null | string;
  number: number;
}

/** A recipe, whole: the version in force first, then the ones before it. */
export interface RecipeView extends Omit<RecipeRow, "components"> {
  /**
   * What one of it costs to make now, the sum of its ingredients, in
   * thousandths of a pesewa: for who may see cost.
   */
  cost?: null | string;
  /** Newest first; the first is the one in force. The latest 20. */
  versions: RecipeVersionView[];
}

/**
 * What a recipe costs to make, from each ingredient's quantity and what
 * one base unit of it costs: null when no ingredient has a cost on record.
 * An ingredient with no cost adds nothing.
 */
export function recipeCost(
  components: readonly { quantity: bigint; unitCost: bigint | null }[],
): Cost | null {
  let known = false;
  let total = 0n;
  for (const one of components) {
    if (one.unitCost === null) continue;
    known = true;
    // Thousandths of a pesewa a unit, times thousandths of a unit.
    total += one.unitCost * one.quantity;
  }
  return known ? Cost.of((total + 500n) / 1000n) : null;
}

/** "250 g rice": an ingredient and how much of it, in a line. */
export const componentLine = (
  component: Pick<
    RecipeComponentView,
    "baseUnit" | "product" | "quantity" | "variant"
  >,
): string =>
  `${Quantity.format(Quantity.fromWire(component.quantity))} ${component.baseUnit} ${
    component.variant
      ? `${component.product}, ${component.variant}`
      : component.product
  }`;

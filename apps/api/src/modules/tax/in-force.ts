import type { TaxRate } from "@omari/core";

import type { Tx } from "../../platform/db";

/** The tax a business charges on a day: whether it does, how, and by which rules. */
export interface TaxInForce {
  enabled: boolean;
  /** True when prices hold the tax; false when it is added on top. */
  inclusive: boolean;
  /** The rules a variant's product is charged by. */
  ratesOf: (variantId: string) => TaxRate[];
  /** The default category's rules: what a sale with no products is charged by. */
  standard: TaxRate[];
}

const OFF = (inclusive: boolean): TaxInForce => ({
  enabled: false,
  inclusive,
  ratesOf: () => [],
  standard: [],
});

/**
 * The tax in force for a business on the day of `at`, in Ghana, for these
 * variants (design 7.23). Rules come in the order they are always listed:
 * the largest rate first, then by name. A product is under its own
 * category, or the business's default when it has none.
 */
export async function taxInForce(
  tx: Tx,
  businessId: string,
  at: Date,
  variantIds: readonly string[] = [],
): Promise<TaxInForce> {
  const settings = await tx.businessSettings.findUnique({
    select: { taxEnabled: true, taxInclusive: true },
    where: { businessId },
  });
  const inclusive = settings?.taxInclusive ?? true;
  if (!settings?.taxEnabled) return OFF(inclusive);
  const day = new Date(at.toISOString().slice(0, 10));
  const categories = await tx.taxCategory.findMany({
    select: {
      id: true,
      isDefault: true,
      rules: {
        orderBy: [{ rateBp: "desc" }, { name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, rateBp: true },
        where: {
          effectiveFrom: { lte: day },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: day } }],
        },
      },
    },
    where: { businessId },
  });
  const rules = new Map(categories.map((one) => [one.id, one.rules]));
  const standard = categories.find((one) => one.isDefault)?.rules ?? [];
  const variants =
    variantIds.length === 0
      ? []
      : await tx.variant.findMany({
          select: { id: true, product: { select: { taxCategoryId: true } } },
          where: { businessId, id: { in: [...new Set(variantIds)] } },
        });
  const categoryOf = new Map(
    variants.map((variant) => [variant.id, variant.product.taxCategoryId]),
  );
  return {
    enabled: true,
    inclusive,
    ratesOf: (variantId) => {
      const categoryId = categoryOf.get(variantId);
      return categoryId ? (rules.get(categoryId) ?? []) : standard;
    },
    standard,
  };
}

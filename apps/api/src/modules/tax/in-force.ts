import { NO_PHONE_TAX, type PhoneTax, type TaxRate } from "@omari/core";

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

/** How long after a rule ends a phone still holds it: a sale made offline may be dated back that far. */
const HELD_DAYS = 30;

/**
 * The tax a phone holds to charge with no network (design 7.23): every
 * category with the rules that are in force, still to come, or ended not
 * long ago, in the order they are always listed.
 */
export async function phoneTax(tx: Tx, businessId: string): Promise<PhoneTax> {
  const settings = await tx.businessSettings.findUnique({
    select: { taxEnabled: true, taxInclusive: true },
    where: { businessId },
  });
  if (!settings?.taxEnabled)
    return { ...NO_PHONE_TAX, inclusive: settings?.taxInclusive ?? true };
  const since = new Date(Date.now() - HELD_DAYS * 86_400_000);
  const categories = await tx.taxCategory.findMany({
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      isDefault: true,
      rules: {
        orderBy: [{ rateBp: "desc" }, { name: "asc" }, { id: "asc" }],
        select: {
          effectiveFrom: true,
          effectiveTo: true,
          id: true,
          name: true,
          rateBp: true,
        },
        where: { OR: [{ effectiveTo: null }, { effectiveTo: { gte: since } }] },
      },
    },
    where: { businessId },
  });
  const day = (date: Date) => date.toISOString().slice(0, 10);
  return {
    categories: categories.map((category) => ({
      id: category.id,
      isDefault: category.isDefault,
      rules: category.rules.map((rule) => ({
        effectiveFrom: day(rule.effectiveFrom),
        effectiveTo: rule.effectiveTo ? day(rule.effectiveTo) : null,
        id: rule.id,
        name: rule.name,
        rateBp: rule.rateBp,
      })),
    })),
    enabled: true,
    inclusive: settings.taxInclusive,
  };
}

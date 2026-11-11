import {
  AppError,
  DEFAULT_TAX,
  DEFAULT_TAX_CATEGORIES,
  newId,
  ruleState,
  type TaxRuleInput,
  type TaxSettingsInput,
  type TaxSettingsView,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { type Actor, requireApproved, withActor } from "../../platform/authz";
import { isUniqueViolation, type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";

/*
 * Tax settings (design 7.23, D14). Off until the owner of a business
 * registered for VAT gives its TIN and turns it on. Rules are data: a
 * name, a rate and the days they are in force. A rule is never edited,
 * so what a sale was charged can always be explained; a rate changes by
 * ending one rule and adding another.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const PERMISSION = "settings.business";
const today = (): string => new Date().toISOString().slice(0, 10);
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** The settings as they stand; a business with no settings row has tax off. */
async function read(tx: Tx, businessId: string): Promise<TaxSettingsView> {
  const settings = await tx.businessSettings.findUnique({
    select: { taxEnabled: true, taxInclusive: true },
    where: { businessId },
  });
  const business = await tx.business.findFirstOrThrow({
    select: { tin: true },
    where: { id: businessId },
  });
  const categories = await tx.taxCategory.findMany({
    include: {
      _count: { select: { products: true } },
      rules: {
        // Newest first; among those of a day the largest rate first, so the
        // order is the same every time it is read.
        orderBy: [
          { effectiveFrom: "desc" },
          { rateBp: "desc" },
          { name: "asc" },
          { id: "asc" },
        ],
      },
    },
    // The default first, then as they were made.
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    where: { businessId },
  });
  const now = today();
  return {
    categories: categories.map((category) => ({
      id: category.id,
      isDefault: category.isDefault,
      name: category.name,
      products: category._count.products,
      rules: category.rules.map((rule) => {
        const dated = {
          effectiveFrom: dayOf(rule.effectiveFrom),
          effectiveTo: rule.effectiveTo ? dayOf(rule.effectiveTo) : null,
          id: rule.id,
          name: rule.name,
          rateBp: rule.rateBp,
        };
        return { ...dated, state: ruleState(dated, now) };
      }),
    })),
    defaultsSource: DEFAULT_TAX.source,
    enabled: settings?.taxEnabled ?? false,
    inclusive: settings?.taxInclusive ?? true,
    tin: business.tin,
  };
}

export const taxSettings = (
  session: Session,
  businessId: string,
): Promise<TaxSettingsView> =>
  withActor(session, businessId, PERMISSION, (tx) => read(tx, businessId));

/** The categories and rules a business starts from, made the first time it turns tax on. */
async function withDefaults(tx: Tx, actor: Actor): Promise<void> {
  const { businessId } = actor;
  if ((await tx.taxCategory.count({ where: { businessId } })) > 0) return;
  const standard = newId();
  await tx.taxCategory.createMany({
    data: [
      {
        businessId,
        id: standard,
        isDefault: true,
        name: DEFAULT_TAX_CATEGORIES.standard,
      },
      { businessId, id: newId(), name: DEFAULT_TAX_CATEGORIES.exempt },
    ],
  });
  await tx.taxRule.createMany({
    data: DEFAULT_TAX.rules.map((rule) => ({
      businessId,
      categoryId: standard,
      createdBy: actor.membershipId,
      effectiveFrom: new Date(DEFAULT_TAX.effectiveFrom),
      id: newId(),
      name: rule.name,
      rateBp: rule.rateBp,
    })),
  });
}

/** Phones hold the rules to charge with no network: tell them something changed. */
const announce = (tx: Tx, businessId: string) =>
  appendEvent(tx, {
    aggregateId: businessId,
    aggregateType: "business",
    payload: { businessId },
    type: "tax.changed",
  });

/** Turns tax on or off, says how prices are set, and keeps the TIN. */
export const saveTaxSettings = (
  session: Session,
  businessId: string,
  input: TaxSettingsInput,
): Promise<TaxSettingsView> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireApproved(actor);
    const before = await read(tx, businessId);
    if (input.enabled) await withDefaults(tx, actor);
    const data = {
      taxEnabled: input.enabled,
      taxInclusive: input.inclusive,
      updatedAt: new Date(),
    };
    await tx.businessSettings.upsert({
      create: { ...data, businessId },
      update: data,
      where: { businessId },
    });
    if (input.tin !== before.tin)
      await tx.business.update({
        data: { tin: input.tin, version: { increment: 1 } },
        where: { id: businessId },
      });
    await writeAudit(tx, {
      action: "tax.settings_changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: input,
      before: {
        enabled: before.enabled,
        inclusive: before.inclusive,
        tin: before.tin,
      },
      realm: actor.via,
      resource: { id: businessId, type: "business" },
    });
    await announce(tx, businessId);
    return read(tx, businessId);
  });

/** Adds a rule to a category. The same id again is the same rule. */
export const addTaxRule = (
  session: Session,
  businessId: string,
  input: TaxRuleInput,
): Promise<void> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireApproved(actor);
    if ((await tx.taxRule.count({ where: { businessId, id: input.id } })) > 0)
      return;
    const category = await tx.taxCategory.count({
      where: { businessId, id: input.categoryId },
    });
    if (category === 0) throw new AppError("NOT_FOUND", "no such tax category");
    await tx.taxRule.create({
      data: {
        businessId,
        categoryId: input.categoryId,
        createdBy: actor.membershipId,
        effectiveFrom: new Date(input.effectiveFrom),
        id: input.id,
        name: input.name,
        rateBp: input.rateBp,
      },
    });
    await writeAudit(tx, {
      action: "tax.rule_added",
      actor: { id: actor.personId, type: "PERSON" },
      after: {
        categoryId: input.categoryId,
        effectiveFrom: input.effectiveFrom,
        name: input.name,
        rateBp: input.rateBp,
      },
      realm: actor.via,
      resource: { id: input.id, type: "tax_rule" },
    });
    await announce(tx, businessId);
  });

/**
 * Sets the last day a rule is in force: on or after its first. Null takes
 * the last day away again, while that day has not passed: a rule that has
 * ended stays ended.
 */
export const endTaxRule = (
  session: Session,
  businessId: string,
  id: string,
  effectiveTo: null | string,
): Promise<void> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireApproved(actor);
    const where = { businessId_id: { businessId, id } };
    const rule = await tx.taxRule.findUnique({ where });
    if (!rule) throw new AppError("NOT_FOUND", "no such tax rule");
    if (effectiveTo !== null && effectiveTo < dayOf(rule.effectiveFrom))
      throw new AppError(
        "VALIDATION_FAILED",
        "a rule ends on or after the day it starts",
      );
    if (
      effectiveTo === null &&
      rule.effectiveTo !== null &&
      dayOf(rule.effectiveTo) < today()
    )
      throw new AppError("CONFLICT", "a rule that has ended stays ended");
    await tx.taxRule.update({
      data: {
        effectiveTo: effectiveTo === null ? null : new Date(effectiveTo),
      },
      where,
    });
    await writeAudit(tx, {
      action: "tax.rule_ended",
      actor: { id: actor.personId, type: "PERSON" },
      after: { effectiveTo },
      before: {
        effectiveTo: rule.effectiveTo ? dayOf(rule.effectiveTo) : null,
      },
      realm: actor.via,
      resource: { id, type: "tax_rule" },
    });
    await announce(tx, businessId);
  });

/** Takes away a rule whose first day is still to come. One that has been in force stays. */
export const removeTaxRule = (
  session: Session,
  businessId: string,
  id: string,
): Promise<void> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireApproved(actor);
    const where = { businessId_id: { businessId, id } };
    const rule = await tx.taxRule.findUnique({ where });
    if (!rule) throw new AppError("NOT_FOUND", "no such tax rule");
    if (dayOf(rule.effectiveFrom) <= today())
      throw new AppError("CONFLICT", "a rule that has been in force stays");
    await tx.taxRule.delete({ where });
    await writeAudit(tx, {
      action: "tax.rule_removed",
      actor: { id: actor.personId, type: "PERSON" },
      before: {
        effectiveFrom: dayOf(rule.effectiveFrom),
        name: rule.name,
        rateBp: rule.rateBp,
      },
      realm: actor.via,
      resource: { id, type: "tax_rule" },
    });
    await announce(tx, businessId);
  });

/** Adds a category, or renames one. A name in use, in any capitals, is taken. */
export async function saveTaxCategory(
  session: Session,
  businessId: string,
  input: { id: string; name: string },
  adding: boolean,
): Promise<void> {
  try {
    await withActor(session, businessId, PERMISSION, async (tx, actor) => {
      requireApproved(actor);
      const where = { businessId_id: { businessId, id: input.id } };
      const before = await tx.taxCategory.findUnique({ where });
      if (!before && !adding)
        throw new AppError("NOT_FOUND", "no such tax category");
      if (before?.name === input.name) return;
      if (before)
        await tx.taxCategory.update({ data: { name: input.name }, where });
      else
        await tx.taxCategory.create({
          data: { businessId, id: input.id, name: input.name },
        });
      await writeAudit(tx, {
        action: before ? "tax.category_renamed" : "tax.category_added",
        actor: { id: actor.personId, type: "PERSON" },
        after: { name: input.name },
        ...(before ? { before: { name: before.name } } : {}),
        realm: actor.via,
        resource: { id: input.id, type: "tax_category" },
      });
      await announce(tx, businessId);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("NAME_TAKEN");
    throw error;
  }
}

/** The category a product is taxed under; null for the business's default. */
export const productTax = (
  session: Session,
  businessId: string,
  productId: string,
): Promise<{ categoryId: null | string }> =>
  withActor(session, businessId, PERMISSION, async (tx) => {
    const product = await tx.product.findUnique({
      select: { taxCategoryId: true },
      where: { businessId_id: { businessId, id: productId } },
    });
    if (!product) throw new AppError("NOT_FOUND", "no such product");
    return { categoryId: product.taxCategoryId };
  });

/** Puts a product under a tax category, or back under the default. */
export const setProductTax = (
  session: Session,
  businessId: string,
  productId: string,
  categoryId: null | string,
): Promise<void> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireApproved(actor);
    const where = { businessId_id: { businessId, id: productId } };
    const product = await tx.product.findUnique({
      select: { taxCategoryId: true },
      where,
    });
    if (!product) throw new AppError("NOT_FOUND", "no such product");
    if (
      categoryId &&
      (await tx.taxCategory.count({
        where: { businessId, id: categoryId },
      })) === 0
    )
      throw new AppError("NOT_FOUND", "no such tax category");
    if (product.taxCategoryId === categoryId) return;
    // The product's row moves, so phones pull it again with its category.
    await tx.product.update({
      data: { taxCategoryId: categoryId, updatedAt: new Date() },
      where,
    });
    await writeAudit(tx, {
      action: "tax.product_category_set",
      actor: { id: actor.personId, type: "PERSON" },
      after: { taxCategoryId: categoryId },
      before: { taxCategoryId: product.taxCategoryId },
      realm: actor.via,
      resource: { id: productId, type: "product" },
    });
  });

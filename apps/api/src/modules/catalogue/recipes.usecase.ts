import {
  AppError,
  can,
  localPhone,
  newId,
  type RecipeComponentView,
  recipeCost,
  type RecipeInput,
  type RecipeRow,
  type RecipeView,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { pageSize } from "../../platform/page-size";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import { type Tx } from "../../platform/db";

/*
 * Recipes (design 7.7): what a made-to-order item uses up when it is sold.
 * A recipe is one variant's, of a product kept as RECIPE. Changing it
 * writes a new version and never touches an old one, so a sale keeps the
 * recipe it was sold under. Using the ingredients up is the stock
 * ledger's, at the moment a sale completes.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const MADE = {
  product: { kind: "RECIPE", status: "ACTIVE" },
  status: "ACTIVE",
} as const satisfies Prisma.VariantWhereInput;

const COMPONENTS = {
  orderBy: { id: "asc" },
  select: {
    quantity: true,
    variant: {
      select: {
        baseUnit: true,
        name: true,
        product: { select: { name: true } },
      },
    },
    variantId: true,
  },
} as const satisfies Prisma.RecipeVersion$componentsArgs;

/**
 * What one base unit of each ingredient costs, for costing a recipe: the
 * average at the branch that holds the most of it.
 * ponytail: a recipe is the business's while cost is a branch's; a
 * business whose branches buy at different prices sees the main holder's.
 */
async function costsOf(
  tx: Tx,
  businessId: string,
  variantIds: string[],
): Promise<Map<string, bigint>> {
  const positions = await tx.stockPosition.findMany({
    orderBy: { onHand: "asc" },
    select: { averageCost: true, variantId: true },
    where: {
      averageCost: { not: null },
      businessId,
      variantId: { in: variantIds },
    },
  });
  // Ascending by what is held, so the largest holder is the one kept.
  return new Map(
    positions.flatMap((one) =>
      one.averageCost === null ? [] : [[one.variantId, one.averageCost]],
    ),
  );
}

async function readRecipe(
  tx: Tx,
  actor: Actor,
  variantId: string,
): Promise<RecipeView> {
  const { businessId } = actor;
  const variant = await tx.variant.findFirst({
    select: {
      baseUnit: true,
      id: true,
      name: true,
      product: { select: { id: true, name: true } },
      recipeVersions: {
        orderBy: { number: "desc" },
        select: {
          components: COMPONENTS,
          createdAt: true,
          createdBy: true,
          number: true,
        },
        take: 20,
      },
    },
    where: { businessId, id: variantId, product: { kind: "RECIPE" } },
  });
  if (!variant) throw new AppError("NOT_FOUND", "no such made-to-order item");

  const costs = can(actor.role, "cost.view")
    ? await costsOf(tx, businessId, [
        ...new Set(
          variant.recipeVersions.flatMap((version) =>
            version.components.map((one) => one.variantId),
          ),
        ),
      ])
    : null;
  const members = await tx.membership.findMany({
    select: { id: true, name: true, person: { select: { phone: true } } },
    where: {
      businessId,
      id: { in: variant.recipeVersions.map((version) => version.createdBy) },
    },
  });
  const nameOf = (id: string) => {
    const member = members.find((one) => one.id === id);
    return member ? (member.name ?? localPhone(member.person.phone)) : null;
  };
  const [current] = variant.recipeVersions;
  return {
    baseUnit: variant.baseUnit,
    ...(costs
      ? {
          cost:
            recipeCost(
              (current?.components ?? []).map((one) => ({
                quantity: one.quantity,
                unitCost: costs.get(one.variantId) ?? null,
              })),
            )?.toString() ?? null,
        }
      : {}),
    product: variant.product.name,
    productId: variant.product.id,
    variant: variant.name,
    variantId: variant.id,
    version: current?.number ?? null,
    versions: variant.recipeVersions.map((version) => ({
      components: version.components.map((one): RecipeComponentView => {
        const unitCost = costs?.get(one.variantId) ?? null;
        return {
          baseUnit: one.variant.baseUnit,
          ...(costs
            ? {
                cost:
                  recipeCost([
                    { quantity: one.quantity, unitCost },
                  ])?.toString() ?? null,
              }
            : {}),
          product: one.variant.product.name,
          quantity: one.quantity.toString(),
          variant: one.variant.name,
          variantId: one.variantId,
        };
      }),
      createdAt: version.createdAt.toISOString(),
      createdBy: nameOf(version.createdBy),
      number: version.number,
    })),
  };
}

/** The business's made-to-order items, each with the recipe in force, 50 at a time. */
export const listRecipes = (
  session: Session,
  businessId: string,
  after?: string,
): Promise<{ next: null | string; recipes: RecipeRow[] }> =>
  withActor(session, businessId, "business.view", async (tx) => {
    const rows = await tx.variant.findMany({
      orderBy: { id: "asc" },
      select: {
        baseUnit: true,
        id: true,
        name: true,
        product: { select: { id: true, name: true } },
        recipeVersions: {
          orderBy: { number: "desc" },
          select: { _count: { select: { components: true } }, number: true },
          take: 1,
        },
      },
      take: pageSize() + 1,
      where: { ...MADE, businessId, ...(after ? { id: { gt: after } } : {}) },
    });
    const page = rows.slice(0, pageSize());
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      recipes: page.map((row) => ({
        baseUnit: row.baseUnit,
        components: row.recipeVersions[0]?._count.components ?? 0,
        product: row.product.name,
        productId: row.product.id,
        variant: row.name,
        variantId: row.id,
        version: row.recipeVersions[0]?.number ?? null,
      })),
    };
  });

export const getRecipe = (
  session: Session,
  businessId: string,
  variantId: string,
): Promise<RecipeView> =>
  withActor(session, businessId, "business.view", (tx, actor) =>
    readRecipe(tx, actor, variantId),
  );

/**
 * Writes a recipe as a new version. Every ingredient is a variant counted
 * in stock; a made-to-order item is not an ingredient of another yet. The
 * same recipe sent again writes nothing, so saving twice is one version.
 */
export const saveRecipe = (
  session: Session,
  businessId: string,
  variantId: string,
  input: RecipeInput,
): Promise<RecipeView> =>
  withActor(session, businessId, "recipe.manage", async (tx, actor) => {
    requireTrading(actor);
    // One change of a recipe at a time: versions are numbered in order.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${variantId}, 0))`;
    const made = await tx.variant.findFirst({
      select: {
        id: true,
        recipeVersions: {
          orderBy: { number: "desc" },
          select: {
            components: { select: { quantity: true, variantId: true } },
            number: true,
          },
          take: 1,
        },
      },
      where: { ...MADE, businessId, id: variantId },
    });
    if (!made) throw new AppError("NOT_FOUND", "no such made-to-order item");
    const counted = await tx.variant.count({
      where: {
        businessId,
        id: { in: input.components.map((one) => one.variantId) },
        product: { kind: "STOCKED", status: "ACTIVE" },
        status: "ACTIVE",
      },
    });
    if (counted !== input.components.length)
      throw new AppError(
        "VALIDATION_FAILED",
        "an ingredient is not counted stock in use",
      );

    const [current] = made.recipeVersions;
    const written = (
      list: readonly { quantity: bigint; variantId: string }[],
    ) =>
      list
        .map((one) => `${one.variantId}:${String(one.quantity)}`)
        .sort()
        .join();
    if (current && written(current.components) === written(input.components))
      return readRecipe(tx, actor, variantId);

    const number = (current?.number ?? 0) + 1;
    const id = newId();
    await tx.recipeVersion.create({
      data: {
        businessId,
        createdBy: actor.membershipId,
        id,
        number,
        variantId,
      },
    });
    if (input.components.length > 0)
      await tx.recipeComponent.createMany({
        data: input.components.map((one) => ({
          businessId,
          id: newId(),
          quantity: one.quantity,
          recipeVersionId: id,
          variantId: one.variantId,
        })),
      });
    await writeAudit(tx, {
      action: "recipe.changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: { ingredients: input.components.length, version: number },
      ...(current
        ? {
            before: {
              ingredients: current.components.length,
              version: current.number,
            },
          }
        : {}),
      realm: actor.via,
      resource: { id: variantId, type: "variant" },
    });
    return readRecipe(tx, actor, variantId);
  });

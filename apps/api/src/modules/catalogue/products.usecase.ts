import {
  AppError,
  type CatalogueStatus,
  Money,
  newId,
  type ProductInput,
  type ProductRow,
  type ProductView,
  Quantity,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { pageSize } from "../../platform/page-size";
import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../platform/authz";
import { isUniqueViolation, type Tx } from "../../platform/db";
import { appendEvent } from "../../platform/outbox";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const ACTIVE = { status: "ACTIVE" } as const;

const PRODUCT = {
  categoryId: true,
  id: true,
  imageKey: true,
  kind: true,
  name: true,
  status: true,
  tracksBatches: true,
  updatedAt: true,
  variants: {
    orderBy: { id: "asc" },
    select: {
      baseUnit: true,
      id: true,
      name: true,
      status: true,
      units: {
        orderBy: [{ factor: "asc" }, { id: "asc" }],
        select: {
          barcode: true,
          branchPrices: {
            orderBy: { branchId: "asc" },
            select: { branchId: true, price: true },
          },
          factor: true,
          id: true,
          name: true,
          price: true,
          status: true,
        },
        where: ACTIVE,
      },
    },
    where: ACTIVE,
  },
  version: true,
} satisfies Prisma.ProductSelect;

/** Where a product's picture is served from, relative to the API. */
export const imageUrlOf = (imageKey: null | string): null | string =>
  imageKey ? `/images/${imageKey}` : null;

/** A product as the business sees it: what is in use, nothing archived inside it. */
export async function readProduct(
  tx: Tx,
  businessId: string,
  productId: string,
): Promise<ProductView> {
  const row = await tx.product.findUnique({
    select: PRODUCT,
    where: { businessId_id: { businessId, id: productId } },
  });
  if (!row) throw new AppError("NOT_FOUND", "no such product");
  return {
    categoryId: row.categoryId,
    id: row.id,
    imageUrl: imageUrlOf(row.imageKey),
    kind: row.kind,
    name: row.name,
    status: row.status,
    tracksBatches: row.tracksBatches,
    updatedAt: row.updatedAt.toISOString(),
    variants: row.variants.map((variant) => ({
      baseUnit: variant.baseUnit,
      id: variant.id,
      name: variant.name,
      status: variant.status,
      units: variant.units.map((unit) => ({
        barcode: unit.barcode,
        branchPrices: unit.branchPrices.map((own) => ({
          branchId: own.branchId,
          price: Money.toWire(Money.of(own.price)),
        })),
        factor: Quantity.toWire(Quantity.of(unit.factor)),
        id: unit.id,
        name: unit.name,
        price: Money.toWire(Money.of(unit.price)),
        status: unit.status,
      })),
    })),
    version: row.version,
  };
}

export const getProduct = (
  session: Session,
  businessId: string,
  productId: string,
): Promise<ProductView> =>
  withActor(session, businessId, "business.view", (tx) =>
    readProduct(tx, businessId, productId),
  );

/**
 * The products of a business by name, 50 at a time (UI-SPEC 4.2 items 63,
 * 77): by status, by category, and by part of a name or a whole barcode.
 * `after` is the last id of the page before.
 */
export const listProducts = (
  session: Session,
  businessId: string,
  filter: {
    after?: string;
    categoryId?: string;
    search?: string;
    status?: CatalogueStatus;
  },
): Promise<{ next: null | string; products: ProductRow[] }> =>
  withActor(session, businessId, "business.view", async (tx) => {
    const { after, categoryId, search } = filter;
    const rows = await tx.product.findMany({
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: {
        categoryId: true,
        id: true,
        imageKey: true,
        kind: true,
        name: true,
        status: true,
        variants: {
          select: { units: { select: { price: true }, where: ACTIVE } },
          where: ACTIVE,
        },
      },
      take: pageSize() + 1,
      where: {
        businessId,
        status: filter.status ?? "ACTIVE",
        ...(categoryId
          ? { categoryId: categoryId === "none" ? null : categoryId }
          : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                {
                  variants: {
                    some: { units: { some: { ...ACTIVE, barcode: search } } },
                  },
                },
              ],
            }
          : {}),
      },
      ...(after
        ? { cursor: { businessId_id: { businessId, id: after } }, skip: 1 }
        : {}),
    });
    const page = rows.slice(0, pageSize());
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      products: page.map((row) => {
        const prices = row.variants
          .flatMap((variant) => variant.units.map((unit) => unit.price))
          .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        const wire = (price: bigint | undefined) =>
          price === undefined ? null : Money.toWire(Money.of(price));
        return {
          categoryId: row.categoryId,
          id: row.id,
          imageUrl: imageUrlOf(row.imageKey),
          kind: row.kind,
          name: row.name,
          priceFrom: wire(prices[0]),
          priceTo: wire(prices.at(-1)),
          status: row.status,
          variants: row.variants.length,
        };
      }),
    };
  });

/** What a product holds, for the audit trail: amounts as the digits they are. */
const snapshot = (product: ProductInput) => ({
  categoryId: product.categoryId,
  kind: product.kind,
  name: product.name,
  tracksBatches: product.tracksBatches,
  variants: product.variants.map((variant) => ({
    baseUnit: variant.baseUnit,
    name: variant.name,
    units: variant.units.map((unit) => ({
      barcode: unit.barcode,
      factor: Quantity.toWire(unit.factor),
      name: unit.name,
      price: Money.toWire(unit.price),
    })),
  })),
});

async function requireCategory(
  tx: Tx,
  businessId: string,
  categoryId: null | string,
) {
  if (categoryId === null) return;
  const found = await tx.category.count({
    where: { businessId, deletedAt: null, id: categoryId },
  });
  if (found === 0) throw new AppError("VALIDATION_FAILED", "unknown category");
}

/** Refuses a barcode an active unit of another product already carries. */
async function requireFreeBarcodes(
  tx: Tx,
  businessId: string,
  product: ProductInput,
  ownProductId?: string,
) {
  const barcodes = product.variants.flatMap((variant) =>
    variant.units.flatMap((unit) => unit.barcode ?? []),
  );
  if (barcodes.length === 0) return;
  const taken = await tx.sellingUnit.findFirst({
    select: {
      barcode: true,
      variant: { select: { product: { select: { name: true } } } },
    },
    where: {
      ...ACTIVE,
      barcode: { in: barcodes },
      businessId,
      ...(ownProductId
        ? { variant: { productId: { not: ownProductId } } }
        : {}),
    },
  });
  if (taken)
    throw new AppError("BARCODE_TAKEN", `on ${taken.variant.product.name}`, {
      barcode: taken.barcode,
      product: taken.variant.product.name,
    });
}

const priceRow = (
  actor: Actor,
  sellingUnitId: string,
  price: bigint,
  setAt: Date,
) => ({
  businessId: actor.businessId,
  id: newId(),
  price,
  sellingUnitId,
  setAt,
  setBy: actor.membershipId,
});

/** A change to the catalogue also names a price, so it needs both permissions. */
function requireManager(actor: Actor): void {
  requireTrading(actor);
  authorize(actor, "price.manage", { businessId: actor.businessId });
}

const announce = (tx: Tx, businessId: string, productId: string) =>
  appendEvent(tx, {
    aggregateId: productId,
    aggregateType: "product",
    payload: { businessId, productId },
    type: "product.changed",
  });

/** Runs a catalogue change, wording a clash on a unique key for the person. */
async function clashing<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    // The barcodes were checked a moment ago: someone else got in between,
    // or two units swapped names in one change.
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", "a barcode or unit name is already used");
    throw error;
  }
}

/** Adds a product with its variants, their selling units and first prices. */
export const createProduct = (
  session: Session,
  businessId: string,
  input: ProductInput,
): Promise<ProductView> =>
  clashing(() =>
    withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
      requireManager(actor);
      await requireCategory(tx, businessId, input.categoryId);
      await requireFreeBarcodes(tx, businessId, input);
      const productId = newId();
      const now = new Date();
      await tx.product.create({
        data: {
          businessId,
          categoryId: input.categoryId,
          id: productId,
          kind: input.kind,
          name: input.name,
          tracksBatches: input.tracksBatches,
        },
      });
      for (const variant of input.variants) {
        const variantId = newId();
        await tx.variant.create({
          data: {
            baseUnit: variant.baseUnit,
            businessId,
            id: variantId,
            name: variant.name,
            productId,
          },
        });
        const units = variant.units.map((unit) => ({ ...unit, id: newId() }));
        await tx.sellingUnit.createMany({
          data: units.map((unit) => ({
            barcode: unit.barcode,
            businessId,
            factor: unit.factor,
            id: unit.id,
            name: unit.name,
            price: unit.price,
            variantId,
          })),
        });
        await tx.sellingUnitPrice.createMany({
          data: units.map((unit) => priceRow(actor, unit.id, unit.price, now)),
        });
      }
      await announce(tx, businessId, productId);
      await writeAudit(tx, {
        action: "product.created",
        actor: { id: actor.personId, type: "PERSON" },
        after: snapshot(input),
        realm: actor.via,
        resource: { id: productId, type: "product" },
      });
      return readProduct(tx, businessId, productId);
    }),
  );

/**
 * Replaces a product with what its form sent. A variant or unit the form
 * left out is archived, never deleted (design 7.4); one without an id is
 * new. Each price that changed is added to the unit's history. The change
 * names the version it was made from, and loses to a change made since.
 */
export const changeProduct = (
  session: Session,
  businessId: string,
  productId: string,
  change: { product: ProductInput; version: number },
): Promise<ProductView> =>
  clashing(() =>
    withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
      requireManager(actor);
      const input = change.product;
      const before = await readProduct(tx, businessId, productId);
      if (before.status === "ARCHIVED")
        throw new AppError("CONFLICT", "product is archived");
      const now = new Date();
      const claimed = await tx.product.updateMany({
        data: {
          categoryId: input.categoryId,
          kind: input.kind,
          name: input.name,
          tracksBatches: input.tracksBatches,
          updatedAt: now,
          version: { increment: 1 },
        },
        where: { businessId, id: productId, version: change.version },
      });
      if (claimed.count !== 1)
        throw new AppError("CONFLICT", "product changed by someone else");
      await requireCategory(tx, businessId, input.categoryId);
      await requireFreeBarcodes(tx, businessId, input, productId);

      const known = new Map(before.variants.map((held) => [held.id, held]));
      const unitsBefore = new Map(
        before.variants.flatMap((held) =>
          held.units.map((unit) => [unit.id, { ...unit, variantId: held.id }]),
        ),
      );
      const keptVariants = new Set<string>();
      const keptUnits = new Set<string>();
      for (const variant of input.variants) {
        if (variant.id && !known.has(variant.id))
          throw new AppError("VALIDATION_FAILED", "not this product's variant");
        if (variant.id) keptVariants.add(variant.id);
        for (const unit of variant.units) {
          const held = unit.id ? unitsBefore.get(unit.id) : undefined;
          if (unit.id && held?.variantId !== variant.id)
            throw new AppError("VALIDATION_FAILED", "not this variant's unit");
          if (unit.id) keptUnits.add(unit.id);
        }
      }
      const archived = { status: "ARCHIVED", updatedAt: now } as const;
      const goneVariants = [...known.keys()].filter(
        (id) => !keptVariants.has(id),
      );
      const goneUnits = [...unitsBefore.keys()].filter(
        (id) => !keptUnits.has(id),
      );
      await tx.variant.updateMany({
        data: archived,
        where: { businessId, id: { in: goneVariants } },
      });
      await tx.sellingUnit.updateMany({
        data: archived,
        where: { businessId, id: { in: goneUnits } },
      });
      // A barcode may move from one unit to another in the same change:
      // every unit lets go of the one it is giving up before any takes one.
      const movingBarcodes = input.variants.flatMap((variant) =>
        variant.units.flatMap((unit) =>
          unit.id && unitsBefore.get(unit.id)?.barcode !== unit.barcode
            ? [unit.id]
            : [],
        ),
      );
      await tx.sellingUnit.updateMany({
        data: { barcode: null },
        where: { businessId, id: { in: movingBarcodes } },
      });

      const prices: ReturnType<typeof priceRow>[] = [];
      for (const variant of input.variants) {
        const variantId = variant.id ?? newId();
        const data = { baseUnit: variant.baseUnit, name: variant.name };
        if (variant.id)
          await tx.variant.update({
            data: { ...data, updatedAt: now },
            where: { businessId_id: { businessId, id: variantId } },
          });
        else
          await tx.variant.create({
            data: { ...data, businessId, id: variantId, productId },
          });
        for (const unit of variant.units) {
          const unitId = unit.id ?? newId();
          const held = unit.id ? unitsBefore.get(unit.id) : undefined;
          const sold = {
            barcode: unit.barcode,
            factor: unit.factor,
            name: unit.name,
            price: unit.price,
          };
          if (held)
            await tx.sellingUnit.update({
              data: { ...sold, updatedAt: now },
              where: { businessId_id: { businessId, id: unitId } },
            });
          else
            await tx.sellingUnit.create({
              data: { ...sold, businessId, id: unitId, variantId },
            });
          if (held?.price !== Money.toWire(unit.price))
            prices.push(priceRow(actor, unitId, unit.price, now));
        }
      }
      await tx.sellingUnitPrice.createMany({ data: prices });
      await announce(tx, businessId, productId);
      await writeAudit(tx, {
        action: "product.changed",
        actor: { id: actor.personId, type: "PERSON" },
        after: snapshot(input),
        before: {
          categoryId: before.categoryId,
          kind: before.kind,
          name: before.name,
          tracksBatches: before.tracksBatches,
          variants: before.variants.map((variant) => ({
            baseUnit: variant.baseUnit,
            name: variant.name,
            units: variant.units.map((unit) => ({
              barcode: unit.barcode,
              factor: unit.factor,
              name: unit.name,
              price: unit.price,
            })),
          })),
        },
        realm: actor.via,
        resource: { id: productId, type: "product" },
      });
      return readProduct(tx, businessId, productId);
    }),
  );

/**
 * Archives a product, or brings it back. An archived product keeps its
 * history and its stock; it only leaves the lists people sell and count
 * from. Its barcodes stay its own, so bringing it back cannot clash.
 */
export const setProductArchived = (
  session: Session,
  businessId: string,
  productId: string,
  archived: boolean,
): Promise<ProductView> =>
  withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
    requireTrading(actor);
    const before = await readProduct(tx, businessId, productId);
    const status: CatalogueStatus = archived ? "ARCHIVED" : "ACTIVE";
    if (before.status === status) return before;
    await tx.product.update({
      data: { status, updatedAt: new Date(), version: { increment: 1 } },
      where: { businessId_id: { businessId, id: productId } },
    });
    await announce(tx, businessId, productId);
    await writeAudit(tx, {
      action: archived ? "product.archived" : "product.restored",
      actor: { id: actor.personId, type: "PERSON" },
      after: { status },
      before: { status: before.status },
      realm: actor.via,
      resource: { id: productId, type: "product" },
    });
    return readProduct(tx, businessId, productId);
  });

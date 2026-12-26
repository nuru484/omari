import {
  AppError,
  Cost,
  type ImportPlan,
  Money,
  newId,
  Quantity,
  STARTER_PRODUCTS,
  type StarterResult,
  type StarterView,
  type zStarterChoice,
} from "@omari/core";
import type { z } from "zod";

import { writeAudit } from "../../../platform/audit";
import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../../platform/authz";
import { type Tx } from "../../../platform/db";
import { appendEvent } from "../../../platform/outbox";
import { type ImportedProduct, readImport } from "./read-import";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/**
 * A sheet of thousands of products is one transaction of a few large
 * writes. It gets longer than the usual five seconds on a busy database,
 * and stays inside the 30 seconds the database allows the API.
 */
const IMPORT_TIMEOUT_MS = 25_000;

/** The most problems sent back; the count says how many there are in all. */
const MAX_PROBLEMS = 500;

interface Planned {
  categories: Map<string, { id: string; isNew: boolean; name: string }>;
  create: ImportedProduct[];
  plan: ImportPlan;
}

const lower = (text: string) => text.toLowerCase();

/**
 * Sets a sheet against the business's catalogue: a product whose name the
 * business already has is skipped, and one carrying a barcode already in
 * use is a problem. Reading and planning change nothing.
 */
async function planImport(
  tx: Tx,
  businessId: string,
  read: ReturnType<typeof readImport>,
): Promise<Planned> {
  const problems = [...read.problems];
  const [names, barcodes, held] = [
    // ponytail: every name and barcode of the business is read to compare;
    // fine to tens of thousands of products, a lookup by set beyond that.
    await tx.product.findMany({
      select: { name: true },
      where: { businessId },
    }),
    await tx.sellingUnit.findMany({
      select: { barcode: true },
      where: { barcode: { not: null }, businessId, status: "ACTIVE" },
    }),
    await tx.category.findMany({
      select: { id: true, name: true },
      where: { businessId, deletedAt: null },
    }),
  ];
  const known = new Set(names.map((row) => lower(row.name)));
  const taken = new Set(barcodes.map((row) => row.barcode));
  const categories = new Map(
    held.map((row) => [lower(row.name), { ...row, isNew: false }]),
  );

  const create: ImportedProduct[] = [];
  const skipped: ImportPlan["skipped"] = [];
  for (const found of read.products) {
    const { line, product } = found;
    if (known.has(lower(product.name))) {
      skipped.push({ line, name: product.name });
      continue;
    }
    const clash = product.variants
      .flatMap((variant) => variant.units.flatMap((unit) => unit.barcode ?? []))
      .find((barcode) => taken.has(barcode));
    if (clash) {
      problems.push({
        column: "barcode",
        line,
        message: `The barcode ${clash} is already on another product.`,
      });
      continue;
    }
    if (found.category && found.category.length > 60) {
      problems.push({
        column: "category",
        line,
        message: "A category's name is at most 60 letters.",
      });
      continue;
    }
    if (found.category && !categories.has(lower(found.category)))
      categories.set(lower(found.category), {
        id: newId(),
        isNew: true,
        name: found.category,
      });
    create.push(found);
  }
  problems.sort((a, b) => a.line - b.line);
  const variants = create.flatMap((found) => found.product.variants);
  return {
    categories,
    create,
    plan: {
      newCategories: [...categories.values()]
        .filter((category) => category.isNew)
        .map((category) => category.name),
      problemCount: problems.length,
      problems: problems.slice(0, MAX_PROBLEMS),
      products: create.length,
      rows: read.rows,
      skipped: skipped.slice(0, MAX_PROBLEMS),
      units: variants.reduce((sum, variant) => sum + variant.units.length, 0),
      variants: variants.length,
      withStock: create.reduce(
        (sum, found) => sum + found.opening.filter(Boolean).length,
        0,
      ),
    },
  };
}

/** Whoever imports sets prices and, with opening stock, changes stock at a branch. */
async function requireImporter(
  tx: Tx,
  actor: Actor,
  planned: Planned,
  branchId: string | undefined,
): Promise<void> {
  requireTrading(actor);
  const { businessId } = actor;
  authorize(actor, "price.manage", { businessId });
  if (planned.plan.withStock === 0) return;
  if (!branchId)
    throw new AppError(
      "VALIDATION_FAILED",
      "opening stock needs the branch it is at",
    );
  authorize(actor, "stock.adjust", { branchId, businessId });
  const branch = await tx.branch.findUnique({
    select: { status: true },
    where: { businessId_id: { businessId, id: branchId } },
  });
  if (branch?.status !== "OPEN")
    throw new AppError("VALIDATION_FAILED", "unknown or closed branch");
}

/** What an import of this sheet would do, without doing it (UI-SPEC 4.2 item 82). */
export const previewImport = (
  session: Session,
  businessId: string,
  csv: string,
  branchId?: string,
): Promise<ImportPlan> =>
  withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
    const planned = await planImport(tx, businessId, readImport(csv));
    await requireImporter(tx, actor, planned, branchId);
    return planned.plan;
  });

/**
 * Imports a products sheet (design 12): every product that reads and is not
 * already there is created with its variants, units and first prices, and
 * each variant with opening stock gets an OPENING movement at the branch,
 * with its cost where one was given. Rows with problems are left out and
 * reported; sending the same sheet again creates nothing twice, because
 * what it made is now skipped. All of it commits together.
 */
export const commitImport = (
  session: Session,
  businessId: string,
  csv: string,
  branchId?: string,
): Promise<ImportPlan> =>
  withActor(
    session,
    businessId,
    "catalogue.manage",
    async (tx, actor) => {
      const planned = await planImport(tx, businessId, readImport(csv));
      return create(tx, actor, planned, branchId);
    },
    IMPORT_TIMEOUT_MS,
  );

/** The names on Omari's list the shop already has, so they are not offered again. */
export const starterTaken = (
  session: Session,
  businessId: string,
): Promise<StarterView> =>
  withActor(session, businessId, "catalogue.manage", async (tx) => {
    const { category } = await tx.business.findUniqueOrThrow({
      select: { category: true },
      where: { id: businessId },
    });
    const rows = await tx.product.findMany({
      select: { name: true },
      where: {
        businessId,
        name: {
          in: STARTER_PRODUCTS.map(({ name }) => name),
          mode: "insensitive",
        },
      },
    });
    const held = new Set(rows.map(({ name }) => lower(name)));
    return {
      category,
      taken: STARTER_PRODUCTS.map(({ name }) => name).filter((name) =>
        held.has(lower(name)),
      ),
    };
  });

/**
 * Adds what a shop chose from Omari's own list (design 7.4), each at the
 * price it gave. One whose name the shop already has is left as it is.
 */
export const addStarterProducts = (
  session: Session,
  businessId: string,
  { items }: z.output<typeof zStarterChoice>,
): Promise<StarterResult> =>
  withActor(
    session,
    businessId,
    "catalogue.manage",
    async (tx, actor) => {
      const listed = new Map(STARTER_PRODUCTS.map((one) => [one.name, one]));
      const unit = (name: string, holds: number, price: Money) => ({
        barcode: null,
        factor: String(holds * 1000),
        name,
        price: Money.toWire(price),
      });
      const products = [
        ...new Map(items.map((item) => [item.name, item])).values(),
      ].map((item, at): ImportedProduct => {
        const found = listed.get(item.name);
        if (!found)
          throw new AppError(
            "VALIDATION_FAILED",
            `not on the list: ${item.name}`,
          );
        const { baseUnit, category, kind, name, pack } = found;
        return {
          category,
          line: at + 1,
          opening: [null],
          product: {
            categoryId: null,
            kind,
            name,
            tracksBatches: item.tracksBatches && kind === "STOCKED",
            variants: [
              {
                baseUnit,
                name: null,
                units: [
                  unit(baseUnit, 1, item.price),
                  ...(pack && item.packPrice
                    ? [unit(pack.name, pack.holds, item.packPrice)]
                    : []),
                ],
              },
            ],
          },
        };
      });
      const planned = await planImport(tx, businessId, {
        problems: [],
        products,
        rows: products.length,
      });
      const { products: added, skipped } = await create(tx, actor, planned);
      return { added, skipped: skipped.map(({ name }) => name) };
    },
    IMPORT_TIMEOUT_MS,
  );

/** Writes a plan: its categories, products, prices and opening stock, in the caller's transaction. */
async function create(
  tx: Tx,
  actor: Actor,
  planned: Planned,
  branchId?: string,
): Promise<ImportPlan> {
  const { businessId } = actor;
  await requireImporter(tx, actor, planned, branchId);
  const { categories, create, plan } = planned;
  if (create.length === 0) return plan;
  const now = new Date();
  const importId = newId();

  const last = await tx.category.aggregate({
    _max: { position: true },
    where: { businessId },
  });
  await tx.category.createMany({
    data: [...categories.values()]
      .filter((category) => category.isNew)
      .map((category, at) => ({
        businessId,
        id: category.id,
        name: category.name,
        position: (last._max.position ?? 0) + at + 1,
      })),
  });

  const products = create.map((found) => ({ ...found, id: newId() }));
  const variants = products.flatMap((found) =>
    found.product.variants.map((variant, at) => ({
      ...variant,
      id: newId(),
      opening: found.opening[at] ?? null,
      productId: found.id,
    })),
  );
  const units = variants.flatMap((variant) =>
    variant.units.map((unit) => ({
      ...unit,
      id: newId(),
      variantId: variant.id,
    })),
  );
  await tx.product.createMany({
    data: products.map((found) => ({
      businessId,
      categoryId: found.category
        ? (categories.get(lower(found.category))?.id ?? null)
        : null,
      id: found.id,
      kind: found.product.kind,
      name: found.product.name,
      tracksBatches: found.product.tracksBatches,
    })),
  });
  await tx.variant.createMany({
    data: variants.map((variant) => ({
      baseUnit: variant.baseUnit,
      businessId,
      id: variant.id,
      name: variant.name,
      productId: variant.productId,
    })),
  });
  await tx.sellingUnit.createMany({
    data: units.map((unit) => ({
      barcode: unit.barcode,
      businessId,
      factor: BigInt(unit.factor),
      id: unit.id,
      name: unit.name,
      price: BigInt(unit.price),
      variantId: unit.variantId,
    })),
  });
  await tx.sellingUnitPrice.createMany({
    data: units.map((unit) => ({
      businessId,
      id: newId(),
      price: BigInt(unit.price),
      sellingUnitId: unit.id,
      setAt: now,
      setBy: actor.membershipId,
    })),
  });

  const stocked = variants.flatMap((variant) =>
    variant.opening && branchId
      ? [{ ...variant.opening, branchId, variantId: variant.id }]
      : [],
  );
  // A new variant has no stock anywhere, so its opening stock is its
  // position and its cost the average (design 7.5).
  await tx.stockMovement.createMany({
    data: stocked.map((opening) => ({
      branchId: opening.branchId,
      businessId,
      id: newId(),
      occurredAt: now,
      quantity: opening.quantity,
      sourceId: importId,
      sourceLineId: opening.variantId,
      sourceType: "import",
      type: "OPENING" as const,
      unitCost: opening.cost,
      variantId: opening.variantId,
    })),
  });
  await tx.stockPosition.createMany({
    data: stocked.map((opening) => ({
      averageCost: opening.cost,
      branchId: opening.branchId,
      businessId,
      onHand: opening.quantity,
      variantId: opening.variantId,
    })),
  });

  await appendEvent(tx, {
    aggregateId: importId,
    aggregateType: "catalogue_import",
    payload: { businessId, products: products.length },
    type: "catalogue.imported",
  });
  const value = stocked.reduce(
    (sum, opening) =>
      sum +
      (opening.cost === null
        ? 0n
        : Cost.value(Cost.of(opening.cost), Quantity.of(opening.quantity))),
    0n,
  );
  await writeAudit(tx, {
    action: "catalogue.imported",
    actor: { id: actor.personId, type: "PERSON" },
    after: {
      branchId: stocked.length > 0 ? (branchId ?? null) : null,
      newCategories: plan.newCategories.length,
      openingValue: value.toString(),
      problems: plan.problemCount,
      products: plan.products,
      skipped: plan.skipped.length,
      withStock: plan.withStock,
    },
    realm: actor.via,
    resource: { id: importId, type: "catalogue_import" },
  });
  return plan;
}

import { AppError, type CategoryView, newId } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { requireApproved, withActor } from "../../platform/authz";
import { isUniqueViolation, type Tx } from "../../platform/db";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** A removed category stays as a tombstone for phones to pull (design 7.10). */
const LIVE = { deletedAt: null } as const;

async function read(tx: Tx, businessId: string): Promise<CategoryView[]> {
  const [rows, counts] = [
    await tx.category.findMany({
      orderBy: [{ position: "asc" }, { id: "asc" }],
      // ponytail: a business has a handful; 200 only bounds the read.
      take: 200,
      where: { businessId, ...LIVE },
    }),
    await tx.product.groupBy({
      _count: true,
      by: ["categoryId"],
      where: { businessId, status: "ACTIVE" },
    }),
  ];
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    products: counts.find((count) => count.categoryId === row.id)?._count ?? 0,
  }));
}

/** The business's categories, in its own order, with how many products each holds. */
export const listCategories = (
  session: Session,
  businessId: string,
): Promise<CategoryView[]> =>
  withActor(session, businessId, "business.view", (tx) => read(tx, businessId));

/** Two categories never differ only by capitals: the database refuses it. */
async function named<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("NAME_TAKEN");
    throw error;
  }
}

export const createCategory = (
  session: Session,
  businessId: string,
  name: string,
): Promise<CategoryView> =>
  named(() =>
    withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
      requireApproved(actor);
      const last = await tx.category.aggregate({
        _max: { position: true },
        where: { businessId },
      });
      const id = newId();
      await tx.category.create({
        data: { businessId, id, name, position: (last._max.position ?? 0) + 1 },
      });
      await writeAudit(tx, {
        action: "category.created",
        actor: { id: actor.personId, type: "PERSON" },
        after: { name },
        realm: actor.via,
        resource: { id, type: "category" },
      });
      return { id, name, products: 0 };
    }),
  );

export const renameCategory = (
  session: Session,
  businessId: string,
  categoryId: string,
  name: string,
): Promise<void> =>
  named(() =>
    withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
      requireApproved(actor);
      const where = { businessId_id: { businessId, id: categoryId } };
      const before = await tx.category.findUnique({ where });
      if (!before || before.deletedAt)
        throw new AppError("NOT_FOUND", "no such category");
      if (before.name === name) return;
      await tx.category.update({
        data: { name, updatedAt: new Date() },
        where,
      });
      await writeAudit(tx, {
        action: "category.renamed",
        actor: { id: actor.personId, type: "PERSON" },
        after: { name },
        before: { name: before.name },
        realm: actor.via,
        resource: { id: categoryId, type: "category" },
      });
    }),
  );

/** Puts the categories in a new order. The list names every one of them, once. */
export const orderCategories = (
  session: Session,
  businessId: string,
  ids: readonly string[],
): Promise<CategoryView[]> =>
  withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
    requireApproved(actor);
    const held = await tx.category.findMany({
      select: { id: true },
      where: { businessId, ...LIVE },
    });
    const all = new Set(held.map((row) => row.id));
    if (
      new Set(ids).size !== ids.length ||
      ids.length !== all.size ||
      !ids.every((id) => all.has(id))
    )
      throw new AppError("CONFLICT", "the order must name every category once");
    const now = new Date();
    for (const [at, id] of ids.entries())
      await tx.category.update({
        data: { position: at + 1, updatedAt: now },
        where: { businessId_id: { businessId, id } },
      });
    return read(tx, businessId);
  });

/** Removes a category. Its products stay, with no category. */
export const removeCategory = (
  session: Session,
  businessId: string,
  categoryId: string,
): Promise<void> =>
  withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
    requireApproved(actor);
    const where = { businessId_id: { businessId, id: categoryId } };
    const before = await tx.category.findUnique({ where });
    if (!before || before.deletedAt)
      throw new AppError("NOT_FOUND", "no such category");
    const now = new Date();
    const moved = await tx.product.updateMany({
      data: { categoryId: null, updatedAt: now },
      where: { businessId, categoryId },
    });
    await tx.category.update({
      data: { deletedAt: now, updatedAt: now },
      where,
    });
    await writeAudit(tx, {
      action: "category.removed",
      actor: { id: actor.personId, type: "PERSON" },
      before: { name: before.name, products: moved.count },
      realm: actor.via,
      resource: { id: categoryId, type: "category" },
    });
  });

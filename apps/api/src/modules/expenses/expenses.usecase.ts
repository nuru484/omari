import {
  AppError,
  DEFAULT_EXPENSE_CATEGORIES,
  type ExpenseCategoryView,
  expenseDayProblem,
  type ExpenseEdit,
  type ExpenseFilter,
  type ExpenseInput,
  type ExpenseList,
  type ExpenseView,
  localPhone,
  newId,
  newToken,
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
import { logger } from "../../platform/logging";
import { appendEvent } from "../../platform/outbox";
import { keptPicture } from "../../platform/picture";
import { scan } from "../../platform/scanner";
import { getPrivate, putPrivate } from "../../platform/storage";

/*
 * Expenses (design 7.22): what a business spends, as it records it. An
 * expense is the shop's own word. A manager or the owner records one for
 * a branch they work in; a change keeps before and after in the audit
 * trail; a deleted one stays on record with why, and counts for nothing.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const PERMISSION = "expense.record";
/** The longest side a kept photo has: enough to read a receipt. */
const PHOTO_SIDE = 1600;
export const MAX_EXPENSE_PHOTO_BYTES = 8 * 1024 * 1024;

const today = (): string => new Date().toISOString().slice(0, 10);
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** The first categories, made the first time a business looks at them. */
async function withDefaults(tx: Tx, businessId: string): Promise<void> {
  if ((await tx.expenseCategory.count({ where: { businessId } })) > 0) return;
  await tx.expenseCategory.createMany({
    data: DEFAULT_EXPENSE_CATEGORIES.map((name) => ({
      businessId,
      id: newId(),
      name,
    })),
    skipDuplicates: true,
  });
}

const categoryView = (row: {
  archivedAt: Date | null;
  id: string;
  name: string;
}): ExpenseCategoryView => ({
  archived: row.archivedAt !== null,
  id: row.id,
  name: row.name,
});

/** Every category by name, the archived ones too. */
export const listExpenseCategories = (
  session: Session,
  businessId: string,
): Promise<ExpenseCategoryView[]> =>
  withActor(session, businessId, PERMISSION, async (tx) => {
    await withDefaults(tx, businessId);
    return (
      await tx.expenseCategory.findMany({
        orderBy: [{ name: "asc" }, { id: "asc" }],
        where: { businessId },
      })
    ).map(categoryView);
  });

/** Adds a category, or renames one. A name in use, in any capitals, is taken. */
export async function saveExpenseCategory(
  session: Session,
  businessId: string,
  input: { id: string; name: string },
  adding: boolean,
): Promise<ExpenseCategoryView> {
  try {
    return await withActor(
      session,
      businessId,
      PERMISSION,
      async (tx, actor) => {
        requireTrading(actor);
        await withDefaults(tx, businessId);
        const where = { businessId_id: { businessId, id: input.id } };
        const before = await tx.expenseCategory.findUnique({ where });
        if (!before && !adding)
          throw new AppError("NOT_FOUND", "no such expense category");
        if (before?.name === input.name) return categoryView(before);
        const saved = before
          ? await tx.expenseCategory.update({
              data: { name: input.name },
              where,
            })
          : await tx.expenseCategory.create({
              data: { businessId, id: input.id, name: input.name },
            });
        await writeAudit(tx, {
          action: before
            ? "expense_category.renamed"
            : "expense_category.added",
          actor: { id: actor.personId, type: "PERSON" },
          after: { name: input.name },
          ...(before ? { before: { name: before.name } } : {}),
          realm: actor.via,
          resource: { id: input.id, type: "expense_category" },
        });
        return categoryView(saved);
      },
    );
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("NAME_TAKEN");
    throw error;
  }
}

/** Archives a category, or brings it back. Asking again changes nothing. */
export async function archiveExpenseCategory(
  session: Session,
  businessId: string,
  id: string,
  archived: boolean,
): Promise<ExpenseCategoryView> {
  try {
    return await withActor(
      session,
      businessId,
      PERMISSION,
      async (tx, actor) => {
        requireTrading(actor);
        const where = { businessId_id: { businessId, id } };
        const before = await tx.expenseCategory.findUnique({ where });
        if (!before)
          throw new AppError("NOT_FOUND", "no such expense category");
        if ((before.archivedAt !== null) === archived)
          return categoryView(before);
        const saved = await tx.expenseCategory.update({
          data: { archivedAt: archived ? new Date() : null },
          where,
        });
        await writeAudit(tx, {
          action: archived
            ? "expense_category.archived"
            : "expense_category.restored",
          actor: { id: actor.personId, type: "PERSON" },
          realm: actor.via,
          resource: { id, type: "expense_category" },
        });
        return categoryView(saved);
      },
    );
  } catch (error) {
    // Brought back while another of its name is in use.
    if (isUniqueViolation(error)) throw new AppError("NAME_TAKEN");
    throw error;
  }
}

const WITH = {
  branch: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
} as const;
type Stored = Prisma.ExpenseGetPayload<{ include: typeof WITH }>;

/** The names of the members who recorded or deleted these, as the business knows them. */
async function namesOf(
  tx: Tx,
  businessId: string,
  rows: Stored[],
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      rows.flatMap((row) => [row.createdBy, row.deletedBy ?? row.createdBy]),
    ),
  ];
  const members = await tx.membership.findMany({
    select: { id: true, name: true, person: { select: { phone: true } } },
    where: { businessId, id: { in: ids } },
  });
  return new Map(
    members.map((member) => [
      member.id,
      member.name ?? localPhone(member.person.phone),
    ]),
  );
}

const toView = (row: Stored, names: Map<string, string>): ExpenseView => ({
  amount: row.amount.toString(),
  branch: row.branch,
  by: names.get(row.createdBy) ?? null,
  category: row.category,
  createdAt: row.createdAt.toISOString(),
  deleted: row.deletedAt
    ? {
        at: row.deletedAt.toISOString(),
        by: names.get(row.deletedBy ?? "") ?? null,
        reason: row.deleteReason ?? "",
      }
    : null,
  edited: row.updatedAt.getTime() !== row.createdAt.getTime(),
  hasPhoto: row.photoKey !== null,
  id: row.id,
  note: row.note,
  spentOn: dayOf(row.spentOn),
});

/** Only the branches the member works in. */
const within = (actor: Actor): Prisma.ExpenseWhereInput =>
  actor.branches === "ALL" ? {} : { branchId: { in: [...actor.branches] } };

/** One expense the member may see, or not found. */
async function find(tx: Tx, actor: Actor, id: string): Promise<Stored> {
  const row = await tx.expense.findFirst({
    include: WITH,
    where: { businessId: actor.businessId, id, ...within(actor) },
  });
  if (!row) throw new AppError("NOT_FOUND", "no such expense");
  return row;
}

const viewOf = async (tx: Tx, businessId: string, row: Stored) =>
  toView(row, await namesOf(tx, businessId, [row]));

/** Checks what an expense says against the business: its day, its branch, its category. */
async function checked(
  tx: Tx,
  actor: Actor,
  input: ExpenseEdit,
  keeps: null | string,
): Promise<void> {
  const { businessId } = actor;
  const problem = expenseDayProblem(input.spentOn, today());
  if (problem) throw new AppError("VALIDATION_FAILED", problem);
  const branch = await tx.branch.count({
    where: { businessId, id: input.branchId },
  });
  if (branch === 0) throw new AppError("NOT_FOUND", "no such branch");
  authorize(actor, PERMISSION, { branchId: input.branchId, businessId });
  const category = await tx.expenseCategory.findUnique({
    where: { businessId_id: { businessId, id: input.categoryId } },
  });
  if (!category) throw new AppError("NOT_FOUND", "no such expense category");
  // An archived category stays on the expenses that already have it.
  if (category.archivedAt && keeps !== input.categoryId)
    throw new AppError("CONFLICT", "the category is archived");
}

const announce = (
  tx: Tx,
  type: "expense.changed" | "expense.deleted" | "expense.recorded",
  expense: { branchId: string; businessId: string; id: string },
  days: string[],
) =>
  Promise.all(
    [...new Set(days)].map((day) =>
      appendEvent(tx, {
        aggregateId: expense.id,
        aggregateType: "expense",
        payload: {
          branchId: expense.branchId,
          businessId: expense.businessId,
          day,
        },
        type,
      }),
    ),
  );

/** Records an expense. The same id again is the same expense, as it stands. */
export async function recordExpense(
  session: Session,
  businessId: string,
  input: ExpenseInput,
): Promise<ExpenseView> {
  try {
    return await withActor(
      session,
      businessId,
      PERMISSION,
      async (tx, actor) => {
        requireTrading(actor);
        await withDefaults(tx, businessId);
        // The same id again is the same expense, for whoever may see it:
        // an id that is another branch's answers as if there were none.
        const already = await tx.expense.findFirst({
          include: WITH,
          where: { businessId, id: input.id, ...within(actor) },
        });
        if (already) return viewOf(tx, businessId, already);
        const taken = await tx.expense.count({
          where: { businessId, id: input.id },
        });
        if (taken > 0) throw new AppError("NOT_FOUND", "no such expense");
        await checked(tx, actor, input, null);
        const row = await tx.expense.create({
          data: {
            amount: input.amount,
            branchId: input.branchId,
            businessId,
            categoryId: input.categoryId,
            createdBy: actor.membershipId,
            id: input.id,
            note: input.note,
            spentOn: new Date(input.spentOn),
          },
          include: WITH,
        });
        await writeAudit(tx, {
          action: "expense.recorded",
          actor: { id: actor.personId, type: "PERSON" },
          after: {
            amount: input.amount.toString(),
            branchId: input.branchId,
            categoryId: input.categoryId,
            spentOn: input.spentOn,
          },
          realm: actor.via,
          resource: { id: input.id, type: "expense" },
        });
        await announce(tx, "expense.recorded", row, [input.spentOn]);
        return viewOf(tx, businessId, row);
      },
    );
  } catch (error) {
    // Sent twice at once: the other one is the expense.
    if (isUniqueViolation(error))
      return getExpense(session, businessId, input.id);
    throw error;
  }
}

export const getExpense = (
  session: Session,
  businessId: string,
  id: string,
): Promise<ExpenseView> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) =>
    viewOf(tx, businessId, await find(tx, actor, id)),
  );

/** Expenses, newest day first, with what the whole filter comes to. */
export const listExpenses = (
  session: Session,
  businessId: string,
  filter: ExpenseFilter,
): Promise<ExpenseList> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    const where: Prisma.ExpenseWhereInput = {
      AND: [
        within(actor),
        filter.branchId ? { branchId: filter.branchId } : {},
      ],
      businessId,
      deletedAt: filter.deleted ? { not: null } : null,
      ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
      ...(filter.from || filter.to
        ? {
            spentOn: {
              ...(filter.from ? { gte: new Date(filter.from) } : {}),
              ...(filter.to ? { lte: new Date(filter.to) } : {}),
            },
          }
        : {}),
    };
    const totals = await tx.expense.aggregate({
      _count: true,
      _sum: { amount: true },
      where,
    });
    // The page goes on from the last one shown: an older day, or the same
    // day and an earlier id.
    const last = filter.after
      ? await tx.expense.findFirst({
          select: { id: true, spentOn: true },
          where: { businessId, id: filter.after, ...within(actor) },
        })
      : null;
    const rows = await tx.expense.findMany({
      include: WITH,
      orderBy: [{ spentOn: "desc" }, { id: "desc" }],
      take: pageSize() + 1,
      where: last
        ? {
            AND: [
              where,
              {
                OR: [
                  { spentOn: { lt: last.spentOn } },
                  { id: { lt: last.id }, spentOn: last.spentOn },
                ],
              },
            ],
          }
        : where,
    });
    const page = rows.slice(0, pageSize());
    const names = await namesOf(tx, businessId, page);
    return {
      count: totals._count,
      expenses: page.map((row) => toView(row, names)),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      total: (totals._sum.amount ?? 0n).toString(),
    };
  });

const facts = (row: {
  amount: bigint;
  branchId: string;
  categoryId: string;
  note: null | string;
  spentOn: Date | string;
}) => ({
  amount: row.amount.toString(),
  branchId: row.branchId,
  categoryId: row.categoryId,
  note: row.note,
  spentOn: typeof row.spentOn === "string" ? row.spentOn : dayOf(row.spentOn),
});

/** Changes an expense. Before and after are kept in the audit trail; a deleted one is not changed. */
export const editExpense = (
  session: Session,
  businessId: string,
  id: string,
  input: ExpenseEdit,
): Promise<ExpenseView> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireTrading(actor);
    const before = await find(tx, actor, id);
    if (before.deletedAt)
      throw new AppError("CONFLICT", "a deleted expense is not changed");
    await checked(tx, actor, input, before.categoryId);
    const [was, now] = [facts(before), facts(input)];
    if (JSON.stringify(was) === JSON.stringify(now))
      return viewOf(tx, businessId, before);
    const row = await tx.expense.update({
      data: {
        amount: input.amount,
        branchId: input.branchId,
        categoryId: input.categoryId,
        note: input.note,
        spentOn: new Date(input.spentOn),
        updatedAt: new Date(),
      },
      include: WITH,
      where: { businessId_id: { businessId, id } },
    });
    await writeAudit(tx, {
      action: "expense.changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: now,
      before: was,
      realm: actor.via,
      resource: { id, type: "expense" },
    });
    // Both days it touches are stale, and both branches where it moved.
    await announce(tx, "expense.changed", row, [input.spentOn]);
    await announce(tx, "expense.changed", before, [dayOf(before.spentOn)]);
    return viewOf(tx, businessId, row);
  });

/** Deletes an expense, saying why. It stays on record; deleted again, it stays as it was. */
export const deleteExpense = (
  session: Session,
  businessId: string,
  id: string,
  reason: string,
): Promise<ExpenseView> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireTrading(actor);
    const before = await find(tx, actor, id);
    if (before.deletedAt) return viewOf(tx, businessId, before);
    const now = new Date();
    const row = await tx.expense.update({
      data: {
        deletedAt: now,
        deletedBy: actor.membershipId,
        deleteReason: reason,
        updatedAt: now,
      },
      include: WITH,
      where: { businessId_id: { businessId, id } },
    });
    await writeAudit(tx, {
      action: "expense.deleted",
      actor: { id: actor.personId, type: "PERSON" },
      before: facts(before),
      realm: actor.via,
      reason,
      resource: { id, type: "expense" },
    });
    await announce(tx, "expense.deleted", row, [dayOf(row.spentOn)]);
    return viewOf(tx, businessId, row);
  });

/**
 * Gives an expense a photo of its receipt, in place of any it had. The
 * file is checked, scanned, shrunk and stored privately under a random
 * name before the expense's row changes, so no transaction holds a file
 * write.
 *
 * ponytail: the photo it replaces stays in storage under a name nothing
 * points to. A sweep can follow if it ever matters.
 */
export async function setExpensePhoto(
  session: Session,
  businessId: string,
  id: string,
  bytes: Buffer,
): Promise<ExpenseView> {
  const allowed = (tx: Tx, actor: Actor) => {
    requireTrading(actor);
    return find(tx, actor, id);
  };
  // Before anything is stored: the sender may change this expense.
  await withActor(session, businessId, PERMISSION, allowed);
  if ((await scan(bytes)) === "INFECTED") {
    logger.warn({ businessId, expenseId: id }, "photo refused by the scanner");
    throw new AppError("FILE_REJECTED", "scanner flagged the file");
  }
  const photoKey = `${businessId}/expenses/${newToken()}.webp`;
  await putPrivate(photoKey, await keptPicture(bytes, PHOTO_SIDE));
  return withActor(session, businessId, PERMISSION, async (tx, actor) => {
    const before = await allowed(tx, actor);
    if (before.deletedAt)
      throw new AppError("CONFLICT", "a deleted expense is not changed");
    const row = await tx.expense.update({
      data: { photoKey },
      include: WITH,
      where: { businessId_id: { businessId, id } },
    });
    await writeAudit(tx, {
      action: "expense.photo_set",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      resource: { id, type: "expense" },
    });
    return viewOf(tx, businessId, row);
  });
}

/** Takes an expense's photo away. Asking again changes nothing. */
export const removeExpensePhoto = (
  session: Session,
  businessId: string,
  id: string,
): Promise<ExpenseView> =>
  withActor(session, businessId, PERMISSION, async (tx, actor) => {
    requireTrading(actor);
    const before = await find(tx, actor, id);
    if (before.photoKey === null) return viewOf(tx, businessId, before);
    const row = await tx.expense.update({
      data: { photoKey: null },
      include: WITH,
      where: { businessId_id: { businessId, id } },
    });
    await writeAudit(tx, {
      action: "expense.photo_removed",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      resource: { id, type: "expense" },
    });
    return viewOf(tx, businessId, row);
  });

/** An expense's photo, for a member who may see the expense. */
export async function readExpensePhoto(
  session: Session,
  businessId: string,
  id: string,
): Promise<Buffer> {
  const key = await withActor(
    session,
    businessId,
    PERMISSION,
    async (tx, actor) => (await find(tx, actor, id)).photoKey,
  );
  if (!key) throw new AppError("NOT_FOUND", "the expense has no photo");
  return getPrivate(key);
}

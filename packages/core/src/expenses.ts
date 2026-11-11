import { z } from "zod";

import { zId, zMoney } from "./schemas";

/*
 * What a business spends (design 7.22): rent, transport, wages and the
 * like. An expense is the shop's own word, as cash is. It has a category,
 * an amount, the day it was spent, a branch, and may have a note and a
 * photo of its receipt. A manager or the owner records it.
 */

/** The categories a business starts with. It can add, rename and archive. */
export const DEFAULT_EXPENSE_CATEGORIES = [
  "Rent",
  "Wages",
  "Transport",
  "Electricity and water",
  "Phone and internet",
  "Repairs",
  "Packaging",
  "Other",
] as const;

/** How far back an expense may be dated. */
export const EXPENSE_BACK_DAYS = 730;

const zName = z
  .string()
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(2, "Give it a name").max(60));

export const zExpenseCategory = z.strictObject({ id: zId, name: zName });
export const zExpenseCategoryName = z.strictObject({ name: zName });

export interface ExpenseCategoryView {
  /** No longer offered for new expenses. */
  archived: boolean;
  id: string;
  name: string;
}

const fields = {
  /** Pesewas. */
  amount: zMoney.refine((n) => n > 0n, "Must be more than nothing"),
  branchId: zId,
  categoryId: zId,
  note: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(300))
    .nullable()
    .transform((text) => (text === "" ? null : text)),
  /** The day it was spent, in Ghana, as YYYY-MM-DD. */
  spentOn: z.iso.date(),
};

/** Recording an expense. `id` is made by the phone or browser, so one sent twice is kept once. */
export const zExpenseInput = z.strictObject({ ...fields, id: zId });
export type ExpenseInput = z.infer<typeof zExpenseInput>;

export const zExpenseEdit = z.strictObject(fields);
export type ExpenseEdit = z.infer<typeof zExpenseEdit>;

/** Deleting says why: the expense stays on record, and counts for nothing. */
export const zExpenseDelete = z.strictObject({
  reason: z.string().trim().min(3, "Say why").max(300),
});

export const zExpenseFilter = z.strictObject({
  after: zId.optional(),
  branchId: zId.optional(),
  categoryId: zId.optional(),
  /** "1" lists the deleted ones instead. */
  deleted: z.literal("1").optional(),
  /** Days in Ghana, both included. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export type ExpenseFilter = z.infer<typeof zExpenseFilter>;

export interface ExpenseView {
  amount: string;
  branch: { id: string; name: string };
  /** Who recorded it, as the business knows them. */
  by: null | string;
  category: { id: string; name: string };
  createdAt: string;
  /** Set once it was deleted: when, by whom and why. */
  deleted: null | { at: string; by: null | string; reason: string };
  /** Changed since it was recorded; the audit trail has before and after. */
  edited: boolean;
  hasPhoto: boolean;
  id: string;
  note: null | string;
  spentOn: string;
}

/** Expenses newest day first, 50 at a time, with what the whole filter comes to. */
export interface ExpenseList {
  count: number;
  expenses: ExpenseView[];
  next: null | string;
  /** Pesewas, over everything the filter holds, not only this page. */
  total: string;
}

/** Whether a day is one an expense may carry: not to come, and not too long ago. */
export function expenseDayProblem(day: string, today: string): null | string {
  if (day > today) return "An expense cannot be dated in the days to come.";
  const earliest = new Date(`${today}T00:00:00Z`);
  earliest.setUTCDate(earliest.getUTCDate() - EXPENSE_BACK_DAYS);
  return day < earliest.toISOString().slice(0, 10)
    ? "That is more than two years ago."
    : null;
}

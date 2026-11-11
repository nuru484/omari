import {
  zExpenseCategory,
  zExpenseCategoryName,
  zExpenseDelete,
  zExpenseEdit,
  zExpenseFilter,
  zExpenseInput,
  zId,
} from "@omari/core";
import express, { Router } from "express";
import { z } from "zod";

import { access } from "../../platform/access";
import { personOf, requirePerson } from "../identity";
import {
  archiveExpenseCategory,
  deleteExpense,
  editExpense,
  getExpense,
  listExpenseCategories,
  listExpenses,
  MAX_EXPENSE_PHOTO_BYTES,
  readExpensePhoto,
  recordExpense,
  removeExpensePhoto,
  saveExpenseCategory,
  setExpensePhoto,
} from "./expenses.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zOne = z.strictObject({ businessId: zId, id: zId });

/** Without the keys a filter leaves out, as the use case's type wants them. */
const present = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };

export function expenseRoutes(): Router {
  const router = Router();
  const RECORD = access("expense.record");
  const categories = "/businesses/:businessId/expense-categories";
  const expenses = "/businesses/:businessId/expenses";

  router.get(categories, RECORD, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json({
      categories: await listExpenseCategories(personOf(res), businessId),
    });
  });
  router.post(categories, RECORD, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zExpenseCategory.parse(req.body);
    res
      .status(201)
      .json(await saveExpenseCategory(personOf(res), businessId, input, true));
  });
  router.put(`${categories}/:id`, RECORD, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    const { name } = zExpenseCategoryName.parse(req.body);
    res.json(
      await saveExpenseCategory(personOf(res), businessId, { id, name }, false),
    );
  });
  router.post(
    `${categories}/:id/:action`,
    RECORD,
    requirePerson,
    async (req, res) => {
      const { action, businessId, id } = zOne
        .extend({ action: z.enum(["archive", "restore"]) })
        .parse(req.params);
      res.json(
        await archiveExpenseCategory(
          personOf(res),
          businessId,
          id,
          action === "archive",
        ),
      );
    },
  );

  router.get(expenses, RECORD, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = present(zExpenseFilter.parse(req.query));
    res.json(await listExpenses(personOf(res), businessId, filter));
  });
  router.post(expenses, RECORD, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const input = zExpenseInput.parse(req.body);
    res.status(201).json(await recordExpense(personOf(res), businessId, input));
  });
  router.get(`${expenses}/:id`, RECORD, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    res.json(await getExpense(personOf(res), businessId, id));
  });
  router.put(`${expenses}/:id`, RECORD, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    const input = zExpenseEdit.parse(req.body);
    res.json(await editExpense(personOf(res), businessId, id, input));
  });
  router.post(
    `${expenses}/:id/delete`,
    RECORD,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      const { reason } = zExpenseDelete.parse(req.body);
      res.json(await deleteExpense(personOf(res), businessId, id, reason));
    },
  );

  // The body is the photo itself. Its declared type is ignored: the use
  // case reads what it is from its bytes.
  const photo = `${expenses}/:id/photo`;
  router.put(
    photo,
    RECORD,
    requirePerson,
    express.raw({ limit: MAX_EXPENSE_PHOTO_BYTES, type: () => true }),
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      res.json(await setExpensePhoto(personOf(res), businessId, id, bytes));
    },
  );
  // A receipt is the business's own paper: never cached, never guessed at,
  // and shown as a picture and nothing else.
  router.get(photo, RECORD, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    const bytes = await readExpensePhoto(personOf(res), businessId, id);
    res
      .set({
        "Cache-Control": "no-store",
        "Content-Disposition": "inline",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
      })
      .send(bytes);
  });
  router.post(`${photo}/remove`, RECORD, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    res.json(await removeExpensePhoto(personOf(res), businessId, id));
  });

  return router;
}

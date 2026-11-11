import {
  DEFAULT_EXPENSE_CATEGORIES,
  type ExpenseCategoryView,
  type ExpenseList,
  type ExpenseView,
  newId,
} from "@omari/core";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { shopWithOwner, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Expenses (design 7.22, build plan 7.1): what a business spends, by
 * category, day and branch, recorded by a manager or the owner; edited
 * with before and after kept; deleted only with a reason, and then it
 * counts for nothing; with a photo only its own people can open.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

type Caller = TestShop["owner"]["as"];
const categoriesOf = async (shop: TestShop, as: Caller = shop.owner.as) =>
  (
    (await as.get(`${shop.path}/expense-categories`).expect(200)).body as {
      categories: ExpenseCategoryView[];
    }
  ).categories;
const listOf = async (shop: TestShop, query = "", as: Caller = shop.owner.as) =>
  (await as.get(`${shop.path}/expenses${query}`).expect(200))
    .body as ExpenseList;

/** An expense as the browser sends it: GHS 250.00 of the shop's first category, today, at its branch. */
async function expenseOf(shop: TestShop, change: object = {}) {
  const [category] = await categoriesOf(shop);
  return {
    amount: "25000",
    branchId: shop.branchId,
    categoryId: category?.id ?? "",
    id: newId(),
    note: "Shop rent for November",
    spentOn: today(),
    ...change,
  };
}
const record = async (shop: TestShop, change: object = {}) =>
  (
    await shop.owner.as
      .post(`${shop.path}/expenses`, await expenseOf(shop, change))
      .expect(201)
  ).body as ExpenseView;

describe("expense categories", () => {
  it("start with a set the business can add to, rename and archive", async () => {
    const shop = await shopWithOwner(app);
    const at = `${shop.path}/expense-categories`;
    const first = await categoriesOf(shop);
    expect(first.map((category) => category.name)).toEqual(
      [...DEFAULT_EXPENSE_CATEGORIES].sort((a, b) => a.localeCompare(b)),
    );
    // Asked again, they are not made again.
    expect(await categoriesOf(shop)).toHaveLength(first.length);

    const id = newId();
    await shop.owner.as.post(at, { id, name: "  Market   tolls " }).expect(201);
    // Sent twice it is one; the same name in other capitals is taken.
    await shop.owner.as.post(at, { id, name: "Market tolls" }).expect(201);
    expect(
      code(
        await shop.owner.as
          .post(at, { id: newId(), name: "market TOLLS" })
          .expect(409),
      ),
    ).toBe("NAME_TAKEN");
    await shop.owner.as.put(`${at}/${id}`, { name: "Tolls" }).expect(200);
    expect(
      (await categoriesOf(shop)).find((category) => category.id === id),
    ).toEqual({ archived: false, id, name: "Tolls" });

    // Archived, it is kept by the expenses that used it and taken by no new one.
    const spent = await record(shop, { categoryId: id });
    await shop.owner.as.post(`${at}/${id}/archive`).expect(200);
    expect(
      (await categoriesOf(shop)).find((category) => category.id === id),
    ).toMatchObject({ archived: true });
    expect(
      (
        await shop.owner.as
          .post(
            `${shop.path}/expenses`,
            await expenseOf(shop, { categoryId: id }),
          )
          .expect(409)
      ).status,
    ).toBe(409);
    expect((await listOf(shop)).expenses[0]).toMatchObject({
      category: { id, name: "Tolls" },
      id: spent.id,
    });
    await shop.owner.as.post(`${at}/${id}/restore`).expect(200);
    await record(shop, { categoryId: id });
    await shop.owner.as
      .put(`${at}/${newId()}`, { name: "Nothing" })
      .expect(404);
    await shop.owner.as.post(at, { id: newId(), name: "x" }).expect(400);
  });
});

describe("an expense", () => {
  it("is recorded once, listed with what the filter comes to, and found by day, branch and category", async () => {
    const shop = await shopWithOwner(app);
    const [rent, wages] = await categoriesOf(shop);
    const input = await expenseOf(shop, { categoryId: rent?.id });
    const made = (
      await shop.owner.as.post(`${shop.path}/expenses`, input).expect(201)
    ).body as ExpenseView;
    expect(made).toMatchObject({
      amount: "25000",
      branch: { id: shop.branchId },
      category: { id: rent?.id, name: rent?.name },
      deleted: null,
      edited: false,
      hasPhoto: false,
      id: input.id,
      note: "Shop rent for November",
      spentOn: today(),
    });
    // The browser sends it again: it is the same expense.
    await shop.owner.as.post(`${shop.path}/expenses`, input).expect(201);
    await record(shop, {
      amount: "4000",
      categoryId: wages?.id,
      note: null,
      spentOn: daysAgo(40),
    });

    const all = await listOf(shop);
    expect(all).toMatchObject({ count: 2, next: null, total: "29000" });
    // Newest day first.
    expect(all.expenses.map((expense) => expense.amount)).toEqual([
      "25000",
      "4000",
    ]);
    expect(
      await listOf(shop, `?from=${daysAgo(7)}&to=${today()}`),
    ).toMatchObject({ count: 1, total: "25000" });
    expect(await listOf(shop, `?to=${daysAgo(30)}`)).toMatchObject({
      count: 1,
      total: "4000",
    });
    expect(await listOf(shop, `?categoryId=${wages?.id ?? ""}`)).toMatchObject({
      count: 1,
      total: "4000",
    });
    expect(await listOf(shop, `?branchId=${newId()}`)).toMatchObject({
      count: 0,
      total: "0",
    });
    expect(
      (await shop.owner.as.get(`${shop.path}/expenses/${made.id}`).expect(200))
        .body,
    ).toMatchObject({ id: made.id });
    const events = await opsDb.outboxEvent.findMany({
      where: { aggregateId: made.id, type: "expense.recorded" },
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      branchId: shop.branchId,
      day: today(),
    });
  });

  it("is refused for a day to come, an amount of nothing, or a branch or category that is not the shop's", async () => {
    const shop = await shopWithOwner(app);
    const other = await shopWithOwner(app);
    const [theirs] = await categoriesOf(other);
    const send = async (change: object) =>
      shop.owner.as.post(
        `${shop.path}/expenses`,
        await expenseOf(shop, change),
      );
    expect((await send({ spentOn: daysAgo(-1) })).status).toBe(400);
    expect((await send({ spentOn: daysAgo(800) })).status).toBe(400);
    expect((await send({ amount: "0" })).status).toBe(400);
    expect((await send({ branchId: other.branchId })).status).toBe(404);
    expect((await send({ categoryId: theirs?.id })).status).toBe(404);
    expect((await send({ categoryId: newId() })).status).toBe(404);
    expect(await listOf(shop)).toMatchObject({ count: 0, total: "0" });
  });

  it("keeps before and after when it is changed, and is deleted only with a reason", async () => {
    const shop = await shopWithOwner(app);
    const made = await record(shop);
    const at = `${shop.path}/expenses/${made.id}`;
    // A change says everything again, but not which expense: the address does.
    const fields = Object.fromEntries(
      Object.entries(
        await expenseOf(shop, {
          amount: "30000",
          note: "Rent, with the caretaker's share",
        }),
      ).filter(([key]) => key !== "id"),
    );
    const changed = (await shop.owner.as.put(at, fields).expect(200))
      .body as ExpenseView;
    expect(changed).toMatchObject({
      amount: "30000",
      edited: true,
      note: "Rent, with the caretaker's share",
    });
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "expense.changed", resourceId: made.id },
    });
    expect(audit).toMatchObject({
      after: { amount: "30000", note: "Rent, with the caretaker's share" },
      before: { amount: "25000", note: "Shop rent for November" },
    });

    await shop.owner.as.post(`${at}/delete`, { reason: " " }).expect(400);
    const gone = (
      await shop.owner.as
        .post(`${at}/delete`, { reason: "Entered twice" })
        .expect(200)
    ).body as ExpenseView;
    expect(gone.deleted).toMatchObject({ reason: "Entered twice" });
    // It counts for nothing, stays on record, and cannot be changed any more.
    expect(await listOf(shop)).toMatchObject({ count: 0, total: "0" });
    expect(await listOf(shop, "?deleted=1")).toMatchObject({
      count: 1,
      total: "30000",
    });
    await shop.owner.as.put(at, fields).expect(409);
    // Deleted again, it stays as it was.
    expect(
      (
        (
          await shop.owner.as
            .post(`${at}/delete`, { reason: "Another reason" })
            .expect(200)
        ).body as ExpenseView
      ).deleted,
    ).toMatchObject({ reason: "Entered twice" });
    expect(
      await opsDb.auditEvent.count({
        where: { action: "expense.deleted", resourceId: made.id },
      }),
    ).toBe(1);
  });

  it("holds a photo only its own people can open", async () => {
    const shop = await shopWithOwner(app);
    const made = await record(shop);
    const at = `${shop.path}/expenses/${made.id}/photo`;
    const photo = await sharp({
      create: {
        background: { b: 40, g: 120, r: 200 },
        channels: 3,
        height: 2400,
        width: 1800,
      },
    })
      .jpeg()
      .toBuffer();
    await shop.owner.as.get(at).expect(404);
    await shop.owner.as.upload(at, Buffer.from("not a picture")).expect(422);
    expect(
      ((await shop.owner.as.upload(at, photo).expect(200)).body as ExpenseView)
        .hasPhoto,
    ).toBe(true);
    const served = await shop.owner.as.get(at).expect(200);
    expect(served.headers["content-type"]).toBe("image/webp");
    expect(served.headers["cache-control"]).toBe("no-store");
    const kept = await sharp(served.body as Buffer).metadata();
    expect(kept.format).toBe("webp");
    expect(Math.max(kept.width, kept.height)).toBeLessThanOrEqual(1600);

    const cashier = await shop.join("CASHIER");
    await cashier.as.get(at).expect(403);
    const other = await shopWithOwner(app);
    await other.owner.as.get(at).expect(404);
    await other.owner.as
      .get(`${other.path}/expenses/${made.id}/photo`)
      .expect(404);

    expect(
      (
        (await shop.owner.as.post(`${at}/remove`).expect(200))
          .body as ExpenseView
      ).hasPhoto,
    ).toBe(false);
    await shop.owner.as.get(at).expect(404);
  });
});

describe("who may record expenses", () => {
  it("is a manager or the owner, for their own branches of their own approved business", async () => {
    const shop = await shopWithOwner(app);
    const second = (
      await shop.owner.as
        .post(`${shop.path}/branches`, { location: "Kaneshie", name: "Second" })
        .expect(201)
    ).body as { id: string };
    await record(shop);
    const there = await record(shop, { amount: "9000", branchId: second.id });

    const cashier = await shop.join("CASHIER");
    await cashier.as.get(`${shop.path}/expenses`).expect(403);
    await cashier.as.get(`${shop.path}/expense-categories`).expect(403);
    await cashier.as
      .post(`${shop.path}/expenses`, await expenseOf(shop))
      .expect(403);

    // A manager of one branch records and sees only that branch's.
    const manager = await shop.join("MANAGER", { branchIds: [second.id] });
    await manager.as
      .post(`${shop.path}/expenses`, await expenseOf(shop))
      .expect(403);
    await manager.as
      .post(
        `${shop.path}/expenses`,
        await expenseOf(shop, { branchId: second.id }),
      )
      .expect(201);
    expect(await listOf(shop, "", manager.as)).toMatchObject({
      count: 2,
      total: "34000",
    });
    expect(await listOf(shop)).toMatchObject({ count: 3, total: "59000" });
    const first = (await listOf(shop, `?branchId=${shop.branchId}`))
      .expenses[0];
    await manager.as
      .get(`${shop.path}/expenses/${first?.id ?? ""}`)
      .expect(404);
    await manager.as
      .post(`${shop.path}/expenses/${first?.id ?? ""}/delete`, {
        reason: "Not mine to delete",
      })
      .expect(404);
    await manager.as.get(`${shop.path}/expenses/${there.id}`).expect(200);
    // Recording under the id of another branch's expense shows nothing of it.
    const taken = await manager.as.post(
      `${shop.path}/expenses`,
      await expenseOf(shop, { branchId: second.id, id: first?.id }),
    );
    expect(taken.status).toBe(404);
    expect(JSON.stringify(taken.body)).not.toContain("Shop rent");
    await manager.as
      .get(`${shop.path}/expenses?after=${first?.id ?? ""}`)
      .expect(200);

    const other = await shopWithOwner(app);
    await other.owner.as.get(`${shop.path}/expenses`).expect(404);
    await other.owner.as.get(`${other.path}/expenses/${there.id}`).expect(404);

    // A suspended business reads its expenses and records none.
    const suspended = await shopWithOwner(app, { status: "SUSPENDED" });
    expect(await listOf(suspended)).toMatchObject({ count: 0 });
    expect(
      code(
        await suspended.owner.as
          .post(`${suspended.path}/expenses`, await expenseOf(suspended))
          .expect(403),
      ),
    ).toBe("BUSINESS_SUSPENDED");
  });
});

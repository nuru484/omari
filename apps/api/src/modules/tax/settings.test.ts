import { DEFAULT_TAX, newId, type TaxSettingsView } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { shopWithOwner, type TestShop } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Tax settings (design 7.23, build plan 7.2): off until the owner of a
 * business with a TIN turns it on; rules that are named, rated and dated,
 * and never edited; categories products are taxed under.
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

const TIN = "C0012345679";
const day = (offset = 0) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const read = async (shop: TestShop) =>
  (await shop.owner.as.get(`${shop.path}/tax`).expect(200))
    .body as TaxSettingsView;
const turnOn = async (shop: TestShop, inclusive = true) =>
  (
    await shop.owner.as
      .put(`${shop.path}/tax`, { enabled: true, inclusive, tin: TIN })
      .expect(200)
  ).body as TaxSettingsView;
const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

describe("tax settings", () => {
  it("are off until the owner gives a TIN, and start from the cited defaults", async () => {
    const shop = await shopWithOwner(app);
    expect(await read(shop)).toEqual({
      categories: [],
      defaultsSource: DEFAULT_TAX.source,
      enabled: false,
      inclusive: true,
      tin: null,
    });
    await shop.owner.as
      .put(`${shop.path}/tax`, { enabled: true, inclusive: true, tin: null })
      .expect(400);
    await shop.owner.as
      .put(`${shop.path}/tax`, { enabled: true, inclusive: true, tin: "12345" })
      .expect(400);

    const on = await turnOn(shop);
    expect(on).toMatchObject({ enabled: true, inclusive: true, tin: TIN });
    expect(on.categories.map((category) => category.name)).toEqual([
      "Standard",
      "Exempt",
    ]);
    const [standard, exempt] = on.categories;
    expect(standard).toMatchObject({ isDefault: true, products: 0 });
    expect(
      standard?.rules.map((rule) => [
        rule.name,
        rule.rateBp,
        rule.effectiveFrom,
        rule.effectiveTo,
        rule.state,
      ]),
    ).toEqual(
      DEFAULT_TAX.rules.map((rule) => [
        rule.name,
        rule.rateBp,
        DEFAULT_TAX.effectiveFrom,
        null,
        "IN_FORCE",
      ]),
    );
    expect(exempt).toMatchObject({ isDefault: false, rules: [] });

    // Off and on again: nothing is made twice, and the rules are kept.
    await shop.owner.as
      .put(`${shop.path}/tax`, { enabled: false, inclusive: false, tin: TIN })
      .expect(200);
    const again = await turnOn(shop, false);
    expect(again.inclusive).toBe(false);
    expect(again.categories).toHaveLength(2);
    expect(again.categories[0]?.rules).toHaveLength(3);
    const audit = await opsDb.auditEvent.findMany({
      orderBy: { id: "asc" },
      where: { action: "tax.settings_changed", businessId: shop.businessId },
    });
    expect(audit).toHaveLength(3);
    expect(audit[0]).toMatchObject({
      after: { enabled: true, inclusive: true, tin: TIN },
      before: { enabled: false, inclusive: true, tin: null },
    });
  });

  it("hold rules that are added, ended and taken away before their day, and never edited", async () => {
    const shop = await shopWithOwner(app);
    const [standard] = (await turnOn(shop)).categories;
    const rules = `${shop.path}/tax/rules`;
    const vat = standard?.rules.find((rule) => rule.name === "VAT");
    const rule = {
      categoryId: standard?.id ?? "",
      effectiveFrom: day(30),
      id: newId(),
      name: "VAT",
      rateBp: 1750,
    };
    await shop.owner.as.post(rules, rule).expect(201);
    // Sent twice it is one rule.
    await shop.owner.as.post(rules, rule).expect(201);
    await shop.owner.as
      .post(rules, { ...rule, id: newId(), rateBp: 0 })
      .expect(400);
    await shop.owner.as
      .post(rules, { ...rule, categoryId: newId(), id: newId() })
      .expect(404);

    // The old rate runs to the day before the new one starts.
    await shop.owner.as
      .post(`${rules}/${vat?.id ?? ""}/end`, { effectiveTo: day(29) })
      .expect(200);
    await shop.owner.as
      .post(`${rules}/${vat?.id ?? ""}/end`, { effectiveTo: "2025-12-31" })
      .expect(400);
    const view = (await read(shop)).categories[0];
    expect(
      view?.rules
        .filter((one) => one.name === "VAT")
        .map((one) => [
          one.rateBp,
          one.effectiveFrom,
          one.effectiveTo,
          one.state,
        ]),
    ).toEqual([
      [1750, day(30), null, "TO_COME"],
      [1500, DEFAULT_TAX.effectiveFrom, day(29), "IN_FORCE"],
    ]);

    // A last day set by mistake is taken away again while it has not passed;
    // a rule that has ended stays ended.
    const nhil = standard?.rules.find((one) => one.name === "NHIL");
    await shop.owner.as
      .post(`${rules}/${nhil?.id ?? ""}/end`, { effectiveTo: day(10) })
      .expect(200);
    await shop.owner.as
      .post(`${rules}/${nhil?.id ?? ""}/end`, { effectiveTo: null })
      .expect(200);
    const levy = standard?.rules.find((one) => one.name === "GETFund Levy");
    await shop.owner.as
      .post(`${rules}/${levy?.id ?? ""}/end`, { effectiveTo: day(-1) })
      .expect(200);
    expect(
      code(
        await shop.owner.as
          .post(`${rules}/${levy?.id ?? ""}/end`, { effectiveTo: null })
          .expect(409),
      ),
    ).toBe("CONFLICT");
    expect(
      (await read(shop)).categories[0]?.rules
        .filter((one) => one.name !== "VAT")
        .map((one) => [one.name, one.effectiveTo, one.state]),
    ).toEqual([
      ["GETFund Levy", day(-1), "ENDED"],
      ["NHIL", null, "IN_FORCE"],
    ]);

    // One still to come can be taken away; one that has been in force cannot.
    await shop.owner.as.post(`${rules}/${rule.id}/remove`).expect(204);
    expect(
      code(
        await shop.owner.as
          .post(`${rules}/${vat?.id ?? ""}/remove`)
          .expect(409),
      ),
    ).toBe("CONFLICT");
    await shop.owner.as.post(`${rules}/${newId()}/remove`).expect(404);
    expect((await read(shop)).categories[0]?.rules).toHaveLength(3);
  });

  it("name the categories products are taxed under, and put a product under one", async () => {
    const shop = await shopWithOwner(app);
    const on = await turnOn(shop);
    const exempt = on.categories.find((category) => !category.isDefault);
    const categories = `${shop.path}/tax/categories`;
    const id = newId();
    await shop.owner.as
      .post(categories, { id, name: "Zero rated" })
      .expect(201);
    await shop.owner.as
      .post(categories, { id, name: "Zero rated" })
      .expect(201);
    expect(
      code(
        await shop.owner.as
          .post(categories, { id: newId(), name: "zero RATED" })
          .expect(409),
      ),
    ).toBe("NAME_TAKEN");
    await shop.owner.as
      .put(`${categories}/${id}`, { name: "Exports" })
      .expect(200);
    await shop.owner.as
      .put(`${categories}/${newId()}`, { name: "Nothing" })
      .expect(404);

    const productId = newId();
    await withTenant(shop.businessId, (tx) =>
      tx.product.create({
        data: { businessId: shop.businessId, id: productId, name: "Bread" },
      }),
    );
    const product = `${shop.path}/products/${productId}/tax-category`;
    await shop.owner.as
      .put(product, { categoryId: exempt?.id ?? "" })
      .expect(204);
    expect(
      (await read(shop)).categories.map((category) => [
        category.name,
        category.products,
      ]),
    ).toEqual([
      ["Standard", 0],
      ["Exempt", 1],
      ["Exports", 0],
    ]);
    expect((await shop.owner.as.get(product).expect(200)).body).toEqual({
      categoryId: exempt?.id,
    });
    await shop.owner.as.put(product, { categoryId: null }).expect(204);
    expect((await read(shop)).categories[1]?.products).toBe(0);
    await shop.owner.as.put(product, { categoryId: newId() }).expect(404);
    await shop.owner.as
      .put(`${shop.path}/products/${newId()}/tax-category`, {
        categoryId: exempt?.id ?? "",
      })
      .expect(404);
  });

  it("are the owner's alone, in their own business", async () => {
    const shop = await shopWithOwner(app);
    await turnOn(shop);
    const manager = await shop.join("MANAGER");
    await manager.as.get(`${shop.path}/tax`).expect(403);
    await manager.as
      .put(`${shop.path}/tax`, { enabled: false, inclusive: true, tin: TIN })
      .expect(403);
    const other = await shopWithOwner(app);
    await other.owner.as.get(`${shop.path}/tax`).expect(404);
    await other.owner.as
      .put(`${shop.path}/tax`, { enabled: false, inclusive: true, tin: TIN })
      .expect(404);
    expect((await read(shop)).enabled).toBe(true);
    expect((await read(other)).categories).toEqual([]);
  });
});

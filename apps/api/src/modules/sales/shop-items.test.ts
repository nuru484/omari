import { newId } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { createDemoShop } from "../../dev/demo-shop";
import { appDb, opsDb, withTenant } from "../../platform/db";
import {
  basketView,
  hasShopItems,
  priceShopBasket,
  shopItems,
} from "./shop-items.usecase";

/*
 * What a customer finds at a shop's QR, read from the use case itself; how
 * it is asked for and paid is in payments/shop-code.test.ts.
 */
afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

/** A shop with one Milo at GHS 45.00 and nothing else, and what is added. */
async function shopWith(names: readonly string[]) {
  const shop = await createDemoShop(opsDb);
  const { businessId } = shop;
  const units = new Map<string, string>();
  await withTenant(businessId, async (tx) => {
    for (const [at, name] of names.entries()) {
      const [productId, variantId, unitId] = [newId(), newId(), newId()];
      await tx.product.create({ data: { businessId, id: productId, name } });
      await tx.variant.create({
        data: { businessId, id: variantId, productId },
      });
      await tx.sellingUnit.create({
        data: {
          barcode: `60010${String(at).padStart(8, "0")}`,
          businessId,
          factor: 1000n,
          id: unitId,
          name: "piece",
          price: 1000n,
          variantId,
        },
      });
      units.set(name, unitId);
    }
  });
  const find = (search?: string) =>
    withTenant(businessId, async (tx) =>
      (await shopItems(tx, shop, search)).items.map((item) => item.name),
    );
  return { find, shop, units };
}

describe("finding a product", () => {
  it("needs every word that was typed, wherever each one is", async () => {
    const { find } = await shopWith([
      "Red leather shoe",
      "Red plastic bucket",
      "Leather belt",
    ]);
    expect(await find("leather red")).toEqual(["Red leather shoe"]);
    expect(await find("red")).toEqual([
      "Red leather shoe",
      "Red plastic bucket",
    ]);
    expect(await find("!!")).toEqual([]);
  });

  it("offers near spellings only when nothing has the word itself", async () => {
    const { find } = await shopWith(["Detergent powder", "Deterrent spray"]);
    expect(await find("detergent")).toEqual(["Detergent powder"]);
    expect(await find("detergnt")).toContain("Detergent powder");
  });

  it("answers to a whole barcode", async () => {
    const { find } = await shopWith(["Red shoe", "Blue shoe"]);
    expect(await find("6001000000001")).toEqual(["Blue shoe"]);
  });
});

describe("what it costs", () => {
  it("is the branch's own price, with any tax put on top said apart", async () => {
    const { shop, units } = await shopWith(["Red shoe"]);
    const { branchId, businessId } = shop;
    const unitId = units.get("Red shoe") ?? "";
    const priced = () =>
      withTenant(businessId, async (tx) =>
        basketView(await priceShopBasket(tx, shop, [{ count: 3, unitId }])),
      );
    expect(await priced()).toEqual({
      lines: [{ count: 3, name: "Red shoe", total: "3000", unitId }],
      taxAdded: "0",
      total: "3000",
    });
    await withTenant(businessId, (tx) =>
      tx.branchPriceOverride.create({
        data: { branchId, businessId, price: 1200n, sellingUnitId: unitId },
      }),
    );
    expect((await priced()).total).toBe("3600");
    const [item] = await withTenant(
      businessId,
      async (tx) => (await shopItems(tx, shop, "red shoe")).items,
    );
    expect(item?.price).toBe("1200");
  });

  it("shows nothing that has left the list", async () => {
    const { shop } = await shopWith([]);
    const { businessId } = shop;
    const any = () => withTenant(businessId, (tx) => hasShopItems(tx, shop));
    expect(await any()).toBe(true);
    await withTenant(businessId, (tx) =>
      tx.product.updateMany({
        data: { status: "ARCHIVED" },
        where: { businessId },
      }),
    );
    expect(await any()).toBe(false);
  });
});

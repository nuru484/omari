import { describe, expect, it } from "vitest";

import { zProductInput } from "./catalogue";
import { BUSINESS_CATEGORIES } from "./onboarding";
import {
  isStarterFor,
  STARTER_PRODUCTS,
  starterCategories,
  starterPrice,
  starterReady,
} from "./starter-products";

describe("the ready-made list of products", () => {
  it("names each product once, whatever its case", () => {
    const names = STARTER_PRODUCTS.map(({ name }) => name.toLowerCase());
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
    expect(names.length).toBeGreaterThan(400);
  });

  it("holds only what the product form would take", () => {
    for (const { baseUnit, expires, kind, name, pack } of STARTER_PRODUCTS)
      expect(
        zProductInput.safeParse({
          categoryId: null,
          kind,
          name,
          tracksBatches: expires && kind === "STOCKED",
          variants: [
            {
              baseUnit,
              name: null,
              units: [
                { barcode: null, factor: "1000", name: baseUnit, price: "100" },
                ...(pack
                  ? [
                      {
                        barcode: null,
                        factor: String(pack.holds * 1000),
                        name: pack.name,
                        price: "100",
                      },
                    ]
                  : []),
              ],
            },
          ],
        }).success,
        name,
      ).toBe(true);
  });

  it("puts a business's own categories first, and leaves none out", () => {
    for (const business of BUSINESS_CATEGORIES) {
      const order = starterCategories(business);
      expect(isStarterFor(order[0] ?? "", business)).toBe(true);
      expect(new Set(order).size).toBe(order.length);
      expect(new Set(STARTER_PRODUCTS.map(({ category }) => category))).toEqual(
        new Set(order),
      );
    }
  });
});

describe("choosing from the list", () => {
  it("reads a price as typed, and never nothing", () => {
    expect(starterPrice("1,250.5")).toBe("125050");
    expect(starterPrice(" 4 ")).toBe("400");
    for (const text of ["", "0", "-3", "abc", "1.234"])
      expect(starterPrice(text), text).toBeNull();
  });

  it("adds only what has a price, and holds back one whose pack price is wrong", () => {
    const one = { packPrice: "", price: "4", tracksBatches: false };
    expect(
      starterReady(
        new Map([
          ["Milo", one],
          ["No price", { ...one, price: "" }],
          ["Bad pack", { ...one, packPrice: "x" }],
          ["Water", { ...one, packPrice: "12" }],
        ]),
      ),
    ).toEqual([
      { name: "Milo", price: "400", tracksBatches: false },
      { name: "Water", packPrice: "1200", price: "400", tracksBatches: false },
    ]);
  });
});

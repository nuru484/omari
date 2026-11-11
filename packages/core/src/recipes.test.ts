import { describe, expect, it } from "vitest";

import { componentLine, recipeCost, zRecipeInput } from "./recipes";

const id = (n: number) =>
  `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;

describe("what a recipe costs to make", () => {
  it("is the sum of its ingredients at what each costs", () => {
    // 0.25 kg of rice at GHS 20.00 a kg, and one piece of chicken at GHS 15.00.
    expect(
      recipeCost([
        { quantity: 250n, unitCost: 2_000_000n },
        { quantity: 1000n, unitCost: 1_500_000n },
      ]),
    ).toBe(2_000_000n);
  });

  it("leaves out an ingredient with no cost, and is unknown when none has one", () => {
    expect(
      recipeCost([
        { quantity: 250n, unitCost: null },
        { quantity: 1000n, unitCost: 1_500_000n },
      ]),
    ).toBe(1_500_000n);
    expect(recipeCost([{ quantity: 250n, unitCost: null }])).toBeNull();
    expect(recipeCost([])).toBeNull();
  });
});

describe("a recipe as sent", () => {
  const rice = { quantity: "250", variantId: id(1) };
  it("takes each ingredient once, with a quantity", () => {
    expect(
      zRecipeInput.safeParse({
        components: [rice, { quantity: "1000", variantId: id(2) }],
      }).success,
    ).toBe(true);
    // An empty recipe is allowed: the item then uses nothing up.
    expect(zRecipeInput.safeParse({ components: [] }).success).toBe(true);
    expect(zRecipeInput.safeParse({ components: [rice, rice] }).success).toBe(
      false,
    );
    expect(
      zRecipeInput.safeParse({ components: [{ ...rice, quantity: "0" }] })
        .success,
    ).toBe(false);
  });

  it("reads as a line", () => {
    expect(
      componentLine({
        baseUnit: "kg",
        product: "Rice",
        quantity: "250",
        variant: "Perfumed",
      }),
    ).toBe("0.25 kg Rice, Perfumed");
  });
});

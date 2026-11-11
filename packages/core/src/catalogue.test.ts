import { describe, expect, it } from "vitest";

import { unitExample, zBarcode, zProductInput } from "./catalogue";

const unit = (change: object = {}) => ({
  barcode: null,
  factor: "1000",
  name: "piece",
  price: "450",
  ...change,
});
const variant = (change: object = {}) => ({
  baseUnit: "piece",
  name: null,
  units: [unit()],
  ...change,
});
const product = (change: object = {}) => ({
  categoryId: null,
  kind: "STOCKED",
  name: "Milo 400g",
  tracksBatches: false,
  variants: [variant()],
  ...change,
});
const problems = (input: object) => {
  const parsed = zProductInput.safeParse(input);
  return parsed.success
    ? []
    : parsed.error.issues.map((issue) => issue.message);
};

describe("zProductInput", () => {
  it("accepts a simple product, tidies its names, and reads amounts exactly", () => {
    const parsed = zProductInput.parse(
      product({
        name: "  Milo   400g ",
        variants: [
          variant({
            units: [
              unit({ barcode: " 6001068627301 " }),
              unit({ factor: "24000", name: "Carton", price: "10000" }),
              unit({ factor: "500", name: "half" }),
            ],
          }),
        ],
      }),
    );
    expect(parsed.name).toBe("Milo 400g");
    expect(parsed.variants[0]?.units.map((sold) => sold.factor)).toEqual([
      1000n,
      24000n,
      500n,
    ]);
    expect(parsed.variants[0]?.units[0]?.barcode).toBe("6001068627301");
    expect(parsed.variants[0]?.units[1]?.price).toBe(10000n);
  });

  it.each([
    ["no name", product({ name: "  " })],
    ["no variants", product({ variants: [] })],
    [
      "a variant with nothing to sell it as",
      product({ variants: [variant({ units: [] })] }),
    ],
    [
      "a unit that holds nothing",
      product({ variants: [variant({ units: [unit({ factor: "0" })] })] }),
    ],
    [
      "a price below zero",
      product({ variants: [variant({ units: [unit({ price: "-1" })] })] }),
    ],
    [
      "a typed price",
      product({ variants: [variant({ units: [unit({ price: "4.50" })] })] }),
    ],
    ["a kind there is not", product({ kind: "BUNDLE" })],
    [
      "batches on what is made to order",
      product({ kind: "RECIPE", tracksBatches: true }),
    ],
    ["a key nobody asked for", product({ cost: "100" })],
  ])("refuses %s", (_what, input) => {
    expect(problems(input)).not.toEqual([]);
  });

  it("wants each of several variants named, and named differently", () => {
    expect(
      problems(product({ variants: [variant(), variant({ name: "Large" })] })),
    ).toEqual(["Name each variant when there is more than one"]);
    expect(
      problems(
        product({
          variants: [variant({ name: "Large" }), variant({ name: "large" })],
        }),
      ),
    ).toEqual(["Two variants have the same name"]);
    expect(
      problems(
        product({
          variants: [variant({ name: "Small" }), variant({ name: "Large" })],
        }),
      ),
    ).toEqual([]);
  });

  it("refuses two units of one name, a barcode used twice, and batches on what is not counted", () => {
    expect(
      problems(
        product({
          variants: [variant({ units: [unit(), unit({ name: "Piece" })] })],
        }),
      ),
    ).toEqual(["Two units have the same name"]);
    expect(
      problems(
        product({
          variants: [
            variant({ name: "Small", units: [unit({ barcode: "12345678" })] }),
            variant({ name: "Large", units: [unit({ barcode: "12345678" })] }),
          ],
        }),
      ),
    ).toEqual(["A barcode is used twice"]);
    expect(
      problems(product({ kind: "UNTRACKED", tracksBatches: true })),
    ).toEqual(["Only counted stock has batches"]);
  });
});

describe("zBarcode", () => {
  it.each(["6001068627301", "012345678905", "SHOP-0042", "A.1-b"])(
    "accepts %s",
    (code) => {
      expect(zBarcode.safeParse(code).success).toBe(true);
    },
  );
  it.each(["123", "has space", "x".repeat(33), "naïve-code", ""])(
    "refuses %s",
    (code) => {
      expect(zBarcode.safeParse(code).success).toBe(false);
    },
  );
});

describe("unitExample", () => {
  it("explains a unit beside the base unit, and says nothing of the base unit itself", () => {
    expect(unitExample({ factor: "24000", name: "carton" }, "piece")).toBe(
      "1 carton = 24 piece",
    );
    expect(unitExample({ factor: "500", name: "half bag" }, "bag")).toBe(
      "1 half bag = 0.5 bag",
    );
    expect(unitExample({ factor: "1000", name: "Piece" }, "piece")).toBeNull();
    expect(unitExample({ factor: "1000", name: "sachet" }, "piece")).toBe(
      "1 sachet = 1 piece",
    );
  });
});

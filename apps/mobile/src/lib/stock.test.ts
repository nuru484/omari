import { describe, expect, it } from "vitest";

import {
  comesTo,
  lineProblems,
  type ReceiptLineDraft,
  stockLine,
} from "./stock";

const line = (change: Partial<ReceiptLineDraft> = {}): ReceiptLineDraft => ({
  baseUnit: "piece",
  cost: "",
  count: "3",
  id: "l",
  name: "Milo",
  unit: { factor: "24000", id: "u", name: "carton" },
  ...change,
});

describe("a receipt line as typed", () => {
  it("reads with a count, with or without a cost", () => {
    expect(lineProblems(line())).toEqual({});
    expect(lineProblems(line({ cost: "1,000.50" }))).toEqual({});
  });

  it("says what is wrong", () => {
    expect(Object.keys(lineProblems(line({ count: "" })))).toEqual(["count"]);
    expect(Object.keys(lineProblems(line({ count: "0" })))).toEqual(["count"]);
    expect(Object.keys(lineProblems(line({ cost: "ten" })))).toEqual(["cost"]);
    expect(
      Object.keys(lineProblems(line({ cost: "-1", count: "x" }))).sort(),
    ).toEqual(["cost", "count"]);
  });

  it("says how many base units it comes to", () => {
    expect(comesTo(line())).toBe("72 piece");
    expect(
      comesTo(
        line({ count: "2", unit: { factor: "500", id: "u", name: "half" } }),
      ),
    ).toBe("1 piece");
    expect(comesTo(line({ count: "abc" }))).toBeNull();
  });
});

describe("stockLine", () => {
  const row = {
    baseUnit: "kg",
    low: true,
    onHand: "2500",
    product: "Rice",
    productId: "p",
    reorderAt: null,
    variant: null,
    variantId: "v",
  };
  it("says what is on hand, and the level it is low at when there is one", () => {
    expect(stockLine(row)).toBe("2.5 kg on hand");
    expect(stockLine({ ...row, reorderAt: "5000" })).toBe(
      "2.5 kg on hand, low at 5 kg",
    );
  });
});

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Cost, Money, Quantity } from "./amounts";
import {
  averageAfterReceipt,
  costPerBaseUnit,
  isLow,
  quantityWords,
  toBaseQuantity,
  zAdjustmentInput,
  zReceiptInput,
} from "./stock";

const q = Quantity.parse;
const c = Cost.parse;
const ID = "01900000-0000-7000-8000-000000000001";
const ID2 = "01900000-0000-7000-8000-000000000002";

describe("averageAfterReceipt", () => {
  it("weights what was there with what arrived", () => {
    // 10 at 4.00 and 30 at 6.00 is 40 at 5.50.
    expect(
      averageAfterReceipt(
        { averageCost: c("4"), onHand: q("10") },
        { cost: c("6"), quantity: q("30") },
      ),
    ).toBe(c("5.5"));
  });

  it("takes the cost of what arrived when there was nothing, less than nothing, or no average", () => {
    for (const position of [
      { averageCost: c("4"), onHand: q("0") },
      { averageCost: c("4"), onHand: Quantity.of(-5000n) },
      { averageCost: null, onHand: q("10") },
    ])
      expect(
        averageAfterReceipt(position, { cost: c("7.25"), quantity: q("3") }),
      ).toBe(c("7.25"));
  });

  it("leaves the average alone when the cost is not known", () => {
    const received = { cost: null, quantity: q("3") };
    expect(
      averageAfterReceipt({ averageCost: c("4"), onHand: q("10") }, received),
    ).toBe(c("4"));
    expect(
      averageAfterReceipt({ averageCost: null, onHand: q("10") }, received),
    ).toBeNull();
  });

  it("always lands between the old average and the new cost", () => {
    const amount = fc.bigInt({ max: 10n ** 9n, min: 1n });
    fc.assert(
      fc.property(amount, amount, amount, amount, (onHand, avg, qty, cost) => {
        const after = averageAfterReceipt(
          { averageCost: Cost.of(avg), onHand: Quantity.of(onHand) },
          { cost: Cost.of(cost), quantity: Quantity.of(qty) },
        );
        const [low, high] = avg < cost ? [avg, cost] : [cost, avg];
        return after !== null && after >= low && after <= high;
      }),
    );
  });
});

describe("units of a receipt", () => {
  it("turns a count of a selling unit into base units, and its cost into cost a base unit", () => {
    expect(toBaseQuantity(q("3"), q("24"))).toBe(q("72"));
    expect(toBaseQuantity(q("2"), q("0.5"))).toBe(q("1"));
    expect(costPerBaseUnit(Money.parse("100"), q("24"))).toBe(c("4.16667"));
    expect(costPerBaseUnit(Money.parse("9.50"), q("1"))).toBe(c("9.5"));
    expect(costPerBaseUnit(Money.parse("5"), q("0.5"))).toBe(c("10"));
  });
});

describe("isLow", () => {
  it("is at or under the reorder level, and never without one", () => {
    expect(isLow(5000n, 5000n)).toBe(true);
    expect(isLow(-1n, 0n)).toBe(true);
    expect(isLow(5001n, 5000n)).toBe(false);
    expect(isLow(0n, null)).toBe(false);
  });
});

describe("what a receipt and an adjustment must say", () => {
  const line = { cost: "10000", count: "3000", id: ID, unitId: ID };
  const receipt = {
    branchId: ID,
    id: ID,
    lines: [line],
    note: null,
    supplier: "  Kwame   Wholesale ",
  };
  const adjustment = {
    branchId: ID,
    id: ID,
    note: null,
    quantity: "-2000",
    reason: "DAMAGE",
    variantId: ID,
  };

  it("reads a receipt, tidying its words", () => {
    const read = zReceiptInput.parse(receipt);
    expect(read.supplier).toBe("Kwame Wholesale");
    expect(read.lines[0]).toMatchObject({ cost: 10000n, count: 3000n });
  });

  it.each([
    { ...receipt, lines: [] },
    { ...receipt, lines: [{ ...line, count: "0" }] },
    { ...receipt, lines: [{ ...line, cost: "-1" }] },
    { ...receipt, lines: [line, line] },
    { ...receipt, supplier: "x".repeat(121) },
  ])("refuses a receipt that cannot be: %#", (input) => {
    expect(zReceiptInput.safeParse(input).success).toBe(false);
  });

  it("accepts a cost that is not known, and a second line with its own id", () => {
    expect(
      zReceiptInput.safeParse({
        ...receipt,
        lines: [
          { ...line, cost: null },
          { ...line, id: ID2 },
        ],
      }).success,
    ).toBe(true);
  });

  it("needs an adjustment to change something, and to say why when the reason is another", () => {
    expect(zAdjustmentInput.parse(adjustment).quantity).toBe(-2000n);
    expect(
      zAdjustmentInput.safeParse({ ...adjustment, quantity: "0" }).success,
    ).toBe(false);
    expect(
      zAdjustmentInput.safeParse({ ...adjustment, reason: "OTHER" }).success,
    ).toBe(false);
    expect(
      zAdjustmentInput.safeParse({
        ...adjustment,
        note: "Given to the church harvest",
        reason: "OTHER",
      }).success,
    ).toBe(true);
    expect(
      zAdjustmentInput.safeParse({ ...adjustment, reason: "GIFT" }).success,
    ).toBe(false);
  });
});

describe("quantityWords", () => {
  it("says a quantity beside what it is counted in", () => {
    expect(quantityWords("36000", "piece")).toBe("36 piece");
    expect(quantityWords("2500", "kg")).toBe("2.5 kg");
    expect(quantityWords("-3000", "piece")).toBe("-3 piece");
  });
});

import { describe, expect, it } from "vitest";

import {
  stocktakeDifference,
  stocktakeFound,
  stocktakeWorth,
  zStocktakeCounts,
} from "./stock";

const id = (n: number) =>
  `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const line = (variance: string, value: null | string) => ({
  baseUnit: "piece",
  figures: { book: "20000", value, variance },
});

describe("a count against the book, in words", () => {
  it("says short, over or matching, and what it is worth", () => {
    expect(stocktakeDifference(line("-2000", "-600"))).toBe("2 piece short");
    expect(stocktakeWorth(line("-2000", "-600"))).toBe("GHS 6.00");
    expect(stocktakeDifference(line("500", "150"))).toBe("0.5 piece over");
    expect(stocktakeDifference(line("0", "0"))).toBe("Matches the book");
    expect(stocktakeWorth(line("0", "0"))).toBe("");
    // No cost on record: the difference is said, its worth is not.
    expect(stocktakeWorth(line("-1000", null))).toBe("");
    // Whoever counts is never given the figures.
    expect(stocktakeDifference({ baseUnit: "piece" })).toBe("Matches the book");
  });

  it("sums a count up", () => {
    expect(stocktakeFound({ differ: 0, down: "0", matched: 3, up: "0" })).toBe(
      "All 3 counts match the book.",
    );
    expect(
      stocktakeFound({ differ: 1, down: "600", matched: 1, up: "0" }),
    ).toBe(
      "1 count differs from the book, at cost GHS 6.00 short. 1 count matches.",
    );
    expect(
      stocktakeFound({ differ: 4, down: "2500", matched: 3, up: "1953800" }),
    ).toBe(
      "4 counts differ from the book, at cost GHS 25.00 short and GHS 19,538.00 over. 3 counts match.",
    );
    expect(stocktakeFound({ differ: 2, down: "0", matched: 0, up: "0" })).toBe(
      "2 counts differ from the book. 0 counts match.",
    );
  });
});

describe("counts sent by a phone", () => {
  const count = (variant: number, batchId: null | string = null) => ({
    batchId,
    counted: "3000",
    countedAt: "2026-11-11T09:00:00.000Z",
    variantId: id(variant),
  });
  it("takes one count an item, or one a batch", () => {
    expect(
      zStocktakeCounts.safeParse({
        counts: [count(1), count(2), count(3, id(7)), count(3, id(8))],
      }).success,
    ).toBe(true);
    expect(
      zStocktakeCounts.safeParse({ counts: [count(1), count(1)] }).success,
    ).toBe(false);
    expect(zStocktakeCounts.safeParse({ counts: [] }).success).toBe(false);
    expect(
      zStocktakeCounts.safeParse({
        counts: [{ ...count(1), counted: "-1" }],
      }).success,
    ).toBe(false);
  });
});

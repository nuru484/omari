import { describe, expect, it } from "vitest";

import { measuresOf, share } from "./pilot";

describe("share", () => {
  it("is to one decimal, and never rounded up to a target it did not reach", () => {
    expect(share(98, 100)).toBe("98%");
    expect(share(979, 1000)).toBe("97.9%");
    // 97.99% is not 98%.
    expect(share(9799, 10_000)).toBe("97.9%");
    expect(share(1, 3)).toBe("33.3%");
    expect(share(0, 5)).toBe("0%");
  });
});

describe("a week's measures", () => {
  const week = {
    payments: { approved: 100, withinFiveMinutes: 98 },
    sms: { accepted: 0, delivered: 0 },
    stock: { counted: 1000, matched: 899 },
    unmatched: { duplicates: 0, orphans: 2 },
    usage: { sellingFiveDays: 7 },
    weekStart: "2026-12-21",
  };
  it("say which reached their target, and leave out what there was nothing to measure", () => {
    expect(measuresOf(week, 10).map(({ met, value }) => [value, met])).toEqual([
      ["98%", true],
      ["2", false],
      ["0", true],
      ["89.9%", false],
      ["70%", true],
      ["None", null],
    ]);
  });
});

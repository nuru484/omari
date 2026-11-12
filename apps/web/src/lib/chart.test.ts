import { describe, expect, it } from "vitest";

import { axisTop, change, columns, compactCedis } from "./chart";

describe("columns", () => {
  it("gives every day of a short period a column, with nothing for a day nothing was sold", () => {
    const made = columns(
      [
        { day: "2026-11-10", values: [300, 200] },
        { day: "2026-11-12", values: [50, 0] },
      ],
      "2026-11-09",
      "2026-11-12",
    );
    expect(made.map((column) => column.label)).toEqual([
      "9 Nov",
      "10 Nov",
      "11 Nov",
      "12 Nov",
    ]);
    expect(made.map((column) => column.values)).toEqual([
      [0, 0],
      [300, 200],
      [0, 0],
      [50, 0],
    ]);
  });

  it("gathers a longer period into weeks that start on a Monday", () => {
    // 1 October 2026 is a Thursday; 60 days end on 29 November.
    const made = columns(
      [
        { day: "2026-10-01", values: [1] },
        { day: "2026-10-04", values: [2] },
        { day: "2026-10-05", values: [4] },
      ],
      "2026-10-01",
      "2026-11-29",
    );
    expect(made[0]).toEqual({
      key: "2026-09-28",
      label: "Week of 28 Sep",
      values: [3],
    });
    expect(made[1]).toEqual({
      key: "2026-10-05",
      label: "Week of 5 Oct",
      values: [4],
    });
    expect(made).toHaveLength(9);
  });

  it("gathers most of a year into months", () => {
    const made = columns(
      [
        { day: "2026-01-31", values: [1] },
        { day: "2026-02-01", values: [2] },
      ],
      "2026-01-01",
      "2026-11-12",
    );
    expect(made).toHaveLength(11);
    expect(made[0]).toEqual({ key: "2026-01", label: "Jan 2026", values: [1] });
    expect(made[1]?.values).toEqual([2]);
  });
});

describe("axisTop", () => {
  it("rounds up to a figure that reads cleanly", () => {
    expect(axisTop(0)).toBe(1);
    expect(axisTop(87)).toBe(100);
    expect(axisTop(100)).toBe(100);
    expect(axisTop(1_320)).toBe(2_000);
    expect(axisTop(4_198)).toBe(5_000);
    expect(axisTop(131_188)).toBe(200_000);
  });
});

describe("compactCedis", () => {
  it("shortens an amount of pesewas for an axis", () => {
    expect(compactCedis(0)).toBe("0");
    expect(compactCedis(95_000)).toBe("950");
    expect(compactCedis(250_000)).toBe("2.5K");
    expect(compactCedis(20_000_000)).toBe("200K");
    expect(compactCedis(1_500_000_000)).toBe("15M");
  });
});

describe("change", () => {
  it("says how a figure moved against the one before it", () => {
    expect(change(150, 100)).toEqual({ direction: "up", percent: 50 });
    expect(change(75, 100)).toEqual({ direction: "down", percent: 25 });
    expect(change(100, 100)).toEqual({ direction: "same", percent: 0 });
  });

  it("has nothing to compare with when there was nothing before", () => {
    expect(change(100, 0)).toBeNull();
  });
});

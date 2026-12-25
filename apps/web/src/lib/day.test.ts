import { describe, expect, it } from "vitest";

import { dayWord, shiftPeriod, toDate, toDay } from "./day";

describe("days", () => {
  it("goes to a calendar's date and back without moving a day", () => {
    const date = toDate("2026-03-01");
    expect(date && toDay(date)).toBe("2026-03-01");
    expect(toDate("")).toBeUndefined();
    expect(dayWord("2026-12-05")).toBe("5 Dec 2026");
  });

  it("steps a period by its own length, across months", () => {
    expect(
      shiftPeriod({ from: "2026-12-01", to: "2026-12-07" }, -1, "2026-12-25"),
    ).toEqual({ from: "2026-11-24", to: "2026-11-30" });
  });

  it("never steps past the last day allowed", () => {
    expect(
      shiftPeriod({ from: "2026-12-14", to: "2026-12-20" }, 1, "2026-12-25"),
    ).toEqual({ from: "2026-12-21", to: "2026-12-25" });
  });
});

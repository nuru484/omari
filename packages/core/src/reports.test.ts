import { usualAccess } from "./access";
import { describe, expect, it } from "vitest";

import {
  coverageNotes,
  mayOpenReport,
  REPORTS,
  zReportPeriod,
} from "./reports";
import type { MemberRole } from "./onboarding";

describe("a report's period", () => {
  it("is real days, in order, and at most a year", () => {
    const ok = (period: object) => zReportPeriod.safeParse(period).success;
    expect(ok({ from: "2026-11-01", to: "2026-11-30" })).toBe(true);
    expect(ok({ from: "2026-11-11", to: "2026-11-11" })).toBe(true);
    expect(ok({ from: "2025-11-12", to: "2026-11-11" })).toBe(true);
    expect(ok({ from: "2025-11-10", to: "2026-11-11" })).toBe(false);
    expect(ok({ from: "2026-11-30", to: "2026-11-01" })).toBe(false);
    expect(ok({ from: "November", to: "2026-11-01" })).toBe(false);
    expect(ok({ from: "2026-11-01", to: "2026-11-30", extra: 1 })).toBe(false);
  });
});

describe("who may open a report", () => {
  it("is the owner or a manager for all, a cashier for their own day, a stock keeper for stock", () => {
    const open = (role: MemberRole) =>
      REPORTS.filter((name) =>
        mayOpenReport({ permissions: usualAccess(role) }, name),
      );
    expect(open("OWNER")).toEqual([...REPORTS]);
    expect(open("MANAGER")).toEqual([...REPORTS]);
    expect(open("CASHIER")).toEqual(["daily"]);
    expect(open("STOCK_KEEPER")).toEqual(["stock"]);
  });
});

describe("what a profit report says it cannot see", () => {
  it("is nothing when every sale has its products and their cost", () => {
    expect(
      coverageNotes({ costed: "10000", detailed: "10000", sales: "10000" }),
    ).toEqual([]);
    expect(coverageNotes({ costed: "0", detailed: "0", sales: "0" })).toEqual(
      [],
    );
  });

  it("is the share with no cost, and the share with no products named", () => {
    const notes = coverageNotes({
      costed: "6250",
      detailed: "7500",
      sales: "10000",
    });
    expect(notes).toHaveLength(2);
    expect(notes[0]).toContain("62.5%");
    expect(notes[1]).toContain("75%");
  });
});

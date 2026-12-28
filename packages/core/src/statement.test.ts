import { describe, expect, it } from "vitest";

import {
  readStatementNumber,
  statementDaysProblem,
  statementNumber,
  statementPeriods,
} from "./statement";

describe("a statement's number", () => {
  it("is read however it was typed off the paper", () => {
    expect(statementNumber("7K4P92QXM3T0")).toBe("7K4P-92QX-M3T0");
    for (const typed of ["7K4P-92QX-M3T0", " 7k4p 92qx m3to ", "7K4P92QXM3TO"])
      expect(readStatementNumber(typed)).toBe("7K4P92QXM3T0");
    expect(readStatementNumber("lK4P92QXM3TI")).toBe("1K4P92QXM3T1");
  });

  it("is nothing when it cannot be one", () => {
    for (const typed of [
      "",
      "7K4P",
      "7K4P92QXM3T0A",
      "7K4P92QXM3T/",
      "U".repeat(12),
    ])
      expect(readStatementNumber(typed)).toBeNull();
  });
});

describe("the days of a statement", () => {
  it("are one at the least and a year at the most", () => {
    const problem = (from: string, to: string) =>
      statementDaysProblem({ from, to });
    expect(problem("2026-12-28", "2026-12-28")).toBeNull();
    expect(problem("2026-01-01", "2026-12-31")).toBeNull();
    // A leap year, whole.
    expect(problem("2028-01-01", "2028-12-31")).toBeNull();
    expect(problem("2026-01-01", "2027-01-02")).toContain("12 months");
    expect(problem("2026-12-28", "2026-12-27")).toContain("in order");
  });

  it("are offered in stretches that are never too long", () => {
    for (const today of ["2026-12-28", "2028-02-29", "2027-01-01"])
      for (const period of statementPeriods(today)) {
        expect(statementDaysProblem(period)).toBeNull();
        expect(period.to <= today).toBe(true);
      }
    expect(statementPeriods("2027-01-15")[1]).toEqual({
      from: "2026-12-01",
      label: "Last month",
      to: "2026-12-31",
    });
  });
});

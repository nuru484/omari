import { describe, expect, it } from "vitest";

import {
  expenseDayProblem,
  zExpenseDelete,
  zExpenseFilter,
  zExpenseInput,
} from "./expenses";

const id = "01900000-0000-7000-8000-000000000001";

describe("an expense as it is recorded", () => {
  const expense = {
    amount: "25000",
    branchId: id,
    categoryId: id,
    id,
    note: "  Trotro to   Makola ",
    spentOn: "2026-11-10",
  };

  it("has an amount above nothing, a real day, and a tidy note or none", () => {
    expect(zExpenseInput.parse(expense)).toMatchObject({
      amount: 25000n,
      note: "Trotro to Makola",
    });
    expect(zExpenseInput.parse({ ...expense, note: "  " }).note).toBeNull();
    expect(zExpenseInput.parse({ ...expense, note: null }).note).toBeNull();
    for (const bad of [
      { amount: "0" },
      { amount: "-5" },
      { spentOn: "2026-02-30" },
      { spentOn: "10/11/2026" },
      { note: "x".repeat(301) },
      { extra: true },
    ])
      expect(zExpenseInput.safeParse({ ...expense, ...bad }).success).toBe(
        false,
      );
  });

  it("is dated today or before, up to two years back", () => {
    expect(expenseDayProblem("2026-11-11", "2026-11-11")).toBeNull();
    expect(expenseDayProblem("2024-11-11", "2026-11-11")).toBeNull();
    expect(expenseDayProblem("2026-11-12", "2026-11-11")).toMatch(/to come/);
    expect(expenseDayProblem("2024-11-10", "2026-11-11")).toMatch(/two years/);
  });

  it("is deleted only with a reason, and listed by known filters", () => {
    expect(zExpenseDelete.safeParse({ reason: " x " }).success).toBe(false);
    expect(zExpenseDelete.parse({ reason: " Entered twice " }).reason).toBe(
      "Entered twice",
    );
    expect(
      zExpenseFilter.safeParse({ from: "2026-11-01", to: "2026-11-30" })
        .success,
    ).toBe(true);
    expect(zExpenseFilter.safeParse({ from: "November" }).success).toBe(false);
  });
});

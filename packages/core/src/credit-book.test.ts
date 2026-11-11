import { describe, expect, it } from "vitest";

import {
  ageWord,
  daysOwing,
  termsWord,
  zCreditPayment,
  zCreditTerms,
} from "./credit-book";

const id = "01900000-0000-7000-8000-000000000001";
const now = new Date("2026-11-11T09:00:00Z");

describe("how old a debt is", () => {
  it("counts whole days, and says so", () => {
    expect(daysOwing("2026-11-11T08:00:00Z", now)).toBe(0);
    // Yesterday evening is a day ago by the calendar, though under 24 hours.
    expect(daysOwing("2026-11-10T21:00:00Z", now)).toBe(1);
    expect(daysOwing("2026-09-27T09:00:00Z", now)).toBe(45);
    expect(ageWord("2026-11-11T08:00:00Z", now)).toBe("Owing since today");
    expect(ageWord("2026-11-10T08:00:00Z", now)).toBe("Owing 1 day");
    expect(ageWord("2026-09-27T09:00:00Z", now)).toBe("Owing 45 days");
    expect(ageWord(null, now)).toBe("");
    // A phone's clock ahead of the server's never makes a debt younger than nothing.
    expect(daysOwing("2026-11-12T09:00:00Z", now)).toBe(0);
  });
});

describe("where a customer stands against what was agreed", () => {
  it("says the limit, over it, and the day it is or was due", () => {
    const today = "2026-11-11";
    expect(
      termsWord({ balance: "5000", dueOn: null, limit: null }, today),
    ).toBe("");
    expect(
      termsWord(
        { balance: "5000", dueOn: "2026-11-30", limit: "10000" },
        today,
      ),
    ).toBe("Limit GHS 100.00. Due 2026-11-30");
    expect(
      termsWord(
        { balance: "15000", dueOn: "2026-11-01", limit: "10000" },
        today,
      ),
    ).toBe("Over their limit of GHS 100.00. Was due 2026-11-01");
    // Nothing owed: there is nothing to be due.
    expect(
      termsWord({ balance: "0", dueOn: "2026-11-01", limit: null }, today),
    ).toBe("");
  });
});

describe("what the credit book takes", () => {
  it("takes a payment of more than nothing, and terms that may be none", () => {
    expect(
      zCreditPayment.parse({
        amount: "2500",
        id,
        note: "  cash,   in the shop ",
      }),
    ).toEqual({ amount: 2500n, id, note: "cash, in the shop" });
    expect(zCreditPayment.safeParse({ amount: "0", id }).success).toBe(false);
    expect(zCreditTerms.parse({ dueOn: null, limit: null })).toEqual({
      dueOn: null,
      limit: null,
    });
    expect(
      zCreditTerms.safeParse({ dueOn: "30/11/2026", limit: "100" }).success,
    ).toBe(false);
  });
});

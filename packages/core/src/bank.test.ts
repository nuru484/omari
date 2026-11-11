import { describe, expect, it } from "vitest";

import { bankCoverageNotes, type BankReport } from "./bank";

const month = (change: Partial<BankReport["months"][number]>) => ({
  credit: "0",
  days: 30,
  month: "2026-10",
  reported: "0",
  returned: "0",
  returns: 0,
  sales: 0,
  sellingDays: 0,
  total: "0",
  verified: "0",
  ...change,
});
const report = (change: Partial<BankReport>): BankReport => ({
  adjustments: {
    corrections: { count: 0, total: "0" },
    refunds: { count: 0, total: "0" },
    reversals: { count: 0, total: "0" },
  },
  business: { name: "Adwoa's Provisions", since: "2026-03-01T00:00:00.000Z" },
  documents: [],
  coverage: {
    firstSaleOn: "2026-03-03",
    unsyncedPhones: 0,
    updatedAt: null,
    updating: false,
  },
  months: [],
  period: { from: "2025-11-11", to: "2026-11-11" },
  stock: null,
  terms: {
    expiresAt: "2027-02-09T00:00:00.000Z",
    historyMonths: 12,
    scope: "SALES",
  },
  weekdays: [],
  ...change,
});

describe("bankCoverageNotes", () => {
  it("says what is covered, how much the provider confirmed, and that Omari gives no score", () => {
    const notes = bankCoverageNotes(
      report({
        months: [
          month({ sellingDays: 20, total: "100000", verified: "40000" }),
          month({
            days: 11,
            month: "2026-11",
            sellingDays: 9,
            total: "50000",
            verified: "20000",
          }),
        ],
      }),
    );

    expect(notes).toEqual([
      "This covers 11 November 2025 to 11 November 2026.",
      "The business first recorded a sale on Omari on 3 March 2026. There is nothing before that to show.",
      "It recorded sales on 29 of the 41 days.",
      "40% of the sales value was paid by mobile money that the payment provider confirmed. The rest is the business's own record of cash, credit and other payments, which Omari cannot check.",
      "Sales the business did not record on Omari are not here.",
      "Omari reports what was recorded. It gives no score, rating or recommendation: the assessment is the bank's own.",
    ]);
  });

  it("warns of phones not synced and of days being worked out, and speaks plainly of an empty record", () => {
    const empty = bankCoverageNotes(
      report({
        coverage: {
          firstSaleOn: null,
          unsyncedPhones: 1,
          updatedAt: null,
          updating: true,
        },
        months: [month({})],
      }),
    );

    expect(empty).toContain("The business has recorded no sale on Omari.");
    expect(empty).toContain("No sales value is on record for this period.");
    expect(empty).toContain(
      "1 of its phones holds sales not yet sent to Omari. Figures for recent days may rise.",
    );
    expect(empty).toContain(
      "Some days are being worked out again now. Figures may change.",
    );
    // A share never rounds up: 39.9% is 39%.
    const share = bankCoverageNotes(
      report({ months: [month({ total: "1000", verified: "399" })] }),
    );
    expect(share[3]).toMatch(/^39% /);
  });
});

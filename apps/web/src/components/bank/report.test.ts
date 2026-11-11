import type { BankExport } from "@omari/core";

import { describe, expect, it } from "vitest";

import { reportSheet, watermarkWords } from "./report";

const copy: BankExport = {
  report: {
    adjustments: {
      corrections: { count: 1, total: "9000" },
      refunds: { count: 2, total: "5500" },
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
    months: [
      {
        credit: "2000",
        days: 31,
        month: "2026-10",
        reported: "15000",
        returned: "5",
        returns: 1,
        sales: 5,
        sellingDays: 2,
        total: "25000",
        verified: "8000",
      },
    ],
    period: { from: "2026-08-11", to: "2026-11-11" },
    stock: [
      {
        adjustments: 1,
        counts: 0,
        month: "2026-10",
        productsSold: 4,
        receipts: 2,
      },
    ],
    terms: {
      expiresAt: "2027-02-09T00:00:00.000Z",
      historyMonths: 3,
      scope: "SALES_AND_STOCK",
    },
    weekdays: [{ day: 1, sales: 5, sellingDays: 2, total: "25000" }],
  },
  watermark: {
    at: "2026-11-11T12:30:00.000Z",
    bank: "Unity Rural Bank",
    business: "Adwoa's Provisions",
    reader: "Ama Boateng",
    reference: "LA-42",
  },
};

describe("a copy of a bank's report", () => {
  it("is marked with who took it, of which business, for which bank and the reference", () => {
    const words = watermarkWords(copy.watermark);
    expect(words).toContain("Copy taken by Ama Boateng of Unity Rural Bank on");
    expect(words).toContain("Records of Adwoa's Provisions");
    expect(words).toContain("Reference LA-42");
    expect(
      watermarkWords({ ...copy.watermark, reference: null }),
    ).not.toContain("Reference");
  });

  it("starts its sheet with the mark and what it covers, then gives every figure in cedis", () => {
    const sheet = reportSheet(copy);
    expect(sheet[0]?.[0]).toBe(watermarkWords(copy.watermark));
    expect(sheet.flat()).toContain(
      "Omari reports what was recorded. It gives no score, rating or recommendation: the assessment is the bank's own.",
    );
    expect(sheet).toContainEqual([
      "2026-10",
      "5",
      "2",
      "31",
      "250.00",
      "80.00",
      "150.00",
      "20.00",
      "1",
      "0.05",
    ]);
    expect(sheet).toContainEqual(["Monday", "2", "5", "250.00"]);
    expect(sheet).toContainEqual(["Sales entered by mistake", "1", "90.00"]);
    expect(sheet).toContainEqual(["2026-10", "2", "0", "1", "4"]);
  });
});

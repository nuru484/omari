import { describe, expect, it } from "vitest";

import { Money } from "./amounts";
import {
  DEFAULT_TAX,
  rateWord,
  rulesOn,
  ruleState,
  sumTaxParts,
  taxOf,
  type TaxRate,
  zTaxRule,
  zTaxSettings,
} from "./tax";

const GHANA: TaxRate[] = DEFAULT_TAX.rules.map((rule, index) => ({
  ...rule,
  id: `rule-${String(index)}`,
}));
const amounts = (parts: { amount: bigint }[]) =>
  parts.map((part) => part.amount);

describe("tax on an amount", () => {
  it("is added on top where prices do not hold it: 20% of GHS 100.00", () => {
    const { parts, tax } = taxOf(Money.of(10_000n), GHANA, false);
    expect(tax).toBe(2_000n);
    expect(amounts(parts)).toEqual([1_500n, 250n, 250n]);
  });

  it("is found inside the price where prices hold it: GHS 120.00 holds GHS 20.00", () => {
    const { parts, tax } = taxOf(Money.of(12_000n), GHANA, true);
    expect(tax).toBe(2_000n);
    expect(amounts(parts)).toEqual([1_500n, 250n, 250n]);
  });

  it("is rounded once, and its parts always add up to it", () => {
    // GHS 0.99 at 20% on top is 19.8 pesewas: 20, shared 15, 3 and 2.
    const odd = taxOf(Money.of(99n), GHANA, false);
    expect(odd.tax).toBe(20n);
    expect(amounts(odd.parts)).toEqual([15n, 3n, 2n]);
    let seed = 20261111;
    const next = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % below;
    };
    for (let round = 0; round < 5_000; round++) {
      const rates = Array.from({ length: 1 + next(4) }, (_, index) => ({
        id: `r${String(index)}`,
        name: `R${String(index)}`,
        rateBp: 1 + next(2_500),
      }));
      const amount = Money.of(BigInt(1 + next(5_000_000)));
      for (const inclusive of [true, false]) {
        const { parts, tax } = taxOf(amount, rates, inclusive);
        expect(parts.reduce((sum, part) => sum + part.amount, 0n)).toBe(tax);
        expect(parts.every((part) => part.amount >= 0n)).toBe(true);
        // Never more than the amount itself, and inside a price never all of it.
        expect(tax <= amount).toBe(true);
        const all = rates.reduce((sum, rate) => sum + rate.rateBp, 0);
        const exact =
          (Number(amount) * all) / (inclusive ? 10_000 + all : 10_000);
        expect(Math.abs(Number(tax) - exact)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it("is nothing with no rule, or on nothing", () => {
    expect(taxOf(Money.of(10_000n), [], false)).toEqual({ parts: [], tax: 0n });
    expect(taxOf(Money.of(0n), GHANA, true).tax).toBe(0n);
  });

  it("adds up by rule across the lines of a sale", () => {
    const lines = [
      taxOf(Money.of(10_000n), GHANA, false).parts,
      taxOf(Money.of(99n), GHANA, false).parts,
      [],
    ];
    expect(sumTaxParts(lines).map((part) => [part.name, part.amount])).toEqual([
      ["VAT", 1_515n],
      ["GETFund Levy", 253n],
      ["NHIL", 252n],
    ]);
  });
});

describe("a rule in force", () => {
  const rule = (effectiveFrom: string, effectiveTo: null | string = null) => ({
    effectiveFrom,
    effectiveTo,
    id: effectiveFrom,
    name: "VAT",
    rateBp: 1500,
  });
  it("is one whose days hold the day, both ends included", () => {
    const rules = [
      rule("2026-01-01", "2026-06-30"),
      rule("2026-07-01"),
      rule("2027-01-01"),
    ];
    expect(rulesOn(rules, "2026-06-30").map((r) => r.id)).toEqual([
      "2026-01-01",
    ]);
    expect(rulesOn(rules, "2026-07-01").map((r) => r.id)).toEqual([
      "2026-07-01",
    ]);
    expect(rulesOn(rules, "2025-12-31")).toEqual([]);
    expect(ruleState(rule("2026-01-01", "2026-06-30"), "2026-11-11")).toBe(
      "ENDED",
    );
    expect(ruleState(rule("2026-07-01"), "2026-11-11")).toBe("IN_FORCE");
    expect(ruleState(rule("2027-01-01"), "2026-11-11")).toBe("TO_COME");
  });

  it("reads its rate as a percentage", () => {
    expect(rateWord(1500)).toBe("15%");
    expect(rateWord(250)).toBe("2.5%");
  });
});

describe("tax settings as they are sent", () => {
  it("need a TIN to be turned on, and a rate between a hundredth of a percent and all of it", () => {
    expect(
      zTaxSettings.safeParse({ enabled: true, inclusive: true, tin: null })
        .success,
    ).toBe(false);
    expect(
      zTaxSettings.safeParse({ enabled: false, inclusive: true, tin: null })
        .success,
    ).toBe(true);
    const rule = {
      categoryId: "01900000-0000-7000-8000-000000000001",
      effectiveFrom: "2026-01-01",
      id: "01900000-0000-7000-8000-000000000002",
      name: " VAT ",
      rateBp: 1500,
    };
    expect(zTaxRule.parse(rule).name).toBe("VAT");
    for (const rateBp of [0, 10_001, 12.5])
      expect(zTaxRule.safeParse({ ...rule, rateBp }).success).toBe(false);
  });
});

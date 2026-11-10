import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Cost, Money, Quantity } from "./amounts";

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;
const int64 = fc.bigInt({ max: INT64_MAX, min: INT64_MIN });

describe("Money", () => {
  it("round-trips every int64 through the wire", () => {
    fc.assert(
      fc.property(int64, (n) => {
        expect(Money.fromWire(Money.toWire(Money.of(n)))).toBe(n);
      }),
    );
  });

  it("round-trips every int64 through display and typed input", () => {
    fc.assert(
      fc.property(int64, (n) => {
        const shown = Money.format(Money.of(n)).replace("GHS ", "");
        expect(Money.parse(shown)).toBe(n);
      }),
    );
  });

  it("parses cedis exactly where a float would not", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ max: 92_233_720_368_547n, min: 0n }),
        fc.integer({ max: 99, min: 0 }),
        (cedis, pesewas) => {
          const text = `${cedis.toString()}.${String(pesewas).padStart(2, "0")}`;
          expect(Money.parse(text)).toBe(cedis * 100n + BigInt(pesewas));
        },
      ),
    );
    expect(Money.parse("90071992547409.93")).toBe(9_007_199_254_740_993n);
    expect(Money.parse("0.1") + Money.parse("0.2")).toBe(Money.parse("0.3"));
  });

  it("formats as GHS with grouping and two decimals", () => {
    expect(Money.format(Money.of(125_050n))).toBe("GHS 1,250.50");
    expect(Money.format(Money.of(0n))).toBe("GHS 0.00");
    expect(Money.format(Money.of(5n))).toBe("GHS 0.05");
    expect(Money.format(Money.of(-100_000_000n))).toBe("-GHS 1,000,000.00");
  });

  it("accepts what people type", () => {
    expect(Money.parse("12")).toBe(1200n);
    expect(Money.parse("12.5")).toBe(1250n);
    expect(Money.parse(" 1,250.50 ")).toBe(125_050n);
    expect(Money.parse("-3.00")).toBe(-300n);
  });

  it.each([
    "",
    " ",
    "abc",
    "1.234",
    "1e3",
    "Infinity",
    "NaN",
    "1..2",
    "1,23.00",
    "12,34",
    "+5",
    ".5",
    "5.",
    "0x10",
    "92233720368547758.08",
  ])("refuses typed %j", (text) => {
    expect(() => Money.parse(text)).toThrow(/money/i);
  });

  it.each(["", "05", "-0", "1.0", "+1", " 1", "9223372036854775808", "1e3"])(
    "refuses wire %j",
    (text) => {
      expect(() => Money.fromWire(text)).toThrow(/money/i);
    },
  );

  it("refuses values outside int64", () => {
    expect(() => Money.of(INT64_MAX + 1n)).toThrow(/money/i);
    expect(() => Money.of(INT64_MIN - 1n)).toThrow(/money/i);
  });

  it("sums exactly", () => {
    expect(Money.sum([])).toBe(0n);
    expect(Money.sum([Money.of(1n), Money.of(2n), Money.of(-4n)])).toBe(-1n);
  });

  describe("times a quantity", () => {
    const price = fc.bigInt({ max: 10n ** 12n, min: -(10n ** 12n) });
    const qty = fc.bigInt({ max: 10n ** 6n, min: -(10n ** 6n) });

    it("is within half a pesewa of the exact product, ties away from zero", () => {
      fc.assert(
        fc.property(price, qty, (p, q) => {
          const exact = p * q; // in thousandths of a pesewa
          const got = Money.times(Money.of(p), Quantity.of(q)) * 1000n;
          const gap = got - exact;
          const abs = (n: bigint) => (n < 0n ? -n : n);
          expect(abs(gap) <= 500n).toBe(true);
          if (abs(exact % 1000n) === 500n)
            expect(abs(got) > abs(exact)).toBe(true);
        }),
      );
    });

    it("rounds every exact half away from zero", () => {
      const odd = (max: bigint) =>
        fc.bigInt({ max, min: -max }).map((n) => n * 2n + 1n);
      fc.assert(
        fc.property(odd(10n ** 12n), odd(10n ** 6n), (p, k) => {
          const q = k * 500n; // p * q ends in exactly half a pesewa
          const got = Money.times(Money.of(p), Quantity.of(q));
          expect(got * 1000n - p * q).toBe(p * q > 0n ? 500n : -500n);
        }),
      );
    });

    it("negates with its input, so a return refunds what the sale charged", () => {
      fc.assert(
        fc.property(price, qty, (p, q) => {
          const sale = Money.times(Money.of(p), Quantity.of(q));
          const back = Money.times(Money.of(p), Quantity.of(-q));
          expect(back + sale).toBe(0n);
        }),
      );
    });

    it("rounds the documented examples", () => {
      const at = (p: bigint, q: string) =>
        Money.times(Money.of(p), Quantity.parse(q));
      expect(at(1000n, "0.25")).toBe(250n);
      expect(at(333n, "0.5")).toBe(167n); // 166.5 rounds up
      expect(at(333n, "1.5")).toBe(500n); // 499.5 rounds up
      expect(at(1n, "0.499")).toBe(0n);
      expect(at(-333n, "0.5")).toBe(-167n);
    });
  });
});

describe("Quantity", () => {
  it("round-trips every int64 through the wire and display", () => {
    fc.assert(
      fc.property(int64, (n) => {
        const q = Quantity.of(n);
        expect(Quantity.fromWire(Quantity.toWire(q))).toBe(n);
        expect(Quantity.parse(Quantity.format(q))).toBe(n);
      }),
    );
  });

  it("parses thousandths and formats without trailing zeros", () => {
    expect(Quantity.parse("2")).toBe(2000n);
    expect(Quantity.parse("0.25")).toBe(250n);
    expect(Quantity.parse("1.5")).toBe(1500n);
    expect(Quantity.parse("0.001")).toBe(1n);
    expect(Quantity.format(Quantity.of(2000n))).toBe("2");
    expect(Quantity.format(Quantity.of(1500n))).toBe("1.5");
    expect(Quantity.format(Quantity.of(1n))).toBe("0.001");
    expect(Quantity.format(Quantity.of(-250n))).toBe("-0.25");
    expect(Quantity.format(Quantity.of(1_234_000n))).toBe("1,234");
  });

  it.each(["", "0.0001", "1/2", "half", "1e2", "NaN"])(
    "refuses typed %j",
    (text) => {
      expect(() => Quantity.parse(text)).toThrow(/quantity/i);
    },
  );
});

describe("Cost", () => {
  it("keeps the fractions of a pesewa that an average needs", () => {
    expect(Cost.parse("4.16667")).toBe(416_667n);
    expect(Cost.parse("100")).toBe(10_000_000n);
    expect(Cost.format(Cost.parse("4.16667"))).toBe("GHS 4.17");
    expect(Cost.toWire(Cost.fromWire("416667"))).toBe("416667");
    expect(() => Cost.parse("4.166667")).toThrow();
  });

  it("values a quantity to the pesewa, half up", () => {
    // 24 pieces at 4.16667 each: 100.00008, which is GHS 100.00.
    expect(Cost.value(Cost.parse("4.16667"), Quantity.parse("24"))).toBe(
      10_000n,
    );
    expect(Cost.value(Cost.parse("0.005"), Quantity.parse("1"))).toBe(1n);
    expect(Cost.value(Cost.parse("0.00499"), Quantity.parse("1"))).toBe(0n);
    expect(Cost.value(Cost.parse("2.50"), Quantity.parse("0.5"))).toBe(125n);
  });
});

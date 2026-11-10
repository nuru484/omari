import {
  isMerchantCode,
  isVersionBelow,
  merchantCode,
  Money,
  newId,
  newToken,
  percentOf,
  Quantity,
  saleAmounts,
  saleCode,
  spreadDiscount,
  zId,
  zMoney,
  zPhone,
} from "@omari/core";

export interface Check {
  detail: string;
  name: string;
  ok: boolean;
}

function check(name: string, expected: string, run: () => string): Check {
  try {
    const got = run();
    return {
      name,
      ok: got === expected,
      detail: got === expected ? got : `got ${got}, expected ${expected}`,
    };
  } catch (error) {
    return {
      name,
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * The sale rules run on the phone's own JavaScript engine, not only in Node
 * on the server. These are the parts an engine is most likely to get wrong:
 * 64-bit integers, rounding, random values and the validation library.
 */
export function coreChecks(): Check[] {
  return [
    check("Money beyond 2^53", "GHS 90,071,992,547,409.93", () =>
      Money.format(Money.of(9_007_199_254_740_993n)),
    ),
    check("Money typed by a person", "125050", () =>
      Money.toWire(Money.parse("1,250.50")),
    ),
    check("Price times quantity rounds half up", "GHS 0.13", () =>
      Money.format(Money.times(Money.of(50n), Quantity.parse("0.25"))),
    ),
    check("A negated line gives the negated amount", "-GHS 0.13", () =>
      Money.format(Money.times(Money.of(-50n), Quantity.parse("0.25"))),
    ),
    check("Money sum", "GHS 1,000,000.01", () =>
      Money.format(Money.sum([Money.of(99_999_999n), Money.of(2n)])),
    ),
    check("Quantity", "1,234.5", () =>
      Quantity.format(Quantity.parse("1234.500")),
    ),
    // The same basket the server's tests add up: a discounted line, a
    // quarter kilo that rounds, and three cartons of 24.
    check("A basket's total", "GHS 3,125.12 from 73.25 base units", () => {
      const sale = saleAmounts([
        {
          count: Quantity.parse("1"),
          discount: Money.parse("5"),
          factor: Quantity.parse("1"),
          unitPrice: Money.parse("20"),
        },
        {
          count: Quantity.parse("0.25"),
          discount: Money.parse("0"),
          factor: Quantity.parse("1"),
          unitPrice: Money.parse("0.50"),
        },
        {
          count: Quantity.parse("3"),
          discount: percentOf(Money.parse("3150"), 127),
          factor: Quantity.parse("24"),
          unitPrice: Money.parse("1050"),
        },
      ]);
      const base = sale.lines.reduce((sum, row) => sum + row.baseQuantity, 0n);
      return `${Money.format(sale.total)} from ${Quantity.format(Quantity.of(base))} base units`;
    }),
    check("A discount shared over lines", "334,333,333", () =>
      spreadDiscount(
        [Money.parse("30"), Money.parse("30"), Money.parse("30")],
        Money.parse("10"),
      ).join(","),
    ),
    check("Money refuses a float on the wire", "refused", () =>
      zMoney.safeParse("12.5").success ? "accepted" : "refused",
    ),
    check("Record id is a UUIDv7", "valid", () =>
      zId.safeParse(newId()).success ? "valid" : "invalid",
    ),
    check("Record ids sort by time", "ordered", () =>
      newId(1_000) < newId(2_000) ? "ordered" : "unordered",
    ),
    check("Shop code carries its check digit", "valid", () =>
      isMerchantCode(merchantCode()) ? "valid" : "invalid",
    ),
    check("Sale code is six digits", "6", () => String(saleCode().length)),
    check("Link token is 22 characters", "22", () => String(newToken().length)),
    check("Phone number", "+233241234567", () => zPhone.parse("024 123 4567")),
    check("Version order", "below", () =>
      isVersionBelow("1.9.0", "1.10.0") ? "below" : "not below",
    ),
  ];
}

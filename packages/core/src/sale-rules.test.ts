import { usualAccess } from "./access";
import type { MemberRole } from "./onboarding";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { Money, Quantity } from "./amounts";
import { MEMBER_ROLES } from "./onboarding";
import {
  canSaleMove,
  canTenderMove,
  checkTenders,
  discountNeedsApproval,
  evidenceOf,
  firstTenderStatus,
  leftToPay,
  lineAmounts,
  paidNow,
  type LineInput,
  percentOf,
  SALE_STATUSES,
  saleAmounts,
  type SaleStatus,
  spreadDiscount,
  TENDER_METHODS,
  TENDER_STATUSES,
  type TenderStatus,
} from "./sale-rules";

const m = Money.parse;
const q = Quantity.parse;
const line = (change: Partial<LineInput> = {}): LineInput => ({
  count: q("2"),
  discount: m("0"),
  factor: q("1"),
  unitPrice: m("45.00"),
  ...change,
});

const as = (role: MemberRole) => ({ permissions: usualAccess(role) });

describe("a line", () => {
  it("is price times count less its discount, and takes base units out of stock", () => {
    expect(lineAmounts(line())).toEqual({
      baseQuantity: q("2"),
      discount: 0n,
      gross: m("90"),
      net: m("90"),
      tax: 0n,
      total: m("90"),
    });
    // Three cartons of 24 at GHS 1,050.00, GHS 50.00 off.
    expect(
      lineAmounts(
        line({
          count: q("3"),
          discount: m("50"),
          factor: q("24"),
          unitPrice: m("1050"),
        }),
      ),
    ).toMatchObject({
      baseQuantity: q("72"),
      net: m("3100"),
      total: m("3100"),
    });
  });

  it("rounds half up to the pesewa, once", () => {
    // A quarter kilo at GHS 0.50 the kilo is 12.5 pesewas: 13.
    expect(
      lineAmounts(line({ count: q("0.25"), unitPrice: m("0.50") })).gross,
    ).toBe(13n);
    expect(
      lineAmounts(line({ count: q("0.333"), unitPrice: m("9.99") })).gross,
    ).toBe(333n);
  });

  it.each([
    line({ count: q("0") }),
    line({ unitPrice: Money.of(-1n) }),
    line({ discount: Money.of(-1n) }),
    line({ discount: m("90.01") }),
  ])("refuses what cannot be sold: %#", (bad) => {
    expect(() => lineAmounts(bad)).toThrow();
  });
});

const lines = fc.array(
  fc
    .record({
      count: fc.bigInt({ max: 1_000_000n, min: 1n }),
      factor: fc.bigInt({ max: 100_000n, min: 1n }),
      share: fc.integer({ max: 10_000, min: 0 }),
      unitPrice: fc.bigInt({ max: 100_000_000n, min: 0n }),
    })
    .map(({ count, factor, share, unitPrice }): LineInput => {
      const gross = Money.times(Money.of(unitPrice), Quantity.of(count));
      return {
        count: Quantity.of(count),
        discount: percentOf(gross, share),
        factor: Quantity.of(factor),
        unitPrice: Money.of(unitPrice),
      };
    }),
  { maxLength: 40, minLength: 1 },
);

describe("a basket", () => {
  it("adds its rounded lines, whatever their order", () => {
    fc.assert(
      fc.property(lines, (basket) => {
        const sale = saleAmounts(basket);
        const again = saleAmounts([...basket].reverse());
        return (
          sale.total === sale.subtotal - sale.discount + sale.tax &&
          sale.total === sale.lines.reduce((sum, row) => sum + row.total, 0n) &&
          sale.total === again.total &&
          sale.subtotal === again.subtotal &&
          sale.total >= 0n
        );
      }),
    );
  });

  it("comes to what the cashier expects", () => {
    const sale = saleAmounts([
      line(),
      line({ count: q("0.25"), unitPrice: m("0.50") }),
      line({ count: q("1"), discount: m("5"), unitPrice: m("20") }),
    ]);
    expect([sale.subtotal, sale.discount, sale.tax, sale.total]).toEqual([
      m("110.13"),
      m("5"),
      0n,
      m("105.13"),
    ]);
  });
});

describe("percentOf", () => {
  it("takes a share in hundredths of a percent, half up", () => {
    expect(percentOf(m("90"), 1000)).toBe(m("9"));
    expect(percentOf(m("0.25"), 5000)).toBe(13n);
    expect(percentOf(m("90"), 0)).toBe(0n);
    expect(percentOf(m("90"), 10_000)).toBe(m("90"));
    expect(() => percentOf(m("90"), 10_001)).toThrow();
    expect(() => percentOf(m("90"), 7.5)).toThrow();
  });
});

describe("spreadDiscount", () => {
  it("shares a discount over the lines to the pesewa", () => {
    expect(spreadDiscount([m("30"), m("30"), m("30")], m("10"))).toEqual([
      334n,
      333n,
      333n,
    ]);
    expect(spreadDiscount([m("90"), m("10")], m("5"))).toEqual([450n, 50n]);
    expect(spreadDiscount([m("0"), m("10")], m("3"))).toEqual([0n, 300n]);
    expect(spreadDiscount([m("0"), m("0")], m("0"))).toEqual([0n, 0n]);
    expect(() => spreadDiscount([m("10")], m("10.01"))).toThrow();
  });

  it("always adds up to the discount, and never gives a line more than it is worth", () => {
    const amounts = fc.array(fc.bigInt({ max: 10n ** 9n, min: 0n }), {
      maxLength: 40,
      minLength: 1,
    });
    fc.assert(
      fc.property(
        amounts,
        fc.integer({ max: 10_000, min: 0 }),
        (raw, share) => {
          const grosses = raw.map(Money.of);
          const discount = percentOf(Money.sum(grosses), share);
          const shares = spreadDiscount(grosses, discount);
          return (
            Money.sum(shares) === discount &&
            shares.every(
              (part, at) => part >= 0n && part <= (grosses[at] ?? 0n),
            )
          );
        },
      ),
    );
  });
});

describe("who may discount", () => {
  it("lets a manager give any discount, and a cashier up to the limit", () => {
    // The limit is 5% here.
    expect(discountNeedsApproval(as("OWNER"), m("100"), m("90"), 500)).toBe(
      false,
    );
    expect(discountNeedsApproval(as("MANAGER"), m("100"), m("90"), 500)).toBe(
      false,
    );
    expect(discountNeedsApproval(as("CASHIER"), m("100"), m("5"), 500)).toBe(
      false,
    );
    expect(discountNeedsApproval(as("CASHIER"), m("100"), m("5.01"), 500)).toBe(
      true,
    );
    expect(discountNeedsApproval(as("CASHIER"), m("100"), m("0"), 0)).toBe(
      false,
    );
    expect(
      discountNeedsApproval(as("STOCK_KEEPER"), m("100"), m("1"), 500),
    ).toBe(true);
  });
});

describe("the tenders of a sale", () => {
  const cash = (amount: string) => ({
    amount: m(amount),
    method: "CASH" as const,
  });
  it("must pay the total exactly", () => {
    expect(checkTenders(m("90"), [cash("90")], false)).toBeNull();
    expect(checkTenders(m("90"), [cash("50"), cash("40")], false)).toBeNull();
    expect(checkTenders(m("90"), [cash("89.99")], false)).toBe(
      "AMOUNT_MISMATCH",
    );
    expect(checkTenders(m("90"), [cash("90"), cash("0")], false)).toBe(
      "AMOUNT_MISMATCH",
    );
    expect(checkTenders(m("0"), [], false)).toBeNull();
    expect(checkTenders(m("90"), [], false)).toBe("AMOUNT_MISMATCH");
  });

  it("names a customer for credit, and mixes at most one digital tender", () => {
    const credit = { amount: m("40"), method: "CREDIT" as const };
    expect(checkTenders(m("90"), [cash("50"), credit], false)).toBe(
      "CUSTOMER_REQUIRED",
    );
    expect(checkTenders(m("90"), [cash("50"), credit], true)).toBeNull();
    const qr = { amount: m("45"), method: "QR" as const };
    expect(checkTenders(m("90"), [qr, cash("45")], false)).toBeNull();
    expect(checkTenders(m("90"), [qr, { ...qr, method: "USSD" }], false)).toBe(
      "VALIDATION_FAILED",
    );
  });

  it("says what is left to pay", () => {
    expect(leftToPay(m("90"), [cash("50")])).toBe(m("40"));
    expect(leftToPay(m("90"), [cash("100")])).toBe(0n);
  });

  it("INVARIANT (INV-9): only money through the provider is verified by it", () => {
    expect(
      TENDER_METHODS.map((method) => [
        method,
        evidenceOf(method),
        firstTenderStatus(method),
      ]),
    ).toEqual([
      ["CASH", "MERCHANT_REPORTED", "CONFIRMED"],
      ["CREDIT", "MERCHANT_REPORTED", "CONFIRMED"],
      ["QR", "PROVIDER_VERIFIED", "PENDING"],
      ["USSD", "PROVIDER_VERIFIED", "PENDING"],
      ["EXTERNAL", "MERCHANT_REPORTED", "CONFIRMED"],
    ]);
  });
});

// Design 4.6, written out again here on purpose: a change to a table in
// the code must be made in two places to pass.
const SALE_MOVES: [SaleStatus, SaleStatus][] = [
  ["AWAITING_PAYMENT", "COMPLETED"],
  ["AWAITING_PAYMENT", "EXPIRED"],
  ["AWAITING_PAYMENT", "CANCELLED"],
  ["EXPIRED", "COMPLETED"],
];
const TENDER_MOVES: [TenderStatus, TenderStatus][] = [
  ["PENDING", "CONFIRMED"],
  ["PENDING", "ABANDONED"],
];

describe("the moves a sale and a tender may make", () => {
  const pairs = <T extends string>(all: readonly T[]) =>
    all.flatMap((from) => all.map((to) => [from, to] as [T, T]));

  it.each(pairs(SALE_STATUSES))("a sale from %s to %s", (from, to) => {
    expect(canSaleMove(from, to)).toBe(
      SALE_MOVES.some(([a, b]) => a === from && b === to),
    );
  });

  it.each(pairs(TENDER_STATUSES))("a tender from %s to %s", (from, to) => {
    expect(canTenderMove(from, to)).toBe(
      TENDER_MOVES.some(([a, b]) => a === from && b === to),
    );
  });

  it("covers every role in the discount rule", () => {
    expect(MEMBER_ROLES).toHaveLength(4);
  });
});

describe("what was handed over", () => {
  it("is taken up to what is due, and what is short is left for credit", () => {
    const paid = (received: bigint) =>
      paidNow(Money.of(received), Money.of(5000n));
    expect(paid(5000n)).toEqual({ onCredit: 0n, taken: 5000n });
    expect(paid(4000n)).toEqual({ onCredit: 1000n, taken: 4000n });
    // Change is handed back at the counter: the sale takes its own total.
    expect(paid(6000n)).toEqual({ onCredit: 0n, taken: 5000n });
  });
});

import { usualAccess } from "./access";
import type { MemberRole } from "./onboarding";
import { describe, expect, it } from "vitest";

import { Money, Quantity } from "./amounts";
import {
  canStillReturn,
  checkRefunds,
  returnableCount,
  returnNeedsApproval,
  returnValue,
  returnWorth,
  splitRefund,
  zReturnInput,
} from "./returns";

const q = (n: number) => Quantity.of(BigInt(n));
const m = (n: number) => Money.of(BigInt(n));
const line = (count: number, lineTotal: number, returned = 0) => ({
  count: q(count),
  lineTotal: m(lineTotal),
  returned: q(returned),
});

describe("what a returned part of a line is worth", () => {
  it("is its share of what the line cost", () => {
    // Two at 45.00.
    expect(returnValue(line(2000, 9000), q(1000))).toBe(4500n);
    expect(returnValue(line(2000, 9000), q(2000))).toBe(9000n);
    // Three for 10.00 after a discount: 3.33, 3.34, 3.33 as they come back.
    expect(returnValue(line(3000, 1000), q(1000))).toBe(333n);
    expect(returnValue(line(3000, 1000, 1000), q(1000))).toBe(334n);
    expect(returnValue(line(3000, 1000, 2000), q(1000))).toBe(333n);
  });

  it("adds up to the line exactly, however the line comes back", () => {
    // A deterministic walk over awkward lines and awkward splits.
    for (let seed = 1; seed <= 400; seed++) {
      const count = 1 + ((seed * 7919) % 9000);
      const total = (seed * 104_729) % 250_000;
      let returned = 0;
      let given = 0n;
      let step = seed;
      while (returned < count) {
        step = (step * 31 + 7) % 1009;
        const part = Math.min(count - returned, 1 + (step % 700));
        const value = returnValue(line(count, total, returned), q(part));
        expect(value >= 0n).toBe(true);
        given += value;
        returned += part;
      }
      expect(given).toBe(BigInt(total));
    }
  });

  it("refuses more than is left, and nothing", () => {
    expect(returnableCount(line(3000, 1000, 2000))).toBe(1000n);
    expect(() => returnValue(line(3000, 1000, 2000), q(1001))).toThrow();
    expect(() => returnValue(line(3000, 1000), q(0))).toThrow();
  });
});

describe("how a refund is shared", () => {
  it("takes what is still owed off credit first, then gives money back", () => {
    // GHS 200.00: 50.00 paid, 150.00 on credit (S11's sale).
    const room = { credit: m(15000), paid: m(5000) };
    expect(splitRefund(m(4500), room, "CASH")).toEqual([
      { amount: 4500n, method: "CREDIT_REDUCTION" },
    ]);
    expect(splitRefund(m(20000), room, "MOMO_SENT")).toEqual([
      { amount: 15000n, method: "CREDIT_REDUCTION" },
      { amount: 5000n, method: "MOMO_SENT" },
    ]);
    expect(splitRefund(m(900), { credit: m(0), paid: m(900) }, "CASH")).toEqual(
      [{ amount: 900n, method: "CASH" }],
    );
    expect(splitRefund(m(0), room, "CASH")).toEqual([]);
  });

  it("must give back exactly what came back, and no more of each kind than the sale took", () => {
    const room = { credit: m(15000), paid: m(5000) };
    const cash = (amount: number) => ({
      amount: m(amount),
      method: "CASH" as const,
    });
    const credit = (amount: number) => ({
      amount: m(amount),
      method: "CREDIT_REDUCTION" as const,
    });
    expect(checkRefunds(m(9000), [credit(9000)], room)).toBeNull();
    expect(checkRefunds(m(9000), [credit(4000), cash(5000)], room)).toBeNull();
    // Short, over, or nothing at all.
    expect(checkRefunds(m(9000), [cash(4500)], room)).toBe("AMOUNT_MISMATCH");
    expect(checkRefunds(m(9000), [cash(4500), credit(4501)], room)).toBe(
      "AMOUNT_MISMATCH",
    );
    expect(checkRefunds(m(9000), [credit(9000), cash(0)], room)).toBe(
      "AMOUNT_MISMATCH",
    );
    // Cash for goods bought on credit: refused.
    expect(checkRefunds(m(9000), [cash(9000)], room)).toBe("AMOUNT_MISMATCH");
    // More off the credit book than the sale put on it: refused.
    expect(
      checkRefunds(m(16000), [credit(16000)], {
        credit: m(15000),
        paid: m(5000),
      }),
    ).toBe("AMOUNT_MISMATCH");
    // A sale that came to nothing gives nothing back.
    expect(checkRefunds(m(0), [], { credit: m(0), paid: m(0) })).toBeNull();
  });
});

describe("what a return of a sale is worth, from the sale as shown", () => {
  const id = (n: number) =>
    `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;
  const sale = {
    kind: "BASKET" as const,
    lines: [
      {
        count: "3000",
        discount: "350",
        id: id(1),
        lineTotal: "1000",
        name: "Milo, piece",
        returned: "1000",
        unitPrice: "450",
      },
      {
        count: "500",
        discount: "0",
        id: id(2),
        lineTotal: "25000",
        name: "Milo, dozen",
        returned: "0",
        unitPrice: "50000",
      },
    ],
    refundRoom: { credit: "20000", paid: "5667" },
    returns: [],
    status: "COMPLETED" as const,
    total: "26000",
  };

  it("adds the parts and shares them between credit and money", () => {
    const worth = returnWorth(
      sale,
      [
        { count: q(1000), saleLineId: id(1) },
        { count: q(500), saleLineId: id(2) },
      ],
      "CASH",
    );
    // The second third of 10.00 is 3.34; half a dozen is 250.00.
    expect(worth.total).toBe(25_334n);
    expect(worth.refunds).toEqual([
      { amount: 20_000n, method: "CREDIT_REDUCTION" },
      { amount: 5_334n, method: "CASH" },
    ]);
    expect(() =>
      returnWorth(sale, [{ count: q(2001), saleLineId: id(1) }], "CASH"),
    ).toThrow(RangeError);
    expect(() =>
      returnWorth(sale, [{ count: q(1), saleLineId: id(9) }], "CASH"),
    ).toThrow(RangeError);
    expect(canStillReturn(sale)).toBe(true);
  });

  it("gives a quick sale back whole, once", () => {
    const quick = {
      kind: "AMOUNT_ONLY" as const,
      lines: [],
      refundRoom: { credit: "0", paid: "2500" },
      returns: [],
      status: "COMPLETED" as const,
      total: "2500",
    };
    expect(returnWorth(quick, [], "MOMO_SENT")).toEqual({
      refunds: [{ amount: 2500n, method: "MOMO_SENT" }],
      total: 2500n,
    });
    expect(canStillReturn(quick)).toBe(true);
    const back = {
      ...quick,
      refundRoom: { credit: "0", paid: "0" },
      returns: [
        {
          at: "2026-11-10T10:00:00.000Z",
          by: null,
          id: "01900000-0000-7000-8000-000000000003",
          lines: [],
          note: null,
          reason: "MISTAKE" as const,
          refunds: [],
          total: "2500",
        },
      ],
    };
    expect(canStillReturn(back)).toBe(false);
    expect(canStillReturn({ ...quick, status: "EXPIRED" })).toBe(false);
  });
});

describe("who may return", () => {
  const now = new Date("2026-11-10T12:00:00.000Z");
  const daysAgo = (days: number) =>
    new Date(now.getTime() - days * 24 * 60 * 60_000);
  const ask = (role: MemberRole, total: number, soldAt: Date) =>
    returnNeedsApproval(
      { permissions: usualAccess(role) },
      {
        limit: m(20000),
        now,
        soldAt,
        total: m(total),
        windowDays: 7,
      },
    );

  it("lets a cashier return within the window and the limit, and a manager anything", () => {
    expect(ask("CASHIER", 20000, daysAgo(7))).toBe(false);
    expect(ask("CASHIER", 20001, daysAgo(1))).toBe(true);
    expect(ask("CASHIER", 100, daysAgo(7.01))).toBe(true);
    expect(ask("MANAGER", 5_000_000, daysAgo(400))).toBe(false);
    expect(ask("OWNER", 5_000_000, daysAgo(400))).toBe(false);
    expect(ask("STOCK_KEEPER", 100, daysAgo(0))).toBe(true);
  });
});

describe("a return as it is sent", () => {
  it("tidies its note, and knows its reasons", () => {
    const id = "01900000-0000-7000-8000-000000000001";
    const input = {
      id,
      lines: [{ count: "1000", id, restock: true, saleLineId: id }],
      note: "  fell   off the shelf ",
      overrideId: null,
      reason: "DAMAGED",
      refunds: [{ amount: "4500", id, method: "CASH" }],
    };
    expect(zReturnInput.parse(input).note).toBe("fell off the shelf");
    // A quick sale has no lines to name.
    expect(zReturnInput.safeParse({ ...input, lines: [] }).success).toBe(true);
    expect(zReturnInput.safeParse({ ...input, reason: "REGRET" }).success).toBe(
      false,
    );
  });
});

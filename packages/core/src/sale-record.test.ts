import { describe, expect, it } from "vitest";

import { Money } from "./amounts";
import {
  checkAttachment,
  checkSaleRecord2,
  lineWithTax,
  type SaleRecord2Wire,
  upgradeSaleRecord,
  zAttachInput,
  zSaleRecord2,
} from "./sale-record";
import { checkSaleRecord, zSaleRecord } from "./sync";
import { taxOf, taxPartToWire } from "./tax";

const id = (n: number) =>
  `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;

const line = (change: object = {}) => ({
  count: "2000",
  discount: "0",
  factor: "1000",
  id: id(11),
  lineTotal: "9000",
  name: "Milo 400g, piece",
  unitId: id(21),
  unitPrice: "4500",
  variantId: id(31),
  ...change,
});
const cash = (amount: string, change: object = {}) => ({
  amount,
  id: id(41),
  method: "CASH",
  reference: null,
  ...change,
});
const sale = (change: object = {}): SaleRecord2Wire =>
  ({
    customerId: null,
    kind: "BASKET",
    lines: [line()],
    note: null,
    number: "K7-000123",
    overrideId: null,
    saleId: id(1),
    tenders: [cash("9000")],
    total: "9000",
    ...change,
  }) as SaleRecord2Wire;
const check = (wire: SaleRecord2Wire) =>
  checkSaleRecord2(zSaleRecord2.parse(wire));

describe("a sale record, version 2", () => {
  it("agrees with itself: lines, total and tenders", () => {
    expect(check(sale())).toBeNull();
    // Three cartons of 24 at GHS 1,050.00 with GHS 50.00 off, part cash, part credit.
    expect(
      check(
        sale({
          customerId: id(51),
          lines: [
            line(),
            line({
              count: "3000",
              discount: "5000",
              factor: "24000",
              id: id(12),
              lineTotal: "310000",
              unitPrice: "105000",
            }),
          ],
          tenders: [
            cash("100000"),
            cash("219000", { id: id(42), method: "CREDIT" }),
          ],
          total: "319000",
        }),
      ),
    ).toBeNull();
  });

  it("takes an amount with no lines, and a note of what it was for", () => {
    const amountOnly = sale({
      kind: "AMOUNT_ONLY",
      lines: [],
      note: "  Hair   braiding ",
      tenders: [cash("5000")],
      total: "5000",
    });
    expect(check(amountOnly)).toBeNull();
    expect(zSaleRecord2.parse(amountOnly).note).toBe("Hair braiding");
    expect(check(sale({ ...amountOnly, total: "0", tenders: [] }))).toBe(
      "AMOUNT_MISMATCH",
    );
    expect(check(sale({ ...amountOnly, lines: [line()] }))).toBe(
      "AMOUNT_MISMATCH",
    );
  });

  it.each([
    [
      "a line that does not multiply",
      sale({ lines: [line({ lineTotal: "9001" })] }),
      "AMOUNT_MISMATCH",
    ],
    [
      "a discount larger than the line",
      sale({ lines: [line({ discount: "9001", lineTotal: "0" })] }),
      "AMOUNT_MISMATCH",
    ],
    [
      "a line of nothing",
      sale({
        lines: [line({ count: "0", lineTotal: "0" })],
        tenders: [],
        total: "0",
      }),
      "AMOUNT_MISMATCH",
    ],
    [
      "a total that is not its lines",
      sale({ total: "9100", tenders: [cash("9100")] }),
      "AMOUNT_MISMATCH",
    ],
    [
      "tenders that do not pay it",
      sale({ tenders: [cash("8000")] }),
      "AMOUNT_MISMATCH",
    ],
    [
      "a basket with no lines",
      sale({ lines: [], tenders: [], total: "0" }),
      "AMOUNT_MISMATCH",
    ],
    [
      "credit with no customer",
      sale({ tenders: [cash("9000", { method: "CREDIT" })] }),
      "CUSTOMER_REQUIRED",
    ],
    [
      "two tenders with one id",
      sale({ tenders: [cash("4000"), cash("5000")] }),
      "VALIDATION_FAILED",
    ],
  ])("refuses %s", (_what, wire, code) => {
    expect(check(wire)).toBe(code);
  });

  it("is not a place for a digital tender, a float, or a key nobody asked for", () => {
    const refused = (wire: object) => zSaleRecord2.safeParse(wire).success;
    expect(refused(sale({ tenders: [cash("9000", { method: "QR" })] }))).toBe(
      false,
    );
    expect(refused(sale({ total: "90.00" }))).toBe(false);
    expect(refused({ ...sale(), tip: "100" })).toBe(false);
    expect(refused(sale({ number: "k7-1" }))).toBe(false);
  });
});

describe("upgrading a version 1 sale", () => {
  // A payload as a phone on the first release queued it. It never changes:
  // a phone that has not updated must always get its sales in (design 7.10).
  const FROZEN_V1 = {
    lines: [
      {
        id: id(11),
        lineTotal: "9000",
        name: "Milo 400g",
        quantity: "2000",
        unitPrice: "4500",
        variantId: id(31),
      },
      {
        id: id(12),
        lineTotal: "13",
        name: "Sugar",
        quantity: "250",
        unitPrice: "50",
        variantId: id(32),
      },
    ],
    number: "K7-000001",
    saleId: id(1),
    staffId: id(61),
    tenders: [{ amount: "9013", id: id(41), method: "CASH" }],
    total: "9013",
  };

  it("reads it as the same sale: same lines, same money, sold by the base unit for cash", () => {
    const v1 = zSaleRecord.parse(FROZEN_V1);
    expect(checkSaleRecord(v1)).toBeNull();
    const v2 = upgradeSaleRecord(v1);
    expect(checkSaleRecord2(v2)).toBeNull();
    expect(v2).toMatchObject({
      customerId: null,
      kind: "BASKET",
      number: "K7-000001",
      overrideId: null,
      saleId: id(1),
      staffId: id(61),
      total: 9013n,
    });
    expect(
      v2.lines.map((row) => [
        row.count,
        row.factor,
        row.discount,
        row.unitId,
        row.lineTotal,
      ]),
    ).toEqual([
      [2000n, 1000n, 0n, null, 9000n],
      [250n, 1000n, 0n, null, 13n],
    ]);
    expect(v2.tenders).toEqual([
      { amount: 9013n, id: id(41), method: "CASH", reference: null },
    ]);
    // What it comes to is itself a valid version 2 record.
    expect(
      zSaleRecord2.safeParse(
        JSON.parse(
          JSON.stringify(v2, (_k, v: unknown) =>
            typeof v === "bigint" ? v.toString() : v,
          ),
        ),
      ).success,
    ).toBe(true);
  });
});

describe("products attached to a sale recorded as an amount", () => {
  const sold = (
    n: number,
    count: string,
    lineTotal: string,
    discount = "0",
  ) => ({
    count,
    discount,
    factor: "1000",
    id: id(n),
    lineTotal,
    name: "Milo 400g, piece",
    unitId: id(50),
    unitPrice: "4500",
    variantId: id(60),
  });
  const check = (total: bigint, lines: ReturnType<typeof sold>[]) =>
    checkAttachment(
      Money.of(total),
      zAttachInput.parse({ id: id(99), lines }).lines,
    );

  it("must come to the sale exactly, each line agreeing with itself", () => {
    expect(check(9000n, [sold(1, "2000", "9000")])).toBeNull();
    expect(
      check(9000n, [sold(1, "1000", "4500"), sold(2, "1500", "4500", "2250")]),
    ).toBeNull();
    expect(check(9000n, [sold(1, "1000", "4500")])).toBe("AMOUNT_MISMATCH");
    expect(check(9000n, [sold(1, "2000", "9001")])).toBe("AMOUNT_MISMATCH");
    expect(
      check(9000n, [sold(1, "1000", "4500"), sold(1, "1000", "4500")]),
    ).toBe("VALIDATION_FAILED");
    expect(zAttachInput.safeParse({ id: id(99), lines: [] }).success).toBe(
      false,
    );
  });
});

describe("a sale that carries tax", () => {
  const RATES = [
    { id: id(71), name: "VAT", rateBp: 1500 },
    { id: id(72), name: "GETFund Levy", rateBp: 250 },
    { id: id(73), name: "NHIL", rateBp: 250 },
  ];
  /** The parts a phone sends for an amount: worked out by the one function both ends share. */
  const partsOf = (amount: bigint, inclusive: boolean) =>
    taxOf(Money.of(amount), RATES, inclusive).parts.map(taxPartToWire);
  const check = (change: object) =>
    checkSaleRecord2(zSaleRecord2.parse(sale(change)));

  it("adds the tax on top of each line where prices do not hold it", () => {
    // 2 at GHS 45.00 is GHS 90.00, and 20% on top is GHS 18.00.
    const taxed = {
      lines: [line({ lineTotal: "10800", taxParts: partsOf(9000n, false) })],
      taxInclusive: false,
      tenders: [cash("10800")],
      total: "10800",
    };
    expect(check(taxed)).toBeNull();
    // The line's total without its tax, or with the wrong tax, is refused.
    expect(
      check({ ...taxed, lines: [line({ taxParts: partsOf(9000n, false) })] }),
    ).toBe("AMOUNT_MISMATCH");
    const [vat, ...levies] = partsOf(9000n, false);
    expect(
      check({
        ...taxed,
        lines: [
          line({
            lineTotal: "10800",
            taxParts: [{ ...vat, amount: "1349" }, ...levies],
          }),
        ],
      }),
    ).toBe("AMOUNT_MISMATCH");
  });

  it("finds the tax inside each line where prices hold it", () => {
    expect(
      check({ lines: [line({ taxParts: partsOf(9000n, true) })] }),
    ).toBeNull();
    // Parts worked out as if added on top do not agree with a price that holds them.
    expect(check({ lines: [line({ taxParts: partsOf(9000n, false) })] })).toBe(
      "AMOUNT_MISMATCH",
    );
    // The same rule twice on one line is refused.
    const [vat] = partsOf(9000n, true);
    expect(check({ lines: [line({ taxParts: [vat, vat] })] })).toBe(
      "AMOUNT_MISMATCH",
    );
  });

  it("holds the tax of a sale that is only an amount in the amount, and never on attached lines", () => {
    const amount = {
      kind: "AMOUNT_ONLY",
      lines: [],
      taxParts: partsOf(9000n, true),
    };
    expect(check(amount)).toBeNull();
    expect(check({ ...amount, taxParts: partsOf(9000n, false) })).toBe(
      "AMOUNT_MISMATCH",
    );
    // A basket's tax is on its lines, never on the sale.
    expect(check({ taxParts: partsOf(9000n, true) })).toBe("AMOUNT_MISMATCH");
    const attached = zAttachInput.parse({
      id: id(81),
      lines: [line({ taxParts: partsOf(9000n, true) })],
    });
    expect(checkAttachment(Money.of(9000n), attached.lines)).toBe(
      "AMOUNT_MISMATCH",
    );
  });

  it("agrees between the phone and the server on random baskets (parity)", () => {
    let seed = 7_230_000;
    const next = (below: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % below;
    };
    for (let round = 0; round < 2_000; round++) {
      const inclusive = next(2) === 0;
      const rates = RATES.slice(0, 1 + next(3)).map((rate) => ({
        ...rate,
        rateBp: 1 + next(2_500),
      }));
      // The phone's side: each line priced and taxed by the shared functions.
      const lines = Array.from({ length: 1 + next(5) }, (_, index) => {
        const count = BigInt(1 + next(12_000));
        const unitPrice = BigInt(1 + next(500_000));
        const gross = (unitPrice * count + 500n) / 1000n;
        const discount = gross === 0n ? 0n : BigInt(next(Number(gross) + 1));
        const net = gross - discount;
        // One line in five is exempt: it names no rule.
        const taxed = next(5) === 0 ? [] : rates;
        const tax = taxOf(Money.of(net), taxed, inclusive);
        return {
          ...line({
            count: count.toString(),
            discount: discount.toString(),
            id: id(100 + index),
            lineTotal: (inclusive ? net : net + tax.tax).toString(),
            taxParts: tax.parts.map(taxPartToWire),
            unitPrice: unitPrice.toString(),
          }),
        };
      });
      const total = lines
        .reduce((sum, one) => sum + BigInt(one.lineTotal), 0n)
        .toString();
      // The server's side: the record parsed and checked as it arrives.
      const record = zSaleRecord2.parse(
        sale({ lines, taxInclusive: inclusive, tenders: [cash(total)], total }),
      );
      expect(checkSaleRecord2(record)).toBeNull();
      for (const one of record.lines) {
        const worked = lineWithTax(one, inclusive);
        expect(worked.total).toBe(one.lineTotal);
        expect(
          worked.tax.parts.reduce((sum, part) => sum + part.amount, 0n),
        ).toBe(worked.tax.tax);
      }
    }
  });
});

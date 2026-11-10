import { describe, expect, it } from "vitest";

import { Money } from "./amounts";
import {
  checkAttachment,
  checkSaleRecord2,
  type SaleRecord2Wire,
  upgradeSaleRecord,
  zAttachInput,
  zSaleRecord2,
} from "./sale-record";
import { checkSaleRecord, zSaleRecord } from "./sync";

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

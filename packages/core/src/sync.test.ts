import { describe, expect, it } from "vitest";

import { newId } from "./codes";
import { zPayStart } from "./payments";
import { checkSaleRecord, zDigitalSale, zSaleRecord, zSyncPush } from "./sync";

const line = (unitPrice: string, quantity: string, lineTotal: string) => ({
  id: newId(),
  variantId: newId(),
  name: "Milo 400g",
  quantity,
  unitPrice,
  lineTotal,
});
const record = (
  lines: ReturnType<typeof line>[],
  total: string,
  cash = total,
) => ({
  saleId: newId(),
  number: "K7-000123",
  lines,
  tenders: [{ id: newId(), method: "CASH", amount: cash }],
  total,
});

describe("zSaleRecord", () => {
  it("reads money and quantity from strings of digits", () => {
    const sale = zSaleRecord.parse(
      record([line("4500", "2000", "9000")], "9000"),
    );
    expect(sale.total).toBe(9000n);
    expect(sale.lines[0]?.quantity).toBe(2000n);
  });

  it("refuses floats, unknown keys and a malformed sale number", () => {
    const good = record([line("4500", "1000", "4500")], "4500");
    expect(zSaleRecord.safeParse({ ...good, total: "45.00" }).success).toBe(
      false,
    );
    expect(zSaleRecord.safeParse({ ...good, extra: 1 }).success).toBe(false);
    expect(zSaleRecord.safeParse({ ...good, number: "000123" }).success).toBe(
      false,
    );
    expect(zSaleRecord.safeParse({ ...good, lines: [] }).success).toBe(false);
  });
});

describe("checkSaleRecord", () => {
  const parsed = (input: unknown) => zSaleRecord.parse(input);

  it("accepts a sale whose lines, total and tenders agree", () => {
    const sale = parsed(
      record([line("4500", "2000", "9000"), line("50", "250", "13")], "9013"),
    );
    expect(checkSaleRecord(sale)).toBeNull();
  });

  it("refuses a line that is not price times quantity", () => {
    const sale = parsed(record([line("4500", "2000", "8000")], "8000"));
    expect(checkSaleRecord(sale)).toBe("AMOUNT_MISMATCH");
  });

  it("refuses a total that is not the sum of the lines", () => {
    const sale = parsed(record([line("4500", "1000", "4500")], "4000"));
    expect(checkSaleRecord(sale)).toBe("AMOUNT_MISMATCH");
  });

  it("refuses tenders that do not add up to the total", () => {
    const sale = parsed(record([line("4500", "1000", "4500")], "4500", "4000"));
    expect(checkSaleRecord(sale)).toBe("AMOUNT_MISMATCH");
  });
});

describe("zSyncPush", () => {
  const op = (seq: number) => ({
    opId: newId(),
    seq,
    type: "sale.record",
    schemaVersion: 1,
    occurredAt: "2026-11-10T09:30:00.000Z",
    payload: { anything: true },
  });

  it("takes a batch without judging each payload, so one bad operation cannot sink the rest", () => {
    expect(zSyncPush.parse({ ops: [op(1), op(2)] }).ops).toHaveLength(2);
  });

  it("refuses an empty batch, more than 100 operations, and a time that is not ISO", () => {
    expect(zSyncPush.safeParse({ ops: [] }).success).toBe(false);
    const many = Array.from({ length: 101 }, (_, i) => op(i + 1));
    expect(zSyncPush.safeParse({ ops: many }).success).toBe(false);
    expect(
      zSyncPush.safeParse({ ops: [{ ...op(1), occurredAt: "yesterday" }] })
        .success,
    ).toBe(false);
  });
});

describe("zDigitalSale", () => {
  const digital = (method: string) => ({
    ...record([line("4500", "2000", "9000")], "9000"),
    tenders: [{ id: newId(), method, amount: "9000" }],
  });

  it("takes one QR tender, and the same checks as a cash sale apply", () => {
    const sale = zDigitalSale.parse(digital("QR"));
    expect(checkSaleRecord(sale)).toBeNull();
    expect(
      checkSaleRecord(
        zDigitalSale.parse({
          ...digital("QR"),
          tenders: [{ id: newId(), method: "QR", amount: "8000" }],
        }),
      ),
    ).toBe("AMOUNT_MISMATCH");
  });

  it("keeps cash and digital apart: neither schema reads the other's sale", () => {
    expect(zDigitalSale.safeParse(digital("CASH")).success).toBe(false);
    expect(zSaleRecord.safeParse(digital("QR")).success).toBe(false);
  });
});

describe("zPayStart", () => {
  it("normalises the payer's number and takes a known network", () => {
    expect(zPayStart.parse({ msisdn: "024 123 4567", network: "MTN" })).toEqual(
      { msisdn: "+233241234567", network: "MTN" },
    );
  });

  it("reads the network from the number when the customer does not name one", () => {
    for (const [msisdn, network] of [
      ["024 123 4567", "MTN"],
      ["0591234567", "MTN"],
      ["0201234567", "TELECEL"],
      ["+233501234567", "TELECEL"],
      ["0271234567", "AT"],
      ["0561234567", "AT"],
    ] as const)
      expect(zPayStart.parse({ msisdn })).toMatchObject({ network });
    // Someone who moved network and kept their number says so.
    expect(
      zPayStart.parse({ msisdn: "0241234567", network: "TELECEL" }),
    ).toMatchObject({ network: "TELECEL" });
  });

  it("refuses a number that is not Ghanaian and a network it does not know", () => {
    expect(
      zPayStart.safeParse({ msisdn: "12345", network: "MTN" }).success,
    ).toBe(false);
    expect(
      zPayStart.safeParse({ msisdn: "0241234567", network: "GLO" }).success,
    ).toBe(false);
  });
});

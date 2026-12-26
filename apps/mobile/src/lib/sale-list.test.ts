import type { SaleRow } from "@omari/core";

import { describe, expect, it } from "vitest";

import { byDay, merged, soldWords } from "./sale-list";
import type { LocalSale } from "./sales";

const local = (change: Partial<LocalSale>): LocalSale => ({
  id: "a",
  items: { first: "Milo 400g, piece", more: 0 },
  methods: ["CASH"],
  number: "K7-000001",
  occurredAt: "2026-12-26T09:00:00.000Z",
  payState: null,
  payToken: null,
  receiptToken: null,
  rejectCode: null,
  seller: "Kofi",
  sync: "synced",
  total: "4500",
  ...change,
});
const shop = (change: Partial<SaleRow>): SaleRow => ({
  branchId: "b",
  byCustomer: false,
  customer: null,
  flags: [],
  id: "s",
  items: { first: "Gari 1kg, piece", more: 2 },
  kind: "BASKET",
  methods: ["QR"],
  needsDetails: false,
  number: "A2-000009",
  occurredAt: "2026-12-26T08:00:00.000Z",
  seller: "Ama",
  status: "COMPLETED",
  total: "9000",
  ...change,
});

describe("the list of sales", () => {
  it("says what was sold, and a quick sale for an amount alone", () => {
    expect(soldWords({ first: "Gari 1kg, carton", more: 2 })).toBe(
      "Gari 1kg, carton and 2 more",
    );
    expect(soldWords(null)).toBe("Quick sale");
  });

  it("joins the shop's sales with what only this phone has, each once, newest first", () => {
    const list = merged(
      [
        local({ id: "s", sync: "synced" }),
        local({ id: "new", sync: "waiting" }),
        local({
          id: "pay",
          occurredAt: "2026-12-26T07:00:00.000Z",
          payState: "PAYABLE",
        }),
      ],
      [
        shop({}),
        shop({
          id: "gone",
          occurredAt: "2026-12-25T08:00:00.000Z",
          status: "EXPIRED",
        }),
      ],
    );
    expect(list.map((one) => [one.id, one.status, one.paid])).toEqual([
      ["new", "Not synced", true],
      ["s", "Mobile money", true],
      ["pay", "Waiting", false],
      ["gone", "Not paid", false],
    ]);
    expect(
      byDay(list, new Date("2026-12-26T12:00:00.000Z")).map((one) => [
        one.day,
        one.sales.length,
      ]),
    ).toEqual([
      ["Today", 3],
      ["Yesterday", 1],
    ]);
  });
});

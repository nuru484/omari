import type { CustomerInvoiceView, SellableRow } from "@omari/core";

import { describe, expect, it } from "vitest";

import {
  addItem,
  createInvoices,
  draftOfInvoice,
  draftProblem,
  emptyInvoice,
  invoiceBody,
  type InvoiceDraft,
  lineNet,
} from "./invoices";

const NOW = new Date("2026-12-27T10:00:00.000Z");
const milo: SellableRow = {
  baseUnit: "piece",
  imageUrl: null,
  name: "Milo 400g",
  onHand: "36000",
  price: "104550",
  unit: "carton",
  unitId: "u1",
};
const draft = (change: Partial<InvoiceDraft> = {}): InvoiceDraft => ({
  ...emptyInvoice("INVOICE", NOW),
  customer: { id: "c1", name: "Ama" },
  lines: addItem([], milo),
  ...change,
});

describe("an invoice as it is typed", () => {
  it("counts the same product up, at its price", () => {
    const twice = addItem(addItem([], milo), milo);
    expect(twice).toHaveLength(1);
    expect(twice[0]).toMatchObject({ count: "2", price: "1045.50" });
    expect(twice[0] && lineNet(twice[0])).toBe(209_100n);
  });

  it("says the first thing that stops it", () => {
    const today = "2026-12-27";
    const says = (change: Partial<InvoiceDraft>) =>
      draftProblem(draft(change), today);
    expect(says({})).toBeUndefined();
    expect(says({ customer: null })).toContain("customer");
    expect(says({ lines: [] })).toContain("at least one");
    expect(says({ dueOn: "31/1/2027" })).toContain("year-month-day");
    expect(says({ dueOn: "2026-12-26" })).toContain("passed");
    const [line] = draft().lines;
    for (const change of [{ count: "0" }, { name: " " }, { discount: "9999" }])
      expect(says({ lines: line ? [{ ...line, ...change }] : [] })).toContain(
        "red",
      );
  });

  it("is sent in pesewas, and gives back what the phone does not show", () => {
    const before = {
      branchId: "b1",
      customer: { address: null, name: "Ama", tin: "C001" },
      customerId: "c1",
      dueOn: "2027-01-10",
      id: "i1",
      kind: "INVOICE",
      lines: [
        {
          count: "1500",
          discount: "250",
          id: "l1",
          lineTotal: "0",
          name: "Rice",
          unit: "kg",
          unitId: null,
          unitPrice: "123456",
        },
      ],
      note: null,
      reference: "PO-1",
      terms: "14 days",
    } as unknown as CustomerInvoiceView;
    expect(invoiceBody(draftOfInvoice(before), "other", before)).toMatchObject({
      branchId: "b1",
      customerTin: "C001",
      lines: [{ count: "1500", discount: "250", unitPrice: "123456" }],
      reference: "PO-1",
      terms: "14 days",
    });
    expect(invoiceBody(draft(), "b2")).toMatchObject({
      branchId: "b2",
      lines: [{ count: "1000", discount: "0", unitPrice: "104550" }],
    });
  });

  it("asks the server at its own addresses", async () => {
    const asked: string[] = [];
    const api = createInvoices({
      request: (method, path) => {
        asked.push(`${method} ${path}`);
        return Promise.resolve({});
      },
    });
    await api.list("s", { kind: "QUOTE" });
    await api.move("s", "i", "issue");
    await api.items("s", "b", " milo ");
    expect(asked).toEqual([
      "GET /businesses/s/invoices?kind=QUOTE",
      "POST /businesses/s/invoices/i/issue",
      "GET /businesses/s/sales/sellable?branchId=b&search=milo",
    ]);
  });
});

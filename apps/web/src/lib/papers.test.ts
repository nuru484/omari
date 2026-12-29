import {
  type ChargePaper,
  deliveryTotal,
  type ReceiptLineView,
  type ReceiptView,
} from "@omari/core";
import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/(pay)/pay/[token]/pdf/route";

import { deliveryPdf } from "./delivery-pdf";

const line: ReceiptLineView = {
  averageCost: "38500",
  baseQuantity: "110000",
  baseUnit: "piece",
  batch: { expiresOn: "2027-01-08", id: "b", number: "LOT-1706" },
  cost: "38500",
  count: "110000",
  id: "1",
  onHand: "147000",
  product: "Royal Aroma Rice 25kg",
  unit: "piece",
  variant: null,
  variantId: "v",
};
const delivery: ReceiptView = {
  branchId: "b1",
  by: "Ibrahim Sule",
  id: "r1",
  lines: [line],
  note: "Two cartons came open; the driver took them back.",
  paid: null,
  paidBy: null,
  receivedAt: "2026-12-09T07:07:00.000Z",
  receivedOn: "2026-12-09",
  reference: "WB-2041",
  supplier: "Melcom Wholesale, Adabraka",
  supplierId: null,
};
const shop = { branch: "Aboabo", name: "Bundana" };

describe("a delivery as a PDF", () => {
  it("is one page for a few items and says its headings again on the next for many", async () => {
    const few = await PDFDocument.load(await deliveryPdf(delivery, shop));
    expect(few.getPageCount()).toBe(1);
    expect(few.getTitle()).toBe(
      "Stock receipt, Melcom Wholesale, Adabraka, 9 December 2026",
    );
    const many = await deliveryPdf(
      { ...delivery, lines: Array.from({ length: 60 }, () => line) },
      shop,
    );
    expect((await PDFDocument.load(many)).getPageCount()).toBeGreaterThan(2);
  });

  it("is drawn with no costs, no supplier, or part of it paid", async () => {
    for (const change of [
      { lines: [{ ...line, cost: null }], supplier: null },
      { paid: "100000", paidBy: "CASH" as const },
    ])
      await expect(
        deliveryPdf({ ...delivery, ...change }, shop),
      ).resolves.toBeInstanceOf(Uint8Array);
  });

  it("comes to each cost times how many came, leaving out a cost not given", () => {
    expect(deliveryTotal([line, { ...line, cost: null }])).toBe(4_235_000n);
  });
});

const TOKEN = "0123456789abcdefghijkl";
const charge: ChargePaper = {
  amount: "49900",
  business: { name: "Bundana", tin: null },
  contact: null,
  covers: { from: "2027-01-05T10:00:00.000Z", to: "2027-02-05T10:00:00.000Z" },
  createdAt: "2026-12-29T10:00:00.000Z",
  item: "Business Plus plan, one month",
  number: "P-120394",
  paidAt: null,
  paidBy: null,
  state: "OPEN",
};
const ask = (answer: ChargePaper | null, of = "") => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(
      answer ? Response.json(answer) : new Response("{}", { status: 404 }),
    ),
  );
  return GET(new Request(`http://omari.test/pay/${TOKEN}/pdf${of}`), {
    params: Promise.resolve({ token: TOKEN }),
  });
};

describe("what a business pays Omari, as papers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const titleOf = async (response: Response) =>
    (await PDFDocument.load(await response.arrayBuffer())).getTitle();

  it("is an invoice, and a receipt only once it is paid", async () => {
    const open = await ask(charge);
    expect(open.headers.get("content-type")).toBe("application/pdf");
    expect(open.headers.get("content-disposition")).toContain(
      "Omari-invoice-P-120394.pdf",
    );
    expect(await titleOf(open)).toBe("Invoice P-120394, Omari");
    expect((await ask(charge, "?of=receipt")).status).toBe(404);

    const paid = await ask(
      {
        ...charge,
        paidAt: "2027-01-02T10:00:00.000Z",
        paidBy: { from: "024 *** 4567", network: "MTN", reference: "T-1" },
        state: "PAID",
      },
      "?of=receipt",
    );
    expect(paid.status).toBe(200);
    expect(await titleOf(paid)).toBe("Receipt P-120394, Omari");
  });

  it("is not found where the link opens no such thing", async () => {
    expect((await ask(null)).status).toBe(404);
  });
});

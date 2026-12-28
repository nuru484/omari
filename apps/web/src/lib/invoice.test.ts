import type { InvoiceState, PublicInvoice } from "@omari/core";

import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";

import { invoicePdf } from "./invoice-pdf";
import { payInvoicePath, readInvoice } from "./pay-api";
import { invoicePage, notFoundPage } from "./pay-html";

const TOKEN = "0123456789abcdefghijkl";
const invoice: PublicInvoice = {
  branch: "Madina",
  brand: {
    contactPhone: "+233302123456",
    logoUrl: "/pictures/logo.png",
    tagline: "Fresh every day",
  },
  business: "Akosua's Supermarket",
  customer: { address: "Osu, Accra", name: "Ama <Mensah>", tin: "C001" },
  discount: "500",
  dueOn: "2027-01-10",
  issuedOn: "2026-12-27",
  kind: "INVOICE",
  left: "30000",
  lines: [
    {
      count: "10000",
      discount: "500",
      id: "1",
      lineTotal: "44500",
      name: "Milo 400g",
      unit: "piece",
      unitId: "u1",
      unitPrice: "4500",
    },
  ],
  note: "Thank you.\nCome again.",
  number: "INV-0001",
  paid: "14500",
  payable: true,
  reference: "PO-118",
  state: "PART_PAID",
  tax: {
    inclusive: true,
    parts: [{ amount: "5804", name: "VAT", rateBp: 1500 }],
    total: "5804",
  },
  terms: "Within 14 days",
  tin: "C0012345678",
  total: "44500",
};
const dom = (html: string) =>
  new DOMParser().parseFromString(html, "text/html");
const text = (html: string) => dom(html).body.textContent;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the page a customer opens", () => {
  it("asks for what is left, and says how it came to that", () => {
    const page = invoicePage(invoice, TOKEN);
    const said = text(page);
    for (const words of [
      "INVOICE",
      "Akosua's Supermarket",
      "Fresh every day",
      "TIN C0012345678",
      "NumberINV-0001",
      "Due10 January 2027",
      "Your orderPO-118",
      "Bill to",
      "Part of this invoice is paid.",
      "Pay GHS 300.00 with mobile money",
      "Less GHS 5.00",
      "VAT, 15% (in the prices)GHS 58.04",
      "TotalGHS 445.00",
      "PaidGHS 145.00",
      "Left to payGHS 300.00",
      "Within 14 days",
    ])
      expect(said).toContain(words);
    const form = dom(page).querySelector("form");
    expect(form?.getAttribute("action")).toBe(`/i/${TOKEN}/pay`);
    // A name is words, never markup.
    expect(said).toContain("Ama <Mensah>");
    expect(dom(page).querySelector("mensah")).toBeNull();
  });

  it("offers no way to pay a quote, or what is paid or cancelled", () => {
    const stands = (state: InvoiceState, change: Partial<PublicInvoice> = {}) =>
      invoicePage(
        { ...invoice, left: "0", payable: false, state, ...change },
        TOKEN,
      );
    expect(text(stands("PAID"))).toContain("This invoice is paid");
    expect(text(stands("VOID"))).toContain("nothing to pay");
    const quote = stands("SENT", { kind: "QUOTE", number: "QUO-0001" });
    expect(text(quote)).toContain("Quote for");
    expect(text(quote)).toContain("Good until10 January 2027");
    for (const page of [stands("PAID"), stands("VOID"), quote])
      expect(dom(page).querySelector("form")).toBeNull();
  });

  it("says so when it cannot be paid just now, or opens nothing", () => {
    expect(text(invoicePage(invoice, TOKEN))).not.toContain("cannot be paid");
    expect(text(invoicePage(invoice, TOKEN, true))).toContain("cannot be paid");
    expect(text(notFoundPage("invoice"))).toContain("does not work");
  });
});

describe("an invoice as a PDF", () => {
  const open = async (change: Partial<PublicInvoice> = {}, logo?: Uint8Array) =>
    PDFDocument.load(await invoicePdf({ ...invoice, ...change }, logo));

  it("is one page, named for what it is, and runs on for a long one", async () => {
    const one = await open();
    expect(one.getPageCount()).toBe(1);
    expect(one.getTitle()).toBe("Invoice INV-0001, Akosua's Supermarket");
    const [line] = invoice.lines;
    const long = await open({
      lines: Array.from({ length: 60 }, (_, at) => ({
        ...line,
        count: "1000",
        discount: "0",
        id: String(at),
        lineTotal: "4500",
        name: "Something with a long name that needs more than one line to say in full",
        unit: "piece",
        unitId: null,
        unitPrice: "4500",
      })),
    });
    expect(long.getPageCount()).toBeGreaterThan(2);
  });

  it("is made whatever is missing or strangely named, with a logo that cannot be read", async () => {
    const bare = await open(
      {
        business: "Ɔdɔ 市場",
        customer: { address: null, name: "🛒", tin: null },
        discount: "0",
        issuedOn: null,
        kind: "QUOTE",
        note: null,
        number: "QUO-0002",
        paid: "0",
        reference: null,
        state: "SENT",
        tax: null,
        terms: null,
        tin: null,
      },
      new Uint8Array([1, 2, 3]),
    );
    expect(bare.getTitle()).toContain("Quote QUO-0002");
    for (const state of ["PAID", "VOID"] as const)
      expect((await open({ left: "0", state })).getPageCount()).toBe(1);
  });
});

describe("reading and paying one", () => {
  const answer = (status: number, body: unknown = {}) => {
    const fetched = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(body), { status })),
    );
    vi.stubGlobal("fetch", fetched);
    return fetched;
  };
  const request = new Request("http://omari.test/i");

  it("never asks for a token that is not one", async () => {
    const fetched = answer(200, invoice);
    expect(await readInvoice("../console")).toBeNull();
    expect(await payInvoicePath(request, "../console")).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("tells one that is not there from a server in trouble", async () => {
    answer(200, invoice);
    expect(await readInvoice(TOKEN)).toEqual(invoice);
    answer(404);
    expect(await readInvoice(TOKEN)).toBeNull();
    answer(500);
    await expect(readInvoice(TOKEN)).rejects.toThrow("500");
  });

  it("leads on to the payment, or nowhere when it is refused", async () => {
    answer(201, { payPath: "/pay/abc" });
    expect(await payInvoicePath(request, TOKEN)).toBe("/pay/abc");
    answer(409);
    expect(await payInvoicePath(request, TOKEN)).toBeNull();
  });
});

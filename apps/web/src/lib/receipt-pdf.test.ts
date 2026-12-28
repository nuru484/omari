import type { SaleReceiptView } from "@omari/core";

import { plainLetters, wrap } from "@omari/paper";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { receiptPdf } from "./receipt-pdf";

const receipt: SaleReceiptView = {
  brand: {
    contactPhone: "+233302123456",
    logoUrl: null,
    tagline: "Fresh every day",
  },
  branch: "Madina",
  business: "Akosua's Supermarket",
  footer: "Thank you",
  lines: [{ count: "2000", lineTotal: "9000", name: "Milo 400g, piece" }],
  number: "K7-000001",
  occurredAt: "2026-12-26T09:57:00.000Z",
  phone: null,
  tax: null,
  tenders: [{ amount: "9000", method: "CASH", verified: false }],
  tin: null,
  total: "9000",
};

describe("a receipt as a PDF", () => {
  it("opens, on one A5 page, and runs on to more for a long sale", async () => {
    const one = await PDFDocument.load(await receiptPdf(receipt));
    expect(one.getPageCount()).toBe(1);
    expect(one.getTitle()).toBe("Receipt K7-000001, Akosua's Supermarket");
    const long = await receiptPdf({
      ...receipt,
      lines: Array.from({ length: 40 }, () => ({
        count: "1000",
        lineTotal: "100",
        name: "Something with a long name that needs more than one line to say",
      })),
    });
    expect((await PDFDocument.load(long)).getPageCount()).toBeGreaterThan(2);
  });

  it("is made whatever a shop or a product is called", async () => {
    expect(plainLetters("Ɛno Yaa ₵5 市場")).toBe("Eno Yaa GHS 5 ??");
    await expect(
      receiptPdf({ ...receipt, business: "Ɔdɔ 市場 🛒", branch: "" }),
    ).resolves.toBeInstanceOf(Uint8Array);
  });

  it("breaks words to the space there is", () => {
    const measure = (text: string) => text.length;
    expect(wrap("one two three", 7, measure)).toEqual(["one two", "three"]);
    expect(wrap("abcdefghij", 4, measure)).toEqual(["abcd", "efgh", "ij"]);
  });
});

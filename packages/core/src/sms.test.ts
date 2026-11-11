import { describe, expect, it } from "vitest";

import { receiptSmsText, zReceiptSettings } from "./sales-view";
import { shortName, smsStats, tidySms } from "./sms";

describe("how a text message is counted", () => {
  it("fits 160 plain characters in one part, and 153 a part beyond that", () => {
    expect(smsStats("")).toMatchObject({ encoding: "GSM7", segments: 0 });
    expect(smsStats("A".repeat(160))).toMatchObject({
      segments: 1,
      unitsLeft: 0,
    });
    expect(smsStats("A".repeat(161)).segments).toBe(2);
    expect(smsStats("A".repeat(306)).segments).toBe(2);
    expect(smsStats("A".repeat(307)).segments).toBe(3);
    expect(
      smsStats("Sale K7-000123: GHS 45.00 paid. Thank you!"),
    ).toMatchObject({ encoding: "GSM7", segments: 1, units: 42 });
  });

  it("counts a line break and the extended characters as two", () => {
    expect(smsStats("a\nb").units).toBe(4);
    expect(smsStats("[10% off] {today}").units).toBe(21);
    expect(smsStats("€").units).toBe(2);
  });

  it("sends anything outside the alphabet as Unicode, 70 characters a part", () => {
    expect(smsStats("Akwaaba ɛ")).toMatchObject({
      encoding: "UCS2",
      segments: 1,
      units: 9,
    });
    expect(smsStats("ɔ".repeat(70)).segments).toBe(1);
    expect(smsStats("ɔ".repeat(71)).segments).toBe(2);
    expect(smsStats("ɔ".repeat(135)).segments).toBe(3);
    // The cedi sign alone turns a plain message into Unicode.
    expect(smsStats("Pay \u20B55").encoding).toBe("UCS2");
  });
});

describe("a text made plain before it is counted", () => {
  it("replaces what a keyboard adds by itself, and keeps real letters", () => {
    expect(tidySms(" It\u2019s \u201Chere\u201D \u2014 GH\u20B55\u2026 ")).toBe(
      'It\'s "here" - GHS5...',
    );
    expect(smsStats(tidySms("Pay \u20B55 today")).encoding).toBe("GSM7");
    expect(tidySms("Yɛ da wo ase")).toBe("Yɛ da wo ase");
    expect(tidySms("one\r\ntwo")).toBe("one\ntwo");
  });
});

describe("a name cut to fit a message", () => {
  it("ends at a word where one is near, and is left alone when it fits", () => {
    const long =
      "Adwoa and Daughters Provisions and General Merchandise Enterprise, Makola";
    expect(shortName("Adwoa's Provisions", 25)).toBe("Adwoa's Provisions");
    expect(shortName(long, 25)).toBe("Adwoa and Daughters");
    expect(shortName(long, 30)).toBe("Adwoa and Daughters Provisions");
    expect(shortName("Supercalifragilisticexpialidocious Shop", 12)).toBe(
      "Supercalifra",
    );
    expect(shortName("Kofi & Sons Trading", 7)).toBe("Kofi");
  });
});

describe("a receipt's text", () => {
  const url = `https://pay.omari.example/r/${"a".repeat(22)}`;
  it("says who from, how much, which sale and where to open it", () => {
    expect(
      receiptSmsText({
        business: "Adwoa's Provisions",
        number: "K7-000123",
        total: "GHS 45.00",
        url,
      }),
    ).toBe(
      `Receipt from Adwoa's Provisions: GHS 45.00, sale K7-000123. ${url}`,
    );
  });

  it("stays one part whatever the business is called, and keeps the whole link", () => {
    const text = receiptSmsText({
      business:
        "Adwoa and Daughters Provisions and General Merchandise Enterprise, Makola",
      number: "K7-000123",
      total: "GHS 1,250,000.50",
      url,
    });
    expect(smsStats(tidySms(text)).segments).toBe(1);
    expect(text.endsWith(url)).toBe(true);
    expect(text).toContain("Receipt from Adwoa and Daughters Provisions:");
  });
});

describe("receipt settings", () => {
  it("tidy the foot line, and read an empty one as none", () => {
    expect(
      zReceiptSettings.parse({
        footer: "  No returns \n after 7 days ",
        sms: true,
      }),
    ).toEqual({ footer: "No returns after 7 days", sms: true });
    expect(zReceiptSettings.parse({ footer: "   ", sms: false })).toEqual({
      footer: null,
      sms: false,
    });
    expect(
      zReceiptSettings.parse({ footer: null, sms: false }).footer,
    ).toBeNull();
    expect(
      zReceiptSettings.safeParse({ footer: "x".repeat(161), sms: true })
        .success,
    ).toBe(false);
  });
});

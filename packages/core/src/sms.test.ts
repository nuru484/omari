import { describe, expect, it } from "vitest";

import { smsStats, tidySms } from "./sms";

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

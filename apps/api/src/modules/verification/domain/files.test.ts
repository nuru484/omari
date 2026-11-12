import { describe, expect, it } from "vitest";

import { accepts, sniff } from "./files";

const bytes = (...head: number[]) => Uint8Array.from([...head, 0, 0, 0, 0]);

describe("sniff", () => {
  it.each([
    ["image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0)],
    ["image/png", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
    ["application/pdf", new TextEncoder().encode("%PDF-1.7\n")],
  ])("knows %s by its first bytes", (type, file) => {
    expect(sniff(file)).toBe(type);
  });

  it.each([
    ["an empty file", new Uint8Array()],
    ["a web page", new TextEncoder().encode("<html><script>")],
    ["a program", bytes(0x4d, 0x5a, 0x90)],
    ["a zip archive", bytes(0x50, 0x4b, 0x03, 0x04)],
    ["half a PNG signature", bytes(0x89, 0x50, 0x4e, 0x47)],
  ])("refuses %s", (_what, file) => {
    expect(sniff(file)).toBeNull();
  });
});

describe("accepts", () => {
  it("takes a photo for every kind of document", () => {
    expect(accepts("SELFIE", "image/jpeg")).toBe(true);
    expect(accepts("GHANA_CARD_FRONT", "image/png")).toBe(true);
  });

  it("takes a PDF for a certificate or a Ghana Card, never where a photo is the point", () => {
    expect(accepts("CERTIFICATE", "application/pdf")).toBe(true);
    expect(accepts("GHANA_CARD_FRONT", "application/pdf")).toBe(true);
    expect(accepts("GHANA_CARD_BACK", "application/pdf")).toBe(true);
    expect(accepts("SELFIE", "application/pdf")).toBe(false);
    expect(accepts("TRADING_PLACE", "application/pdf")).toBe(false);
  });
});

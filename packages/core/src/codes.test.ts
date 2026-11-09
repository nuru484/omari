import { describe, expect, it } from "vitest";

import {
  isMerchantCode,
  merchantCode,
  newId,
  newToken,
  saleCode,
} from "./codes";

const many = <T>(make: () => T, n = 2000) => Array.from({ length: n }, make);

describe("newId", () => {
  it("is a UUIDv7 carrying the time it was made", () => {
    const at = Date.UTC(2026, 10, 9, 12, 0, 0, 123);
    const id = newId(at);
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(parseInt(id.replaceAll("-", "").slice(0, 12), 16)).toBe(at);
  });

  it("does not repeat", () => {
    expect(new Set(many(() => newId())).size).toBe(2000);
  });
});

describe("merchant code", () => {
  it("is seven digits with a valid check digit", () => {
    for (const code of many(merchantCode)) {
      expect(code).toMatch(/^[1-9]\d{6}$/);
      expect(isMerchantCode(code)).toBe(true);
    }
  });

  it("checks against the Luhn reference", () => {
    expect(isMerchantCode("7992739871")).toBe(false); // ten digits
    expect(isMerchantCode("1234566")).toBe(true);
    expect(isMerchantCode("1234567")).toBe(false);
  });

  it("catches every single-digit typo and every adjacent swap of different digits", () => {
    const code = "4831509";
    expect(isMerchantCode(code)).toBe(true);
    for (let i = 0; i < 7; i++) {
      for (let d = 0; d <= 9; d++) {
        const typo = code.slice(0, i) + String(d) + code.slice(i + 1);
        if (typo !== code) expect(isMerchantCode(typo)).toBe(false);
      }
    }
    for (let i = 0; i < 6; i++) {
      const a = code[i]!;
      const b = code[i + 1]!;
      // Luhn's one blind spot is 0 and 9 swapped.
      if (a === b || a + b === "09" || a + b === "90") continue;
      expect(isMerchantCode(code.slice(0, i) + b + a + code.slice(i + 2))).toBe(
        false,
      );
    }
  });

  it.each(["", "123456", "12345a6", " 1234566", "12345 66"])(
    "refuses %j",
    (text) => {
      expect(isMerchantCode(text)).toBe(false);
    },
  );
});

describe("sale code", () => {
  it("is six digits and uses the whole range", () => {
    const codes = many(saleCode, 5000);
    for (const code of codes) expect(code).toMatch(/^\d{6}$/);
    const firsts = new Set(codes.map((c) => c[0]));
    expect(firsts.size).toBe(10);
  });
});

describe("token", () => {
  it("is 22 base62 characters and does not repeat", () => {
    const tokens = many(newToken);
    for (const t of tokens) expect(t).toMatch(/^[0-9A-Za-z]{22}$/);
    expect(new Set(tokens).size).toBe(tokens.length);
  });
});

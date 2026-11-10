import { describe, expect, it } from "vitest";

import { DEVICE_CODES, freeDeviceCode } from "./code";

describe("device codes", () => {
  it("are a letter and a digit that cannot be misread, and fit a sale number", () => {
    expect(DEVICE_CODES).toHaveLength(192);
    expect(new Set(DEVICE_CODES).size).toBe(192);
    for (const code of DEVICE_CODES) expect(code).toMatch(/^[A-HJ-NP-Z][2-9]$/);
  });

  it("never hands out a code that is taken", () => {
    const taken = new Set(DEVICE_CODES.slice(0, 191));
    for (let draw = 0; draw < 20; draw++)
      expect(freeDeviceCode(taken)).toBe(DEVICE_CODES[191]);
  });

  it("has none left once every code is taken", () => {
    expect(freeDeviceCode(new Set(DEVICE_CODES))).toBeNull();
  });
});

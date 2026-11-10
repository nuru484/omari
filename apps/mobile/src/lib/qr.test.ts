import { describe, expect, it } from "vitest";

import { qrPath } from "./qr";

describe("qrPath", () => {
  it("draws a pay link as a square grid with a finder pattern in the corner", () => {
    const { path, size } = qrPath(
      "http://192.168.1.20:3000/pay/0123456789abcdefghijkl",
    );
    // Every QR version is 21 modules plus a multiple of four.
    expect((size - 21) % 4).toBe(0);
    expect(size).toBeGreaterThanOrEqual(25);
    // The top row of the top-left finder is seven dark modules from the corner.
    for (let x = 0; x < 7; x++)
      expect(path).toContain(`M${String(x)} 0h1v1h-1z`);
    expect(path).not.toContain("M7 0h1v1h-1z");
  });

  it("gives the same drawing for the same link, and another for another", () => {
    expect(qrPath("a")).toEqual(qrPath("a"));
    expect(qrPath("a").path).not.toBe(qrPath("b").path);
  });
});

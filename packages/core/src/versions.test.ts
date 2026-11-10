import { describe, expect, it } from "vitest";

import { isVersionBelow, zAppVersion } from "./versions";

describe("isVersionBelow", () => {
  it("compares each part as a number, not as text", () => {
    expect(isVersionBelow("1.9.0", "1.10.0")).toBe(true);
    expect(isVersionBelow("1.10.0", "1.9.0")).toBe(false);
    expect(isVersionBelow("2.0.0", "10.0.0")).toBe(true);
  });

  it("is false for the same version, so the minimum itself is allowed", () => {
    expect(isVersionBelow("1.2.3", "1.2.3")).toBe(false);
  });

  it("orders major before minor before patch", () => {
    expect(isVersionBelow("1.9.9", "2.0.0")).toBe(true);
    expect(isVersionBelow("2.0.0", "1.9.9")).toBe(false);
    expect(isVersionBelow("1.2.3", "1.2.4")).toBe(true);
  });

  it("refuses anything that is not three numbers", () => {
    for (const bad of ["1.2", "1.2.3-beta", "v1.2.3", "", "1.2.x", "01.2.3"]) {
      expect(() => isVersionBelow(bad, "1.0.0")).toThrow();
      expect(zAppVersion.safeParse(bad).success).toBe(false);
    }
    expect(zAppVersion.parse("0.1.0")).toBe("0.1.0");
  });
});

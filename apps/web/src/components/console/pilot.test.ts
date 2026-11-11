import { describe, expect, it } from "vitest";

import { share } from "./pilot";

describe("share", () => {
  it("is to one decimal, and never rounded up to a target it did not reach", () => {
    expect(share(98, 100)).toBe("98%");
    expect(share(979, 1000)).toBe("97.9%");
    // 97.99% is not 98%.
    expect(share(9799, 10_000)).toBe("97.9%");
    expect(share(1, 3)).toBe("33.3%");
    expect(share(0, 5)).toBe("0%");
  });
});

import { describe, expect, it } from "vitest";

import { formatDate, formatTime } from "./format";

describe("format", () => {
  it("writes times as 14:05 and dates as 9 Nov 2026", () => {
    const at = new Date(2026, 10, 9, 14, 5);
    expect(formatTime(at)).toBe("14:05");
    expect(formatDate(at)).toBe("9 Nov 2026");
    expect(formatTime(new Date(2026, 0, 1, 0, 0))).toBe("00:00");
  });
});

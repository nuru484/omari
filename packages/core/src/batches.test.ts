import { describe, expect, it } from "vitest";

import { batchState, batchWord } from "./stock";

describe("where a batch stands on a day", () => {
  const today = "2026-11-10";

  it("is expired the day after its last day, and not before", () => {
    expect(batchState("2026-11-09", today)).toEqual({
      days: -1,
      state: "EXPIRED",
    });
    expect(batchState("2026-11-10", today)).toEqual({ days: 0, state: "SOON" });
    expect(batchState("2026-12-10", today)).toEqual({
      days: 30,
      state: "SOON",
    });
    expect(batchState("2026-12-11", today)).toEqual({ days: 31, state: "OK" });
    expect(batchState("2026-12-11", today, 60).state).toBe("SOON");
    expect(batchState(null, today)).toEqual({ days: null, state: "KEEPS" });
  });

  it("is said in plain words", () => {
    expect(batchWord("2026-11-07", today)).toBe("Expired 3 days ago");
    expect(batchWord("2026-11-09", today)).toBe("Expired 1 day ago");
    expect(batchWord("2026-11-10", today)).toBe("Expires today");
    expect(batchWord("2026-11-11", today)).toBe("Expires in 1 day");
    expect(batchWord("2026-11-22", today)).toBe("Expires in 12 days");
    expect(batchWord(null, today)).toBe("Does not expire");
  });
});

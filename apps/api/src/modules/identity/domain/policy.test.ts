import { describe, expect, it } from "vitest";

import {
  challengeIsLive,
  isSteppedUp,
  judgeRefresh,
  OTP_MAX_TRIES,
  overLimit,
  REFRESH_GRACE_MS,
  type RefreshState,
  STEP_UP_TTL_MS,
} from "./policy";

const now = new Date("2026-11-10T10:00:00Z");
const at = (ms: number) => new Date(now.getTime() + ms);

describe("challengeIsLive", () => {
  const live = { attempts: 0, consumedAt: null, expiresAt: at(1) };

  it("holds for an unused, unexpired code with tries left", () => {
    expect(challengeIsLive(live, now)).toBe(true);
  });

  it.each([
    ["none was sent", null],
    ["it was used", { ...live, consumedAt: at(-1) }],
    ["it expired", { ...live, expiresAt: now }],
    ["its tries ran out", { ...live, attempts: OTP_MAX_TRIES }],
  ])("fails when %s", (_why, challenge) => {
    expect(challengeIsLive(challenge, now)).toBe(false);
  });
});

describe("overLimit", () => {
  it("trips when any counted key reaches its limit", () => {
    const limits = { ip: 30, phone: 5 };
    expect(overLimit({ client: 99, ip: 29, phone: 4 }, limits)).toBe(false);
    expect(overLimit({ client: 0, ip: 30, phone: 0 }, limits)).toBe(true);
    expect(overLimit({ client: 0, ip: 0, phone: 5 }, limits)).toBe(true);
  });
});

describe("judgeRefresh", () => {
  const session: RefreshState = {
    expiresAt: at(1_000),
    previousHash: "old",
    refreshHash: "current",
    revokedAt: null,
    rotatedAt: at(-REFRESH_GRACE_MS),
  };

  it("rotates on the current token", () => {
    expect(judgeRefresh(session, "current", now)).toBe("ROTATE");
  });

  it("honours the token just replaced, to the end of the grace period", () => {
    expect(judgeRefresh(session, "old", now)).toBe("GRACE");
  });

  it("treats the replaced token as copied once the grace period has passed", () => {
    const later = { ...session, rotatedAt: at(-REFRESH_GRACE_MS - 1) };
    expect(judgeRefresh(later, "old", now)).toBe("REUSED");
  });

  it("treats any other token as copied", () => {
    expect(judgeRefresh(session, "older", now)).toBe("REUSED");
    expect(judgeRefresh({ ...session, previousHash: null }, "x", now)).toBe(
      "REUSED",
    );
  });

  it("answers nothing for a session that is over, even with the right token", () => {
    expect(
      judgeRefresh({ ...session, revokedAt: at(-1) }, "current", now),
    ).toBe("DEAD");
    expect(judgeRefresh({ ...session, expiresAt: now }, "current", now)).toBe(
      "DEAD",
    );
  });
});

describe("isSteppedUp", () => {
  it("lasts five minutes from the code", () => {
    expect(isSteppedUp(null, now)).toBe(false);
    expect(isSteppedUp(at(-STEP_UP_TTL_MS), now)).toBe(true);
    expect(isSteppedUp(at(-STEP_UP_TTL_MS - 1), now)).toBe(false);
  });
});

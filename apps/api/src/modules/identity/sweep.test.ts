import { newId } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { appDb } from "../../platform/db";
import { sweepIdentity } from "./sweep";

afterAll(() => Promise.all([appDb.$disconnect(), ownerDb.$disconnect()]));

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms);

describe("sweepIdentity", () => {
  it("drops codes after 24 hours and sign-in attempts after 12 months, and keeps newer ones", async () => {
    const phone = `+2335${newId().replace(/\D/g, "").slice(-8)}`;
    const challenge = (createdAt: Date) => ({
      codeHash: "0".repeat(64),
      createdAt,
      expiresAt: createdAt,
      id: newId(),
      phone,
      purpose: "SIGN_UP" as const,
    });
    const attempt = (createdAt: Date) => ({
      createdAt,
      id: newId(),
      phone,
      succeeded: false,
    });
    await ownerDb.otpChallenge.createMany({
      data: [challenge(ago(25 * HOUR)), challenge(ago(23 * HOUR))],
    });
    await ownerDb.loginAttempt.createMany({
      data: [attempt(ago(366 * 24 * HOUR)), attempt(ago(364 * 24 * HOUR))],
    });

    expect(await sweepIdentity(appDb)).toBeGreaterThanOrEqual(2);

    expect(await appDb.otpChallenge.count({ where: { phone } })).toBe(1);
    expect(await appDb.loginAttempt.count({ where: { phone } })).toBe(1);
  });
});

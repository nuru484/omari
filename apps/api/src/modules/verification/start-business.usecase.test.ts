import { afterAll, describe, expect, it } from "vitest";

import { TEST_TERMS } from "../../../test/legal";
import { signedUp } from "../../../test/person";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";
import { startBusiness } from "./start-business.usecase";

const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

const DETAILS = {
  category: "FOOD",
  name: "Auntie Esi's Kitchen",
  network: "TELECEL",
  termsVersion: TEST_TERMS,
} as const;

describe("startBusiness", () => {
  it("leaves the reviewer the two wallet checks: the number was proved at sign-up, and what name the network holds for it", async () => {
    const person = await signedUp(app);

    const { businessId } = await startBusiness(
      { personId: person.personId, phone: person.phone, via: "WEB" },
      DETAILS,
    );

    const checks = await opsDb.verificationCheck.findMany({
      orderBy: { kind: "asc" },
      select: { detail: true, kind: true, passed: true },
      where: { businessId },
    });
    expect(checks.map((check) => check.kind)).toEqual([
      "WALLET_NAME",
      "WALLET_OTP",
    ]);
    expect(checks[1]).toMatchObject({ passed: true });
    expect(checks[1]?.detail).toMatch(/sign-up/);
    const audit = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "business.created", businessId },
    });
    expect(audit.realm).toBe("WEB");
  });

  it("refuses terms that are not the ones in force, and starts nothing", async () => {
    const person = await signedUp(app);

    await expect(
      startBusiness(
        { personId: person.personId, phone: person.phone, via: "APP" },
        { ...DETAILS, termsVersion: "an-old-version" },
      ),
    ).rejects.toMatchObject({ code: "TERMS_CHANGED" });

    expect(
      await opsDb.membership.count({ where: { personId: person.personId } }),
    ).toBe(0);
  });
});

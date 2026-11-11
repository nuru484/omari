import type { AuditEntryView } from "@omari/core";

import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { caller, lastCode } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Locking a person's sign-in (runbook 7): when someone else holds a
 * person's number, a password and a code no longer prove who they are. An
 * operator ends every session the person has and stops any new one, until
 * the person is proven again and an operator lifts it.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const code = (res: { body: unknown }) => (res.body as { code: string }).code;
const PASSWORD = "kofi1234";
const REASON = "The owner's SIM was taken: reported in person at the office.";

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

/** Lets the resend timer of this number's codes pass. */
const age = (phone: string) =>
  ownerDb.$executeRaw`UPDATE otp_challenge SET created_at = created_at - interval '61 seconds' WHERE phone = ${phone}`;

describe("locking a person's sign-in", () => {
  it("ends every session at once, refuses the right password and a password reset, and is lifted by an operator", async () => {
    const admin = await signedInOperator(app);
    const shop = await shopWithOwner(app);
    const owner = shop.owner;
    const people = `/businesses/${shop.businessId}/people/${owner.personId}`;
    const anyone = caller(app);
    await owner.as.get("/auth/me").expect(200);

    // A lock is for a reason, which is kept.
    await admin.as.post(`${people}/lock`, { reason: "no" }).expect(400);
    await admin.as.post(`${people}/lock`, { reason: REASON }).expect(204);

    // The session they had is over, and its refresh token with it.
    await owner.as.get("/auth/me").expect(401);
    await anyone
      .post("/auth/refresh", { refreshToken: owner.session.refreshToken })
      .expect(401);

    // The right password, on the phone they always used, is refused by name.
    const refused = await anyone
      .post("/auth/sign-in", {
        installationId: randomUUID(),
        password: PASSWORD,
        phone: owner.phone,
      })
      .expect(403);
    expect(code(refused)).toBe("ACCOUNT_LOCKED");
    expect(
      code(
        await anyone
          .post("/auth/web/sign-in", { password: PASSWORD, phone: owner.phone })
          .expect(403),
      ),
    ).toBe("ACCOUNT_LOCKED");
    // A wrong password learns nothing about the lock.
    expect(
      code(
        await anyone
          .post("/auth/sign-in", {
            installationId: randomUUID(),
            password: "not-the-password",
            phone: owner.phone,
          })
          .expect(401),
      ),
    ).toBe("INVALID_CREDENTIALS");

    // Whoever holds the number cannot set a new password either.
    await age(owner.phone);
    await anyone
      .post("/auth/otp", { phone: owner.phone, purpose: "PASSWORD_RESET" })
      .expect(202);
    expect(
      code(
        await anyone
          .post("/auth/password-reset", {
            code: lastCode(owner.phone),
            password: "thief-chosen-1",
            phone: owner.phone,
          })
          .expect(403),
      ),
    ).toBe("ACCOUNT_LOCKED");

    // The business's record shows it, and the business's audit trail keeps why.
    const record = (
      await admin.as
        .post(`/businesses/${shop.businessId}/record`, { reason: REASON })
        .expect(200)
    ).body as { staff: { locked: boolean; personId: string }[] };
    expect(record.staff).toMatchObject([
      { locked: true, personId: owner.personId },
    ]);

    // Locking twice changes nothing; lifting it lets them in with their old password.
    await admin.as.post(`${people}/lock`, { reason: REASON }).expect(204);
    await admin.as
      .post(`${people}/unlock`, {
        reason: "The owner came in with their Ghana Card and a new SIM.",
      })
      .expect(204);
    await age(owner.phone);
    const back = await anyone
      .post("/auth/sign-in", {
        installationId: randomUUID(),
        password: PASSWORD,
        phone: owner.phone,
      })
      .expect(200);
    // A phone they have not used: a code to their number, as for anyone.
    expect((back.body as { step: string }).step).toBe("CODE");

    await age(owner.phone);
    const signedIn = await anyone
      .post("/auth/web/sign-in", { password: PASSWORD, phone: owner.phone })
      .expect(200);
    expect((signedIn.body as { step: string }).step).toBe("CODE");
    const web = await anyone
      .post("/auth/web/sign-in", {
        code: lastCode(owner.phone),
        password: PASSWORD,
        phone: owner.phone,
      })
      .expect(200);
    const cookie = (web.get("Set-Cookie") ?? [])
      .map((line) => line.split(";")[0])
      .join("; ");
    const trail = (
      await caller(app, { Cookie: cookie })
        .get(`/businesses/${shop.businessId}/audit?action=person.`)
        .expect(200)
    ).body as { entries: AuditEntryView[] };
    // The business sees that Omari did it, and when; why stays with Omari.
    expect(
      trail.entries
        .filter((entry) => entry.action.includes("locked"))
        .map((entry) => [entry.action, entry.actor.kind, entry.reason]),
    ).toEqual([
      ["person.unlocked", "OMARI", null],
      ["person.locked", "OMARI", null],
    ]);
    const kept = (
      await admin.as
        .get(`/audit?action=person.locked&businessId=${shop.businessId}`)
        .expect(200)
    ).body as { entries: { reason: null | string }[] };
    expect(kept.entries.map((entry) => entry.reason)).toEqual([REASON]);
  });

  it("is for operators who may suspend, and for people of the business named", async () => {
    const shop = await shopWithOwner(app);
    const other = await shopWithOwner(app);
    const support = await signedInOperator(
      app,
      await roleWith(["merchant.read"]),
    );
    const admin = await signedInOperator(app);
    const at = (businessId: string, personId: string) =>
      `/businesses/${businessId}/people/${personId}/lock`;

    await support.as
      .post(at(shop.businessId, shop.owner.personId), { reason: REASON })
      .expect(403);
    // Someone who does not work at the business named is not found there.
    await admin.as
      .post(at(shop.businessId, other.owner.personId), { reason: REASON })
      .expect(404);
    await shop.owner.as.get("/auth/me").expect(200);
    await other.owner.as.get("/auth/me").expect(200);
  });
});

import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import {
  caller,
  lastCode,
  signedUp,
  type TestPerson,
} from "../../../test/person";
import { shopWithOwner, stepUp } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;

const signIn = (who: TestPerson, installationId: string = randomUUID()) =>
  caller(app).post("/auth/sign-in", {
    installationId,
    password: "kofi1234",
    phone: who.phone,
  });

describe("deleting an account", () => {
  it("ends every session and the password, keeps the row, and frees the number", async () => {
    const person = await signedUp(app);
    await stepUp(person);

    await person.as.post("/me/delete").expect(204);

    expect(code(await person.as.get("/auth/me").expect(401))).toBe(
      "UNAUTHENTICATED",
    );
    expect(code(await signIn(person).expect(401))).toBe("INVALID_CREDENTIALS");
    const row = await opsDb.person.findUniqueOrThrow({
      where: { id: person.personId },
    });
    expect(row.phone).toBe(person.phone);
    expect(row.deletedAt).not.toBeNull();
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "person.deleted", actorId: person.personId },
    });
    expect(audit).not.toBeNull();

    // The same number signs up again as somebody new.
    await ownerDb.$executeRaw`UPDATE otp_challenge SET created_at = created_at - interval '61 seconds' WHERE phone = ${person.phone}`;
    const installationId = randomUUID();
    const anyone = caller(app);
    await anyone
      .post("/auth/otp", {
        installationId,
        phone: person.phone,
        purpose: "SIGN_UP",
      })
      .expect(202);
    const again = await anyone
      .post("/auth/sign-up", {
        code: lastCode(person.phone),
        installationId,
        password: "kofi1234",
        phone: person.phone,
      })
      .expect(201);
    expect((again.body as { person: { id: string } }).person.id).not.toBe(
      person.personId,
    );
  });

  it("needs a fresh code", async () => {
    const person = await signedUp(app);
    expect(code(await person.as.post("/me/delete").expect(403))).toBe(
      "STEP_UP_REQUIRED",
    );
    await person.as.get("/auth/me").expect(200);
  });

  it.each(["APPROVED", "SUSPENDED"] as const)(
    "is refused to the owner of a business that is %s, and changes nothing",
    async (status) => {
      const shop = await shopWithOwner(app, { status });
      await stepUp(shop.owner);

      expect(code(await shop.owner.as.post("/me/delete").expect(409))).toBe(
        "OWNS_BUSINESS",
      );

      await shop.owner.as.get("/auth/me").expect(200);
      const membership = await opsDb.membership.findFirstOrThrow({
        where: { personId: shop.owner.personId },
      });
      expect(membership.status).toBe("ACTIVE");
    },
  );

  it("withdraws the applications the person owns", async () => {
    const draft = await shopWithOwner(app, { status: "DRAFT" });
    const { owner } = draft;
    await stepUp(owner);

    await owner.as.post("/me/delete").expect(204);

    const business = await opsDb.business.findUniqueOrThrow({
      where: { id: draft.businessId },
    });
    expect(business.status).toBe("CLOSED");
    expect(
      await opsDb.auditEvent.count({
        where: { action: "business.closed", businessId: draft.businessId },
      }),
    ).toBe(1);
  });

  it("takes the person out of the businesses they work for, and keeps their record there", async () => {
    const shop = await shopWithOwner(app);
    const cashier = await shop.join("CASHIER");
    await cashier.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);
    await stepUp(cashier);

    await cashier.as.post("/me/delete").expect(204);

    const membership = await opsDb.membership.findFirstOrThrow({
      where: { personId: cashier.personId },
    });
    expect(membership).toMatchObject({
      pinSalt: null,
      pinVerifier: null,
      status: "REMOVED",
    });
    const staff = (await shop.owner.as.get(`${shop.path}/staff`).expect(200))
      .body as { staff: { id: string }[] };
    expect(staff.staff.map((row) => row.id)).not.toContain(
      cashier.membershipId,
    );
    expect(
      await opsDb.auditEvent.count({
        where: {
          action: "staff.removed",
          actorId: cashier.personId,
          businessId: shop.businessId,
        },
      }),
    ).toBe(1);
  });

  it("leaves a deleted number with nothing to reset", async () => {
    const person = await signedUp(app);
    await stepUp(person);
    await person.as.post("/me/delete").expect(204);
    await ownerDb.$executeRaw`UPDATE otp_challenge SET created_at = created_at - interval '61 seconds' WHERE phone = ${person.phone}`;

    await caller(app)
      .post("/auth/otp", { phone: person.phone, purpose: "PASSWORD_RESET" })
      .expect(202);
    await caller(app)
      .post("/auth/password-reset", {
        code: "123456",
        password: "another-one-9",
        phone: person.phone,
      })
      .expect(422);
    expect(code(await signIn(person).expect(401))).toBe("INVALID_CREDENTIALS");
  });
});

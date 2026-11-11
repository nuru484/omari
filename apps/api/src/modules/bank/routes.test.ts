import type { BankRow, BankSession } from "@omari/core";

import type { Response } from "supertest";

import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import {
  BANK_PASSWORD,
  bankCaller,
  newBank,
  signedInBankUser,
} from "../../../test/bank";
import { roleWith, signedInOperator } from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { signedUp } from "../../../test/person";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { totpCode, totpStep } from "../../platform/totp";
import { mountRoutes } from "../../routes";

/*
 * The bank realm (design 7.28, build plan 10.1): banks and their people
 * are added by an operator, and a bank's person signs in to a realm of
 * their own, with a password and an authenticator, as an operator does.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const code = (res: { body: unknown }) => (res.body as { code: string }).code;
const cookieOf = (res: Response) =>
  (res.get("Set-Cookie") ?? []).map((line) => line.split(";")[0]).join("; ");

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

describe("banks in the console", () => {
  it("adds a bank and a person at it, who chooses a password, adds an authenticator and signs in", async () => {
    const operator = await signedInOperator(app);
    const name = `Unity Rural Bank ${randomBytes(4).toString("hex")}`;
    const bank = (await operator.as.post("/banks", { name }).expect(201))
      .body as { id: string };
    // A bank's name is its own.
    expect(code(await operator.as.post("/banks", { name }).expect(409))).toBe(
      "CONFLICT",
    );

    const email = `ama-${randomBytes(4).toString("hex")}@unity.test`;
    const invited = (
      await operator.as
        .post(`/banks/${bank.id}/users`, { email, name: "Ama Boateng" })
        .expect(201)
    ).body as { id: string; setupToken: string };
    const listed = (await operator.as.get("/banks").expect(200)).body as {
      banks: BankRow[];
    };
    expect(listed.banks.find((row) => row.id === bank.id)).toEqual({
      active: true,
      id: bank.id,
      name,
      users: [
        {
          email,
          id: invited.id,
          name: "Ama Boateng",
          status: "INVITED",
          twoFactor: false,
        },
      ],
    });

    const anyone = bankCaller(app);
    const credentials = { email, password: BANK_PASSWORD };
    // Nobody signs in before they have chosen a password.
    await anyone.post("/auth/sign-in", credentials).expect(401);
    await anyone
      .post("/auth/setup", { password: "short", token: invited.setupToken })
      .expect(400);
    await anyone
      .post("/auth/setup", {
        password: BANK_PASSWORD,
        token: invited.setupToken,
      })
      .expect(204);
    // The link works once.
    await anyone
      .post("/auth/setup", {
        password: BANK_PASSWORD,
        token: invited.setupToken,
      })
      .expect(404);

    const enrol = (await anyone.post("/auth/sign-in", credentials).expect(200))
      .body as { secret: string; step: string; uri: string };
    expect(enrol.step).toBe("ENROL");
    expect(enrol.uri).toContain("Omari%20Bank%20Access");
    const signedIn = await anyone
      .post("/auth/sign-in", {
        ...credentials,
        code: totpCode(enrol.secret, totpStep()),
      })
      .expect(200);
    const session = signedIn.body as BankSession;
    expect(session.user).toEqual({
      bank: name,
      email,
      id: invited.id,
      name: "Ama Boateng",
    });
    expect(session.recoveryCodes).toHaveLength(8);
    // Its own cookie, kept from scripts and from other sites.
    const set = (signedIn.get("Set-Cookie") ?? []).join(";");
    expect(set).toMatch(/omari_bank=/);
    expect(set).toMatch(/HttpOnly/);
    expect(set).toMatch(/SameSite=Strict/);

    const me = (
      await bankCaller(app, { Cookie: cookieOf(signedIn) })
        .get("/auth/me")
        .expect(200)
    ).body as BankSession;
    expect(me.user.email).toBe(email);
    expect(me.csrfToken).toBe(session.csrfToken);
    expect(me.recoveryCodes).toBeUndefined();
  });

  it("is for operators who may manage banks", async () => {
    const other = await signedInOperator(app, await roleWith(["audit.read"]));
    await other.as.get("/banks").expect(403);
    await other.as.post("/banks", { name: "Another Bank" }).expect(403);
  });
});

describe("a bank user's sign-in", () => {
  it("ends when they sign out", async () => {
    const officer = await signedInBankUser(app);
    await officer.as.get("/auth/me").expect(200);
    await officer.as.post("/auth/sign-out").expect(204);
    await officer.as.get("/auth/me").expect(401);
  });

  it("pauses after five wrong tries, even for the right password and code", async () => {
    const officer = await signedInBankUser(app);
    const anyone = bankCaller(app);
    const credentials = { email: officer.email, password: BANK_PASSWORD };
    for (let tries = 0; tries < 5; tries++)
      await anyone
        .post("/auth/sign-in", { ...credentials, code: "000000" })
        .expect(422);

    const held = await anyone
      .post("/auth/sign-in", { ...credentials, code: officer.code(1) })
      .expect(429);
    expect(code(held)).toBe("RATE_LIMITED");
  });

  it("ends at once when an operator deactivates them, or stops working with their bank", async () => {
    const operator = await signedInOperator(app);
    const bank = await newBank();
    const [first, second] = [
      await signedInBankUser(app, bank),
      await signedInBankUser(app, bank),
    ];

    await operator.as
      .post(`/banks/${bank.id}/users/${first.id}/active`, { active: false })
      .expect(204);
    await first.as.get("/auth/me").expect(401);
    await bankCaller(app)
      .post("/auth/sign-in", {
        code: first.code(1),
        email: first.email,
        password: BANK_PASSWORD,
      })
      .expect(401);
    await second.as.get("/auth/me").expect(200);

    await operator.as
      .post(`/banks/${bank.id}/active`, { active: false })
      .expect(204);
    await second.as.get("/auth/me").expect(401);
    await bankCaller(app)
      .post("/auth/sign-in", {
        code: second.code(1),
        email: second.email,
        password: BANK_PASSWORD,
      })
      .expect(401);
  });
});

describe("the realms", () => {
  it("keep apart: a bank user is nobody to the console or a business, and an operator or an owner nobody to the bank's pages", async () => {
    const officer = await signedInBankUser(app);
    const operator = await signedInOperator(app);
    const owner = await signedUp(app);
    const bank = (path: string, headers: Record<string, string>) =>
      bankCaller(app, headers).get(path);

    // The bank user's cookie, offered as each of the others.
    const token = officer.cookie.split("=")[1] ?? "";
    await bankCaller(app, { Cookie: `omari_console=${token}` })
      .get("/auth/me")
      .expect(401);
    await operator.as.get("/banks").expect(200);
    await owner.as.get("/me/businesses").expect(200);
    const { default: supertest } = await import("supertest");
    await supertest(app)
      .get("/v1/console/banks")
      .set("Cookie", `omari_console=${token}`)
      .expect(401);
    await supertest(app)
      .get("/v1/me/businesses")
      .set("Cookie", `omari_session=${token}`)
      .expect(401);

    // An operator's cookie and an owner's token are nothing to the bank's pages.
    await bank("/auth/me", {
      Cookie: operator.cookie.replace("omari_console", "omari_bank"),
    }).expect(401);
    await bank("/auth/me", {
      Authorization: `Bearer ${owner.session.accessToken}`,
    }).expect(401);
  });
});

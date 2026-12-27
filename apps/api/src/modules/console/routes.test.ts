import type { ConsoleSession, SignedInBrowser, SiteOffers } from "@omari/core";

import { newId } from "@omari/core";
import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import {
  ADMIN_ROLE,
  consoleCaller,
  OPERATOR_PASSWORD,
  roleWith,
  signedInOperator,
  type TestOperator,
} from "../../../test/console";
import { ownerDb } from "../../../test/db";
import { caller, signedUp } from "../../../test/person";
import { shopWithOwner, stepUp } from "../../../test/shop";
import { createApp } from "../../app";
import { freeMerchantCode } from "../../dev/demo-shop";
import { createDemoShop } from "../../dev/demo-shop";
import { appDb, opsDb } from "../../platform/db";
import { sealField } from "../../platform/field-crypto";
import { putPrivate } from "../../platform/storage";
import { totpCode, totpStep } from "../../platform/totp";
import { mountRoutes } from "../../routes";
import { createOperatorRow } from "./index";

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

const auditsOf = (operator: TestOperator, action?: string) =>
  opsDb.auditEvent.findMany({
    orderBy: { id: "asc" },
    where: { actorId: operator.id, ...(action ? { action } : {}) },
  });

/** A new operator who has chosen a password and not yet enrolled an authenticator. */
async function invitedOperator(roleId = ADMIN_ROLE) {
  const email = `new-${randomBytes(6).toString("hex")}@omari.test`;
  const { id, setupToken } = await createOperatorRow(opsDb, {
    email,
    name: "New Operator",
    roleId,
  });
  return { email, id, setupToken };
}

/** A submitted application with a Ghana Card and one stored document. */
async function application(name = "Adwoa's Provisions") {
  const owner = await signedUp(app);
  const businessId = newId();
  const documentId = newId();
  const bytes = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    randomBytes(32),
  ]);
  const storageKey = `${businessId}/verification/${documentId}.jpg`;
  await putPrivate(storageKey, bytes);
  await opsDb.$transaction([
    opsDb.business.create({
      data: {
        id: businessId,
        merchantCode: await freeMerchantCode(opsDb),
        name,
        status: "SUBMITTED",
        verificationDueAt: new Date(),
      },
    }),
    opsDb.branch.create({
      data: { businessId, id: newId(), location: "Makola", name: "Main shop" },
    }),
    opsDb.membership.create({
      data: {
        businessId,
        id: newId(),
        personId: owner.personId,
        role: "OWNER",
      },
    }),
    opsDb.verificationCase.create({
      data: {
        businessId,
        ghanaCardEnc: sealField("GHA-123456789-0", businessId),
        submissions: 1,
        submittedAt: new Date(),
        walletMsisdn: "+233241234567",
        walletNetwork: "MTN",
        walletVerifiedAt: new Date(),
      },
    }),
  ]);
  await ownerDb.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
    await tx.verificationDocument.create({
      data: {
        businessId,
        contentType: "image/jpeg",
        id: documentId,
        kind: "SELFIE",
        sha256: "0".repeat(64),
        size: bytes.length,
        storageKey,
        uploadedBy: owner.personId,
      },
    });
  });
  return { businessId, bytes, documentId, owner };
}

const statusOf = async (businessId: string) =>
  (await opsDb.business.findUniqueOrThrow({ where: { id: businessId } }))
    .status;

describe("console sign-in", () => {
  /** An operator who has set a password and no authenticator, signed in. */
  async function plainOperator() {
    const invited = await invitedOperator();
    const anyone = consoleCaller(app);
    await anyone
      .post("/auth/setup", {
        password: OPERATOR_PASSWORD,
        token: invited.setupToken,
      })
      .expect(204);
    const credentials = { email: invited.email, password: OPERATOR_PASSWORD };
    const response = await anyone
      .post("/auth/sign-in", credentials)
      .expect(200);
    const set = (response.get("Set-Cookie") ?? []).join();
    const { csrfToken } = response.body as { csrfToken: string };
    const as = consoleCaller(app, {
      Cookie: set.split(";")[0] ?? "",
      "X-CSRF-Token": csrfToken,
    });
    return { anyone, as, credentials, id: invited.id, response, set };
  }

  /** The same, with an authenticator turned on from settings. */
  async function withAuthenticator() {
    const operator = await plainOperator();
    const { secret } = (
      await operator.as
        .post("/auth/authenticator", { password: OPERATOR_PASSWORD })
        .expect(200)
    ).body as { secret: string };
    const now = totpCode(secret, totpStep());
    const { recoveryCodes } = (
      await operator.as
        .post("/auth/authenticator/confirm", { code: now })
        .expect(200)
    ).body as { recoveryCodes: string[] };
    return { ...operator, now, recoveryCodes, secret };
  }

  it("takes the password alone from an operator with no authenticator", async () => {
    const { response, set } = await plainOperator();

    const body = response.body as {
      operator: { permissions: string[]; role: string; twoFactor: boolean };
      step: string;
    };
    expect(body.step).toBe("DONE");
    expect(body.operator.role).toBe("Administrator");
    expect(body.operator.twoFactor).toBe(false);
    expect(body.operator.permissions).toContain("operator.manage");
    expect(set).toMatch(/omari_console=[^;]+;.*HttpOnly/);
    expect(set).toMatch(/SameSite=Strict/);
    expect(JSON.stringify(body)).not.toMatch(/sessionToken/);
  });

  it("asks for a code from the moment an operator turns their authenticator on", async () => {
    const { anyone, as, credentials, id } = await plainOperator();

    // Their password again, and nothing is on until a code comes back.
    await as
      .post("/auth/authenticator", { password: "wrong-one-12" })
      .expect(401);
    const added = (
      await as
        .post("/auth/authenticator", { password: OPERATOR_PASSWORD })
        .expect(200)
    ).body as { secret: string; uri: string };
    expect(added.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(added.uri).toContain(`secret=${added.secret}`);
    await as
      .post("/auth/authenticator/confirm", { code: "000000" })
      .expect(422);
    expect(
      (
        (await anyone.post("/auth/sign-in", credentials)).body as {
          step: string;
        }
      ).step,
    ).toBe("DONE");

    const { recoveryCodes } = (
      await as
        .post("/auth/authenticator/confirm", {
          code: totpCode(added.secret, totpStep()),
        })
        .expect(200)
    ).body as { recoveryCodes: string[] };

    expect(recoveryCodes).toHaveLength(8);
    expect(recoveryCodes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(
      (await anyone.post("/auth/sign-in", credentials).expect(200)).body,
    ).toEqual({ step: "TOTP" });
    // A second one cannot be put in its place.
    await as
      .post("/auth/authenticator", { password: OPERATOR_PASSWORD })
      .expect(409);
    // The secret is sealed, and recovery codes are kept only as hashes.
    const stored = await opsDb.operator.findUniqueOrThrow({ where: { id } });
    expect(stored.totpSecretEnc).toMatch(/^v1\./);
    expect(stored.totpSecretEnc).not.toContain(added.secret);
    expect(stored.recoveryHashes).toHaveLength(8);
    for (const hash of stored.recoveryHashes)
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("uses a code once, and a recovery code once", async () => {
    const { anyone, credentials, now, recoveryCodes, secret } =
      await withAuthenticator();
    const signIn = (code: string | undefined) =>
      anyone.post("/auth/sign-in", { ...credentials, code });

    // The code that turned it on, though still inside its 30 seconds.
    await signIn(now).expect(422);
    await signIn(recoveryCodes[0]).expect(200);
    await signIn(recoveryCodes[0]).expect(422);
    // The next step's code works.
    await signIn(totpCode(secret, totpStep() + 1)).expect(200);
  });

  it("turns an authenticator off for the password and a code, and not for either alone", async () => {
    const { anyone, as, credentials, recoveryCodes } =
      await withAuthenticator();
    const remove = (password: string, code: string | undefined) =>
      as.post("/auth/authenticator/remove", { code, password });

    await remove(OPERATOR_PASSWORD, undefined).expect(400);
    await remove("wrong-one-12", recoveryCodes[0]).expect(401);
    await remove(OPERATOR_PASSWORD, "000000").expect(422);
    expect((await anyone.post("/auth/sign-in", credentials)).body).toEqual({
      step: "TOTP",
    });
    await remove(OPERATOR_PASSWORD, recoveryCodes[0]).expect(204);

    expect(
      (
        (await anyone.post("/auth/sign-in", credentials)).body as {
          step: string;
        }
      ).step,
    ).toBe("DONE");
    await remove(OPERATOR_PASSWORD, recoveryCodes[1]).expect(409);
  });

  it("changes the email an operator signs in with, for their password alone, and never to another's", async () => {
    const { anyone, as, credentials } = await plainOperator();
    const other = await plainOperator();
    const newEmail = `new-${credentials.email}`;
    const ask = (body: object) => as.put("/auth/email", body);
    await ask({ newEmail, password: "wrong-one-12" }).expect(401);
    await ask({
      newEmail: other.credentials.email,
      password: OPERATOR_PASSWORD,
    }).expect(409);
    await ask({ newEmail, password: OPERATOR_PASSWORD }).expect(204);
    await anyone.post("/auth/sign-in", credentials).expect(401);
    await anyone
      .post("/auth/sign-in", { ...credentials, email: newEmail })
      .expect(200);
  });

  it("lets an operator change their own name, and their password with the old one, which signs their other browsers out", async () => {
    const { anyone, as, credentials, id } = await plainOperator();
    await as.put("/auth/profile", { name: " Esi Boateng " }).expect(204);
    expect(
      ((await as.get("/auth/me").expect(200)).body as ConsoleSession).operator
        .name,
    ).toBe("Esi Boateng");

    await anyone.post("/auth/sign-in", credentials).expect(200);
    const browsers = async () =>
      (
        (await as.get("/auth/browsers").expect(200)).body as {
          browsers: SignedInBrowser[];
        }
      ).browsers;
    expect((await browsers()).map(({ current }) => current)).toEqual([
      false,
      true,
    ]);

    const next = "another-long-password";
    await as
      .put("/auth/password", { newPassword: next, password: "wrong-one-12" })
      .expect(401);
    await as
      .put("/auth/password", {
        newPassword: "short",
        password: OPERATOR_PASSWORD,
      })
      .expect(400);
    await as
      .put("/auth/password", {
        newPassword: "Password12345",
        password: OPERATOR_PASSWORD,
      })
      .expect(400);
    await as
      .put("/auth/password", { newPassword: next, password: OPERATOR_PASSWORD })
      .expect(204);

    expect((await browsers()).map(({ current }) => current)).toEqual([true]);
    await anyone.post("/auth/sign-in", credentials).expect(401);
    await anyone
      .post("/auth/sign-in", { ...credentials, password: next })
      .expect(200);
    await as.post("/auth/browsers/sign-out-others").expect(204);
    expect(await browsers()).toHaveLength(1);
    expect(
      await opsDb.auditEvent.count({
        where: { action: "operator.password_changed", actorId: id },
      }),
    ).toBe(1);
  });

  it("asks for a code as well to change the password of an operator with an authenticator", async () => {
    const { as, recoveryCodes } = await withAuthenticator();
    const change = {
      newPassword: "another-long-password",
      password: OPERATOR_PASSWORD,
    };
    expect(code(await as.put("/auth/password", change).expect(422))).toBe(
      "OTP_INVALID",
    );
    await as
      .put("/auth/password", { ...change, code: recoveryCodes[0] })
      .expect(204);
  });

  it("counts wrong passwords given in settings toward the same pause", async () => {
    const { anyone, as, credentials } = await plainOperator();
    for (let at = 0; at < 5; at += 1)
      await as
        .post("/auth/authenticator", { password: "wrong-one-12" })
        .expect(401);

    await anyone.post("/auth/sign-in", credentials).expect(429);
  });

  it("fails the same way for a wrong password and an unknown email", async () => {
    const operator = await signedInOperator(app);
    const anyone = consoleCaller(app);

    const wrong = await anyone
      .post("/auth/sign-in", {
        email: operator.email,
        password: "wrong-one-12",
      })
      .expect(401);
    const unknown = await anyone
      .post("/auth/sign-in", {
        email: "nobody@omari.test",
        password: OPERATOR_PASSWORD,
      })
      .expect(401);

    const { requestId: _a, ...first } = wrong.body as Record<string, unknown>;
    const { requestId: _b, ...second } = unknown.body as Record<
      string,
      unknown
    >;
    expect(first).toEqual(second);
  });

  it("pauses an operator after five wrong tries, even for the right password and code", async () => {
    const operator = await signedInOperator(app);
    const anyone = consoleCaller(app);
    const credentials = { email: operator.email, password: OPERATOR_PASSWORD };
    for (let tries = 0; tries < 3; tries++)
      await anyone
        .post("/auth/sign-in", { ...credentials, password: "wrong-one-12" })
        .expect(401);
    // Wrong codes count too: a six-digit code is not to be guessed at.
    for (let tries = 0; tries < 2; tries++)
      await anyone
        .post("/auth/sign-in", { ...credentials, code: "000000" })
        .expect(422);

    const held = await anyone
      .post("/auth/sign-in", { ...credentials, code: operator.code(1) })
      .expect(429);

    expect(code(held)).toBe("RATE_LIMITED");
    await ownerDb.operator.update({
      data: { lockedUntil: new Date(Date.now() - 1) },
      where: { id: operator.id },
    });
    await anyone
      .post("/auth/sign-in", { ...credentials, code: operator.code(1) })
      .expect(200);
  });

  it("lets no more than five wrong codes through when they arrive together", async () => {
    const operator = await signedInOperator(app);
    const answers = await Promise.all(
      Array.from({ length: 12 }, () =>
        consoleCaller(app).post("/auth/sign-in", {
          code: "000000",
          email: operator.email,
          password: OPERATOR_PASSWORD,
        }),
      ),
    );

    expect(answers.filter(({ status }) => status === 422)).toHaveLength(5);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(7);
  });

  it("does not count asking which step comes next as a wrong try", async () => {
    const operator = await signedInOperator(app);
    const anyone = consoleCaller(app);
    const credentials = { email: operator.email, password: OPERATOR_PASSWORD };
    for (let asks = 0; asks < 6; asks++)
      await anyone.post("/auth/sign-in", credentials).expect(200);

    await anyone
      .post("/auth/sign-in", { ...credentials, code: operator.code(1) })
      .expect(200);
  });

  it("lets a new operator choose a password once, within the link's life, and of twelve characters", async () => {
    const invited = await invitedOperator();
    const expired = await invitedOperator();
    await ownerDb.operator.update({
      data: { setupExpiresAt: new Date(Date.now() - 1) },
      where: { id: expired.id },
    });
    const anyone = consoleCaller(app);
    const setup = (token: string, password = OPERATOR_PASSWORD) =>
      anyone.post("/auth/setup", { password, token });

    await setup(invited.setupToken, "short").expect(400);
    await setup(invited.setupToken, "Password12345").expect(400);
    await setup(invited.setupToken).expect(204);
    expect(code(await setup(invited.setupToken).expect(410))).toBe(
      "INVITATION_GONE",
    );
    await setup(expired.setupToken).expect(410);
    await setup("a".repeat(22)).expect(410);
    // Before a password is chosen, there is nothing to sign in with.
    await anyone
      .post("/auth/sign-in", {
        email: expired.email,
        password: OPERATOR_PASSWORD,
      })
      .expect(401);
  });

  it("signs out, and needs the CSRF token on anything that changes something", async () => {
    const operator = await signedInOperator(app);
    const bare = consoleCaller(app, { Cookie: operator.cookie });

    await bare.get("/auth/me").expect(200);
    expect(
      code(await bare.put("/settings/invitation.days_open", { value: 8 })),
    ).toBe("CSRF_FAILED");

    await bare.post("/auth/sign-out").expect(204);
    await bare.get("/auth/me").expect(401);
    await operator.as.get("/auth/me").expect(401);
  });
});

describe("INVARIANT: the console and the merchant realms cannot cross", () => {
  it("refuses a merchant's credentials on the console, and an operator's on the merchant API", async () => {
    const merchant = await signedUp(app);
    const operator = await signedInOperator(app);
    const consoleToken = operator.cookie.split("=")[1] ?? "";

    // A merchant's bearer token, and the same token dressed as the console's cookie.
    await consoleCaller(app, {
      Authorization: `Bearer ${merchant.session.accessToken}`,
    })
      .get("/auth/me")
      .expect(401);
    await consoleCaller(app, {
      Cookie: `omari_console=${merchant.session.accessToken}`,
    })
      .get("/businesses")
      .expect(401);
    // The operator's cookie, and its value under each merchant credential.
    await caller(app, { Cookie: operator.cookie }).get("/auth/me").expect(401);
    await caller(app, { Cookie: `omari_session=${consoleToken}` })
      .get("/auth/me")
      .expect(401);
    await caller(app, { Authorization: `Bearer ${consoleToken}` })
      .get("/auth/me")
      .expect(401);
    await caller(app, { Cookie: operator.cookie })
      .get("/me/businesses")
      .expect(401);
  });

  it("gives the merchant API's database role no sight of operators, roles or sessions", async () => {
    await expect(appDb.operator.count()).rejects.toThrow(/permission denied/);
    await expect(appDb.operatorRole.count()).rejects.toThrow(
      /permission denied/,
    );
    await expect(appDb.operatorSession.count()).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      appDb.platformSetting.create({ data: { key: "x", value: 1 } }),
    ).rejects.toThrow(/permission denied/);
  });

  it("refuses every console route to someone not signed in", async () => {
    const anyone = consoleCaller(app);
    const id = newId();
    for (const path of [
      "/auth/me",
      "/verification",
      "/waiting",
      `/verification/${id}`,
      "/businesses",
      `/businesses/${id}`,
      "/settings",
      "/audit",
      "/operators",
      "/roles",
    ])
      await anyone.get(path).expect(401);
    await anyone.post(`/verification/${id}/approve`).expect(401);
    await anyone.post(`/businesses/${id}/suspend`, { reason: "x" }).expect(401);
  });
});

describe("operators and roles", () => {
  it("lets nobody give, take or touch access beyond their own", async () => {
    const small = await roleWith(["operator.manage"]);
    const helper = await signedInOperator(app, small);
    const target = await signedInOperator(app, small);
    const admin = await signedInOperator(app);
    const made = { email: `op-${newId()}@omari.test`, name: "Kojo Antwi" };

    // Not to someone new, not to a colleague, not through a role.
    await helper.as
      .post("/operators", { ...made, roleId: ADMIN_ROLE })
      .expect(403);
    await helper.as
      .put(`/operators/${target.id}`, { active: true, roleId: ADMIN_ROLE })
      .expect(403);
    await helper.as
      .put(`/roles/${small}`, {
        name: `more-${small.slice(-8)}`,
        permissions: ["operator.manage", "merchant.suspend"],
      })
      .expect(403);
    // Nor may they weaken someone who holds more.
    await helper.as
      .put(`/operators/${admin.id}`, { active: false, roleId: small })
      .expect(403);
    const strong = await roleWith(["merchant.suspend"]);
    await helper.as.delete(`/roles/${strong}`).expect(403);

    // What they do hold is theirs to give.
    await helper.as.post("/operators", { ...made, roleId: small }).expect(201);
  });

  it("holds each operator to their role's permissions", async () => {
    const support = await signedInOperator(
      app,
      await roleWith(["merchant.read"]),
    );
    const shop = await application();

    await support.as.get("/businesses").expect(200);
    await support.as.get(`/businesses/${shop.businessId}`).expect(200);
    for (const [method, path, body] of [
      ["get", "/verification", undefined],
      ["get", `/verification/${shop.businessId}`, undefined],
      ["post", `/verification/${shop.businessId}/ghana-card`, undefined],
      [
        "get",
        `/verification/${shop.businessId}/documents/${shop.documentId}`,
        undefined,
      ],
      ["post", `/verification/${shop.businessId}/start`, undefined],
      ["post", `/verification/${shop.businessId}/approve`, undefined],
      [
        "post",
        `/businesses/${shop.businessId}/suspend`,
        { reason: "No reason at all" },
      ],
      ["get", "/settings", undefined],
      ["get", "/audit", undefined],
      ["get", "/operators", undefined],
      ["get", "/roles", undefined],
    ] as const) {
      const refused =
        method === "get"
          ? await support.as.get(path)
          : await support.as.post(path, body);
      expect([path, refused.status]).toEqual([path, 403]);
    }
    expect(await statusOf(shop.businessId)).toBe("SUBMITTED");
  });

  it("makes an operator with a link to choose a password, and changes or deactivates them", async () => {
    const admin = await signedInOperator(app);
    const roleId = await roleWith(["merchant.read"]);
    const email = `made-${randomBytes(6).toString("hex")}@Omari.Test`;

    const made = await admin.as
      .post("/operators", { email, name: "Kojo Antwi", roleId })
      .expect(201);

    const { id, setupToken } = made.body as { id: string; setupToken: string };
    await admin.as
      .post("/operators", { email, name: "Twice", roleId })
      .expect(409);
    // The list comes 100 at a time, oldest first: read on to the newest.
    const operators: {
      email: string;
      id: string;
      status: string;
      twoFactor: boolean;
    }[] = [];
    for (let after: null | string = ""; after !== null;) {
      const page = (
        await admin.as
          .get(`/operators${after ? `?after=${after}` : ""}`)
          .expect(200)
      ).body as { next: null | string; operators: typeof operators };
      operators.push(...page.operators);
      after = page.next;
    }
    expect(operators.find((row) => row.id === id)).toMatchObject({
      email: email.toLowerCase(),
      status: "INVITED",
      twoFactor: false,
    });
    await consoleCaller(app)
      .post("/auth/setup", { password: OPERATOR_PASSWORD, token: setupToken })
      .expect(204);

    await admin.as
      .put(`/operators/${id}`, { active: false, roleId: ADMIN_ROLE })
      .expect(204);

    await consoleCaller(app)
      .post("/auth/sign-in", {
        email: email.toLowerCase(),
        password: OPERATOR_PASSWORD,
      })
      .expect(401);
    expect((await auditsOf(admin, "operator.changed"))[0]).toMatchObject({
      after: { roleId: ADMIN_ROLE, status: "DEACTIVATED" },
      before: { roleId, status: "ACTIVE" },
    });
    // Nobody changes themselves.
    await admin.as
      .put(`/operators/${admin.id}`, { active: false, roleId })
      .expect(403);
  });

  it("ends a deactivated operator's sessions at once", async () => {
    const admin = await signedInOperator(app);
    const other = await signedInOperator(app);
    await other.as.get("/auth/me").expect(200);

    await admin.as
      .put(`/operators/${other.id}`, { active: false, roleId: ADMIN_ROLE })
      .expect(204);

    await other.as.get("/auth/me").expect(401);
  });

  it("makes, changes and removes a role, but never the built-in one or one still held", async () => {
    const admin = await signedInOperator(app);
    const name = `Reviewers ${randomBytes(4).toString("hex")}`;

    const made = await admin.as
      .post("/roles", { name, permissions: ["verification.review"] })
      .expect(201);
    const { id } = made.body as { id: string };
    await admin.as
      .put(`/roles/${id}`, {
        name,
        permissions: ["verification.review", "merchant.read"],
      })
      .expect(200);

    const roles = (await admin.as.get("/roles").expect(200)).body as {
      roles: { id: string; permissions: string[]; system: boolean }[];
    };
    expect(roles.roles.find((role) => role.id === id)?.permissions).toEqual([
      "merchant.read",
      "verification.review",
    ]);
    const builtIn = roles.roles.find((role) => role.id === ADMIN_ROLE);
    expect(builtIn?.system).toBe(true);
    expect(builtIn?.permissions).toContain("settings.manage");

    await admin.as.post("/roles", { name, permissions: [] }).expect(400);
    await admin.as
      .post("/roles", { name: "Bad", permissions: ["everything"] })
      .expect(400);
    await admin.as
      .put(`/roles/${ADMIN_ROLE}`, { name: "Weakened", permissions: [] })
      .expect(403);
    await admin.as.delete(`/roles/${ADMIN_ROLE}`).expect(409);
    const holder = await signedInOperator(app, id);
    await admin.as.delete(`/roles/${id}`).expect(409);
    await admin.as
      .put(`/operators/${holder.id}`, { active: true, roleId: ADMIN_ROLE })
      .expect(204);
    await admin.as.delete(`/roles/${id}`).expect(204);
  });
});

describe("the verification queue", () => {
  it("lists what waits, oldest first, and opens a case with an audit entry", async () => {
    const admin = await signedInOperator(app);
    const shop = await application("Kofi Electricals");

    const queue = (await admin.as.get("/verification").expect(200)).body as {
      queue: { businessId: string; submittedAt: string }[];
    };
    const times = queue.queue.map((row) => row.submittedAt);
    expect([...times].sort()).toEqual(times);

    const opened = await admin.as
      .get(`/verification/${shop.businessId}`)
      .expect(200);

    expect(opened.body).toMatchObject({
      business: { name: "Kofi Electricals", status: "SUBMITTED" },
      documents: [{ current: true, id: shop.documentId, kind: "SELFIE" }],
      ghanaCard: "GHA-******789-0",
      ownerPhone: shop.owner.phone,
      submissions: 1,
      wallet: { confirmed: true, msisdn: "+233241234567", network: "MTN" },
    });
    expect(await auditsOf(admin, "verification.case_viewed")).toMatchObject([
      { businessId: shop.businessId, realm: "CONSOLE" },
    ]);
  });

  it("shows the whole card number and a document only with an audit entry each time", async () => {
    const admin = await signedInOperator(app);
    const shop = await application();
    const at = `/verification/${shop.businessId}`;

    const card = await admin.as.post(`${at}/ghana-card`).expect(200);
    const file = await admin.as
      .get(`${at}/documents/${shop.documentId}`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          done(null, Buffer.concat(chunks));
        });
      })
      .expect(200);
    await admin.as.get(`${at}/documents/${shop.documentId}`).expect(200);

    expect(card.body).toEqual({ number: "GHA-123456789-0" });
    expect(file.body).toEqual(shop.bytes);
    expect(file.headers).toMatchObject({
      "cache-control": "no-store",
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
    });
    expect(
      await auditsOf(admin, "verification.ghana_card_viewed"),
    ).toHaveLength(1);
    expect(await auditsOf(admin, "verification.document_viewed")).toMatchObject(
      [{ resourceId: shop.documentId }, { resourceId: shop.documentId }],
    );
    // Another business's document is not found under this one.
    const other = await application();
    await admin.as.get(`${at}/documents/${other.documentId}`).expect(404);
  });

  it("records the checklist and decides: approve, ask for more, decline", async () => {
    const admin = await signedInOperator(app);
    const [approved, asked, declined] = await Promise.all([
      application(),
      application(),
      application(),
    ]);
    const at = (shop: { businessId: string }) =>
      `/verification/${shop.businessId}`;

    await admin.as
      .post(`${at(approved)}/checks`, {
        detail: "Face matches the card photo.",
        kind: "SELFIE_MATCHES_CARD",
        passed: true,
      })
      .expect(204);
    // A decision needs the case to be in review first.
    await admin.as.post(`${at(approved)}/approve`).expect(409);
    for (const shop of [approved, asked, declined])
      await admin.as.post(`${at(shop)}/start`).expect(204);
    // Nor before every check has passed: one of them was, so far.
    const early = await admin.as.post(`${at(approved)}/approve`).expect(409);
    expect(early.body).toMatchObject({ code: "APPLICATION_NOT_CHECKED" });
    for (const kind of [
      "GHANA_CARD_READABLE",
      "NAME_MATCHES_WALLET",
      "BUSINESS_DOCUMENT_VALID",
      "TRADING_PLACE_PLAUSIBLE",
    ])
      await admin.as
        .post(`${at(approved)}/checks`, { kind, passed: true })
        .expect(204);
    await admin.as.post(`${at(approved)}/approve`).expect(204);
    await admin.as
      .post(`${at(asked)}/request-information`, {
        message: "The selfie is too dark. Take it again in daylight.",
        steps: ["SELFIE"],
      })
      .expect(204);
    await admin.as.post(`${at(declined)}/reject`, { reason: "x" }).expect(400);
    await admin.as
      .post(`${at(declined)}/reject`, {
        reason: "The Ghana Card does not match the selfie.",
      })
      .expect(204);

    expect(await statusOf(approved.businessId)).toBe("APPROVED");
    expect(await statusOf(asked.businessId)).toBe("NEEDS_INFO");
    expect(await statusOf(declined.businessId)).toBe("REJECTED");
    const view = (await admin.as.get(at(approved)).expect(200)).body as {
      checks: { by: null | string; kind: string; passed: boolean }[];
    };
    expect(view.checks).toHaveLength(5);
    expect(view.checks[0]).toMatchObject({
      by: admin.id,
      kind: "SELFIE_MATCHES_CARD",
      passed: true,
    });
    // The decision is in the operator's own name.
    expect((await auditsOf(admin, "business.approved"))[0]).toMatchObject({
      actorType: "OPERATOR",
      businessId: approved.businessId,
    });
    // Decided, they leave the queue.
    const queue = (await admin.as.get("/verification").expect(200)).body as {
      queue: { businessId: string }[];
    };
    const waiting = queue.queue.map((row) => row.businessId);
    for (const shop of [approved, asked, declined])
      expect(waiting).not.toContain(shop.businessId);
  });

  it("confirms a change of owner", async () => {
    const admin = await signedInOperator(app);
    const shop = await shopWithOwner(app);
    const manager = await shop.join("MANAGER");
    await stepUp(shop.owner);
    await shop.owner.as
      .post(`${shop.path}/ownership-transfer`, {
        membershipId: manager.membershipId,
      })
      .expect(202);
    const profile = `/businesses/${shop.businessId}`;
    expect((await admin.as.get(profile).expect(200)).body).toMatchObject({
      ownerChangePending: true,
    });

    await admin.as.post(`${profile}/ownership-transfer/confirm`).expect(204);

    expect(
      await opsDb.membership.findMany({
        select: { id: true },
        where: { businessId: shop.businessId, role: "OWNER" },
      }),
    ).toEqual([{ id: manager.membershipId }]);
    await admin.as.post(`${profile}/ownership-transfer/confirm`).expect(404);
  });
});

describe("what waits on Omari", () => {
  it("is counted for the queues an operator may open, and no other", async () => {
    await application();
    const reviewer = await signedInOperator(
      app,
      await roleWith(["verification.review"]),
    );
    const { body } = await reviewer.as.get("/waiting").expect(200);
    const queue = (await reviewer.as.get("/verification").expect(200)).body as {
      queue: unknown[];
    };
    expect(Object.keys(body as object)).toEqual(["verification"]);
    expect(
      (body as { verification: number }).verification,
    ).toBeGreaterThanOrEqual(Math.min(queue.queue.length, 1));
  });
});

describe("businesses in the console", () => {
  it("shows what operators did to a business, by whom and why, but not who looked", async () => {
    const admin = await signedInOperator(app);
    const shop = await shopWithOwner(app);
    const at = `/businesses/${shop.businessId}`;
    await admin.as.get(at).expect(200);
    await admin.as
      .post(`${at}/suspend`, { reason: "Reported by the police." })
      .expect(204);
    const { activity } = (await admin.as.get(at).expect(200)).body as {
      activity: { action: string; by: string; reason: string }[];
    };
    expect(activity).toMatchObject([
      { action: "business.suspended", reason: "Reported by the police." },
    ]);
    expect(activity[0]?.by).toEqual(expect.any(String));
  });

  it("finds a business by status and by name or merchant code", async () => {
    const admin = await signedInOperator(app);
    const unique = `Zebra ${randomBytes(4).toString("hex")}`;
    const shop = await application(`${unique} Stores`);
    const { merchantCode: itsCode } = await opsDb.business.findUniqueOrThrow({
      where: { id: shop.businessId },
    });
    const ids = async (query: string) =>
      (
        (await admin.as.get(`/businesses?${query}`).expect(200)).body as {
          businesses: { id: string }[];
        }
      ).businesses.map((row) => row.id);

    expect(
      await ids(`search=${encodeURIComponent(unique.toLowerCase())}`),
    ).toEqual([shop.businessId]);
    expect(await ids(`search=${itsCode}`)).toEqual([shop.businessId]);
    expect(await ids("status=SUBMITTED")).toContain(shop.businessId);
    expect(
      await ids(`status=APPROVED&search=${encodeURIComponent(unique)}`),
    ).toEqual([]);
    await admin.as.get("/businesses?status=OPEN").expect(400);
  });

  it("opens the parts that name people only with a reason, kept in the audit trail", async () => {
    const admin = await signedInOperator(app);
    const shop = await shopWithOwner(app);
    await shop.join("CASHIER");
    const at = `/businesses/${shop.businessId}`;

    await admin.as.post(`${at}/record`, {}).expect(400);
    await admin.as.post(`${at}/record`, { reason: "abc" }).expect(400);
    const opened = await admin.as
      .post(`${at}/record`, {
        reason: "The owner called support: a cashier cannot sign in.",
      })
      .expect(200);

    expect(opened.body).toMatchObject({
      branches: [{ name: "Main shop" }],
      staff: [{ phone: shop.owner.phone, role: "OWNER" }, { role: "CASHIER" }],
    });
    expect(await auditsOf(admin, "merchant.record_opened")).toMatchObject([
      {
        businessId: shop.businessId,
        reason: "The owner called support: a cashier cannot sign in.",
      },
    ]);
  });

  it("suspends a business with a reason, which stops its phones, and reinstates it", async () => {
    const admin = await signedInOperator(app);
    const shop = await createDemoShop(opsDb);
    const sync = () =>
      caller(app, { Authorization: `Bearer ${shop.deviceToken}` }).get(
        "/sync/pull",
      );
    const at = `/businesses/${shop.businessId}`;
    await sync().expect(200);

    await admin.as.post(`${at}/suspend`, {}).expect(400);
    await admin.as
      .post(`${at}/suspend`, { reason: "Chargebacks are under investigation." })
      .expect(204);

    expect(code(await sync().expect(403))).toBe("BUSINESS_SUSPENDED");
    expect((await auditsOf(admin, "business.suspended"))[0]).toMatchObject({
      after: { status: "SUSPENDED" },
      before: { status: "APPROVED" },
      reason: "Chargebacks are under investigation.",
    });
    // Already suspended: nothing to suspend.
    await admin.as
      .post(`${at}/suspend`, { reason: "Suspending it twice." })
      .expect(409);

    await admin.as
      .post(`${at}/reinstate`, { reason: "The investigation found nothing." })
      .expect(204);
    await sync().expect(200);
    // A business never approved can be neither suspended nor reinstated.
    const draft = await application();
    await admin.as
      .post(`/businesses/${draft.businessId}/suspend`, {
        reason: "Not approved yet.",
      })
      .expect(409);
    await admin.as
      .post(`/businesses/${newId()}/suspend`, { reason: "Nobody is there." })
      .expect(404);
  });
});

describe("platform settings and the audit browser", () => {
  it("lists each setting with its default, and changes one inside its bounds", async () => {
    const admin = await signedInOperator(app);
    const key = "invitation.days_open";
    const read = async () =>
      (
        (await admin.as.get("/settings").expect(200)).body as {
          settings: { default: number; key: string; value: number }[];
        }
      ).settings.find((row) => row.key === key);
    expect(await read()).toMatchObject({ default: 7, max: 30, min: 1 });

    await admin.as.put(`/settings/${key}`, { value: 0 }).expect(400);
    await admin.as.put(`/settings/${key}`, { value: 31 }).expect(400);
    await admin.as.put(`/settings/${key}`, { value: 3.5 }).expect(400);
    await admin.as.put(`/settings/${key}`, { value: "10" }).expect(400);
    await admin.as.put("/settings/no.such.setting", { value: 1 }).expect(404);
    await admin.as.put(`/settings/${key}`, { value: 10 }).expect(204);

    expect((await read())?.value).toBe(10);
    // The merchant API reads it at once: a new invitation lasts ten days.
    const shop = await shopWithOwner(app);
    const invited = await shop.owner.as
      .post(`${shop.path}/invitations`, {
        allBranches: true,
        branchIds: [],
        name: "Kofi Mensah",
        phone: `024${String(Date.now()).slice(-7)}`,
        role: "CASHIER",
      })
      .expect(201);
    const days =
      (Date.parse((invited.body as { expiresAt: string }).expiresAt) -
        Date.now()) /
      86_400_000;
    expect(Math.round(days)).toBe(10);
    expect(
      (await auditsOf(admin, "platform_setting.changed")).at(-1),
    ).toMatchObject({ after: { value: 10 }, resourceId: key });
    await admin.as.put(`/settings/${key}`, { value: 7 }).expect(204);
  });

  it("sets how the public site says to reach Omari, for whoever may change settings", async () => {
    const admin = await signedInOperator(app);
    const contact = {
      address: "Osu, Accra",
      email: "Help@Omari.test",
      hours: "Every day",
      mapPoint: "5.556, -0.182",
      phone: "030 212 3456",
      whatsapp: "024 123 4567",
    };
    const kept = {
      ...contact,
      email: "help@omari.test",
      whatsapp: "+233241234567",
    };
    await admin.as.put("/site-contact", contact).expect(204);
    try {
      expect((await admin.as.get("/site-contact").expect(200)).body).toEqual({
        contact: kept,
      });
      const site = await request(app).get("/v1/plans/offers").expect(200);
      expect((site.body as SiteOffers).contact).toEqual(kept);

      for (const wrong of [
        { mapPoint: "Osu" },
        { mapPoint: "95.1, 10" },
        { email: "nobody" },
        { phone: "<b>1</b>" },
        { whatsapp: "12" },
      ])
        await admin.as
          .put("/site-contact", { ...contact, ...wrong })
          .expect(400);

      const other = await signedInOperator(app, await roleWith(["audit.read"]));
      await other.as.get("/site-contact").expect(403);
      await other.as.put("/site-contact", contact).expect(403);
    } finally {
      await ownerDb.platformSetting.deleteMany({
        where: { key: "site.contact" },
      });
    }
    expect((await admin.as.get("/site-contact").expect(200)).body).toEqual({
      contact: null,
    });
  });

  it("browses the audit trail by business and by action", async () => {
    const admin = await signedInOperator(app);
    const shop = await application();
    await admin.as.get(`/verification/${shop.businessId}`).expect(200);
    await admin.as.post(`/verification/${shop.businessId}/start`).expect(204);
    const entries = async (query: string) =>
      (
        (await admin.as.get(`/audit?${query}`).expect(200)).body as {
          entries: { action: string; businessId: string }[];
        }
      ).entries;

    const all = await entries(`businessId=${shop.businessId}`);
    expect(all.map((entry) => entry.action)).toEqual([
      "business.in_review",
      "verification.case_viewed",
    ]);
    expect(
      (await entries(`businessId=${shop.businessId}&action=verification.`)).map(
        (entry) => entry.action,
      ),
    ).toEqual(["verification.case_viewed"]);
    // By who acted: this operator's entries and nobody else's, their own
    // sign-in among them.
    expect(
      (await entries(`actorId=${admin.id}`)).map((entry) => entry.action),
    ).toEqual([
      "business.in_review",
      "verification.case_viewed",
      "operator.signed_in",
    ]);
    await admin.as.get("/audit?action=DROP%20TABLE").expect(400);
  });
});

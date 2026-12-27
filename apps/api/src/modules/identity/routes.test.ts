import type { AppSession, OtpPurpose } from "@omari/core";

import { newId } from "@omari/core";
import { randomInt, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { freshPhone } from "../../../test/person";
import { createApp } from "../../app";
import {
  AUDIENCES,
  hashToken,
  signAccessToken,
  verifyAccessToken,
} from "../../platform/auth";
import { appDb, opsDb } from "../../platform/db";
import { SETTINGS } from "../../platform/settings";
import { sentSms } from "../../platform/sms";
import { mountRoutes } from "../../routes";
import { personOf, requirePerson, requireStepUp } from "./index";

const app = createApp({
  mount: (express) => {
    mountRoutes(express);
    // Stands for any sensitive action: wallet change, ownership transfer.
    express.post("/sensitive", requirePerson, requireStepUp, (_req, res) => {
      res.json({ personId: personOf(res).personId });
    });
  },
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const PASSWORD = "kofi1234";
const digits = (count: number) =>
  String(randomInt(10 ** count)).padStart(count, "0");
const newPhone = () => `+2332${digits(8)}`;

/** Someone at their own address, so one test's limits never meet another's. */
function visitor() {
  const ip = `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
  const send = (
    method: "get" | "post" | "put",
    path: string,
    headers: Record<string, string> = {},
  ) =>
    request(app)[method](`/v1${path}`).set("X-Forwarded-For", ip).set(headers);
  return {
    get: (path: string, headers?: Record<string, string>) =>
      send("get", path, headers),
    ip,
    post: (path: string, body?: object, headers?: Record<string, string>) =>
      send("post", path, headers).send(body),
    put: (path: string, body?: object, headers?: Record<string, string>) =>
      send("put", path, headers).send(body),
  };
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

const lastSms = (phone: string) =>
  sentSms.filter((sms) => sms.to === phone).at(-1);
function lastCode(phone: string): string {
  const code = /\d{6}/.exec(lastSms(phone)?.text ?? "")?.[0];
  if (!code) throw new Error(`no code was texted to ${phone}`);
  return code;
}
const wrong = (code: string) => (code === "000000" ? "000001" : "000000");

const latestChallenge = (phone: string, purpose: OtpPurpose) =>
  appDb.otpChallenge.findFirstOrThrow({
    orderBy: { createdAt: "desc" },
    where: { phone, purpose },
  });

/** Moves a number's codes into the past, as if the resend timer had run out. */
const ageChallenges = (phone: string, ms = 61_000) =>
  ownerDb.$executeRaw`UPDATE otp_challenge SET created_at = created_at - make_interval(secs => ${ms / 1000}) WHERE phone = ${phone}`;

interface Account {
  installationId: string;
  phone: string;
  session: AppSession;
  visitor: ReturnType<typeof visitor>;
}

/** A person signed up on one phone. */
async function account(): Promise<Account> {
  const who = visitor();
  const installationId = randomUUID();
  // The database is never emptied: a number that is somebody's already is drawn again.
  const phone = await freshPhone((number) =>
    who
      .post("/auth/otp", { installationId, phone: number, purpose: "SIGN_UP" })
      .expect(202),
  );
  const response = await who
    .post("/auth/sign-up", {
      code: lastCode(phone),
      installationId,
      password: PASSWORD,
      phone,
    })
    .expect(201);
  return {
    installationId,
    phone,
    session: response.body as AppSession,
    visitor: who,
  };
}

/** The same person signed in from a browser, with the cookies it was given. */
async function browser(owner: Account) {
  const who = visitor();
  const credentials = { password: PASSWORD, phone: owner.phone };
  const response = await who.post("/auth/web/sign-in", credentials).expect(200);
  const set = response.get("Set-Cookie") ?? [];
  const cookie = set.map((line) => line.split(";")[0]).join("; ");
  const csrfToken = (response.body as { csrfToken: string }).csrfToken;
  return { cookie, csrfToken, response, set, visitor: who };
}

const sessionRow = (session: AppSession) =>
  appDb.deviceSession.findUniqueOrThrow({
    where: { id: session.refreshToken.split(".")[0] ?? "" },
  });

describe("POST /v1/auth/otp", () => {
  it("texts a six-digit code and stores only its hash", async () => {
    const who = visitor();
    const phone = newPhone();

    const response = await who
      .post("/auth/otp", { phone: `0${phone.slice(4)}`, purpose: "SIGN_UP" })
      .expect(202);

    const body = response.body as { expiresAt: string; resendAt: string };
    expect(Date.parse(body.expiresAt) - Date.now()).toBeGreaterThan(290_000);
    expect(Date.parse(body.resendAt) - Date.now()).toBeGreaterThan(50_000);
    const code = lastCode(phone);
    const stored = await latestChallenge(phone, "SIGN_UP");
    expect(JSON.stringify(stored)).not.toContain(code);
    expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.ip).toBe(who.ip);
  });

  it("refuses a second code inside the resend timer", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);

    const again = await who
      .post("/auth/otp", { phone, purpose: "SIGN_UP" })
      .expect(429);

    expect((again.body as { code: string }).code).toBe("RATE_LIMITED");
  });

  it.each([
    ["number", 5],
    ["phone or browser", 10],
    ["address", 30],
  ])("limits codes per %s", async (by, limit) => {
    const who = visitor();
    const phone = newPhone();
    const installationId = randomUUID();
    const hourOld = new Date(Date.now() - 59 * 60_000);
    await ownerDb.otpChallenge.createMany({
      data: Array.from({ length: limit }, () => ({
        clientHash:
          by === "phone or browser" ? hashToken(installationId) : null,
        codeHash: "0".repeat(64),
        createdAt: hourOld,
        expiresAt: hourOld,
        id: newId(),
        ip: by === "address" ? who.ip : null,
        phone: by === "number" ? phone : newPhone(),
        purpose: "SIGN_UP" as const,
      })),
    });

    await who
      .post("/auth/otp", { installationId, phone, purpose: "SIGN_UP" })
      .expect(429);
    // Someone else, elsewhere, is not held back by it.
    await visitor()
      .post("/auth/otp", { phone: newPhone(), purpose: "SIGN_UP" })
      .expect(202);
  });

  it("answers the same for a number that has an account, and texts a pointer, not a code", async () => {
    const owner = await account();
    await ageChallenges(owner.phone);

    await visitor()
      .post("/auth/otp", { phone: owner.phone, purpose: "SIGN_UP" })
      .expect(202);

    const text = lastSms(owner.phone)?.text ?? "";
    expect(text).toContain("already have an Omari account");
    expect(text).not.toMatch(/\d{6}/);
  });

  it("answers the same for a reset on a number with no account, and texts nothing", async () => {
    // The test database is never emptied: a number at random may be somebody's.
    let phone = newPhone();
    while (await ownerDb.person.findFirst({ where: { phone } }))
      phone = newPhone();

    await visitor()
      .post("/auth/otp", { phone, purpose: "PASSWORD_RESET" })
      .expect(202);

    expect(lastSms(phone)).toBeUndefined();
  });

  it.each([
    { phone: "12345", purpose: "SIGN_UP" },
    { phone: "0244123456", purpose: "STEP_UP" },
    { admin: true, phone: "0244123456", purpose: "SIGN_UP" },
  ])("refuses %j", async (body) => {
    await visitor().post("/auth/otp", body).expect(400);
  });
});

describe("POST /v1/auth/otp/check", () => {
  it("confirms a right code without using it, and keeps it good while a password is chosen", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);
    const code = lastCode(phone);

    await who
      .post("/auth/otp/check", { code, phone, purpose: "SIGN_UP" })
      .expect(204);

    const stored = await latestChallenge(phone, "SIGN_UP");
    expect(stored.consumedAt).toBeNull();
    expect(stored.expiresAt.getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    await who
      .post("/auth/sign-up", {
        code,
        installationId: randomUUID(),
        password: PASSWORD,
        phone,
      })
      .expect(201);
  });

  it("spends a try on a wrong code, and stops answering after five", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);
    const code = lastCode(phone);
    const check = (tried: string) =>
      who.post("/auth/otp/check", { code: tried, phone, purpose: "SIGN_UP" });

    for (let tries = 0; tries < 5; tries++)
      await check(wrong(code)).expect(422);

    await check(code).expect(410);
  });

  it("refuses a code sent for something else, and a number never texted", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);

    await who
      .post("/auth/otp/check", {
        code: lastCode(phone),
        phone,
        purpose: "PASSWORD_RESET",
      })
      .expect(422);
    await who
      .post("/auth/otp/check", {
        code: "123456",
        phone: newPhone(),
        purpose: "SIGN_UP",
      })
      .expect(422);
  });
});

describe("POST /v1/auth/web/sign-up", () => {
  it("creates the person and signs the browser in with the one code, so a business can be started at once", async () => {
    const who = visitor();
    const phone = await freshPhone((number) =>
      who.post("/auth/otp", { phone: number, purpose: "SIGN_UP" }).expect(202),
    );

    const response = await who
      .post("/auth/web/sign-up", {
        code: lastCode(phone),
        password: PASSWORD,
        phone,
      })
      .expect(201);

    expect((response.body as { csrfToken: string }).csrfToken).toBeTruthy();
    expect(JSON.stringify(response.body)).not.toMatch(/sessionToken|browser/);
    const cookie = (response.get("Set-Cookie") ?? [])
      .map((line) => line.split(";")[0])
      .join("; ");
    const me = await request(app)
      .get("/v1/auth/me")
      .set("Cookie", cookie)
      .expect(200);
    expect(me.body).toMatchObject({ person: { phone } });
    // The browser is known from here on: no code at the next sign-in.
    const again = await request(app)
      .post("/v1/auth/web/sign-in")
      .set("Cookie", cookie)
      .send({ password: PASSWORD, phone })
      .expect(200);
    expect((again.body as { step: string }).step).toBe("DONE");
  });

  it("refuses a wrong code and a number that is somebody's already", async () => {
    const taken = await account();
    const who = visitor();
    const phone = await freshPhone((number) =>
      who.post("/auth/otp", { phone: number, purpose: "SIGN_UP" }).expect(202),
    );

    await who
      .post("/auth/web/sign-up", {
        code: wrong(lastCode(phone)),
        password: PASSWORD,
        phone,
      })
      .expect(422);
    await who
      .post("/auth/web/sign-up", {
        code: "123456",
        password: PASSWORD,
        phone: taken.phone,
      })
      // No code was ever texted to a number that has an account.
      .expect(410);
    expect(await opsDb.person.count({ where: { phone } })).toBe(0);
  });
});

describe("POST /v1/auth/sign-up", () => {
  it("creates the person, hashes the password and signs the phone in", async () => {
    const owner = await account();

    expect(owner.session.person.phone).toBe(owner.phone);
    const person = await appDb.person.findFirstOrThrow({
      include: { credential: true },
      where: { phone: owner.phone },
    });
    expect(person.credential?.passwordHash).toMatch(/^\$argon2id\$/);
    const me = await owner.visitor
      .get("/auth/me", bearer(owner.session.accessToken))
      .expect(200);
    expect(me.body).toEqual({ person: { id: person.id, phone: owner.phone } });
    const audits = await opsDb.auditEvent.findMany({
      where: { actorId: person.id },
    });
    expect(audits.map((entry) => entry.action)).toEqual(["person.signed_up"]);
    expect(audits[0]?.ip).toBe(owner.visitor.ip);
  });

  it("refuses a wrong code, counts the try, and kills the code after five", async () => {
    const who = visitor();
    const phone = newPhone();
    const installationId = randomUUID();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);
    const code = lastCode(phone);
    const attempt = (tried: string) =>
      who.post("/auth/sign-up", {
        code: tried,
        installationId,
        password: PASSWORD,
        phone,
      });

    for (let tries = 1; tries <= 5; tries++) {
      const refused = await attempt(wrong(code)).expect(422);
      expect((refused.body as { code: string }).code).toBe("OTP_INVALID");
      expect((await latestChallenge(phone, "SIGN_UP")).attempts).toBe(tries);
    }

    const dead = await attempt(code).expect(410);
    expect((dead.body as { code: string }).code).toBe("OTP_EXPIRED");
    expect(await appDb.person.count({ where: { phone } })).toBe(0);
  });

  it("refuses a password anybody would guess, and the code still works after", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);
    const signUp = (password: string) =>
      who.post("/auth/sign-up", {
        code: lastCode(phone),
        installationId: randomUUID(),
        password,
        phone,
      });
    for (const weak of ["password1", `a${phone}`]) {
      const refused = await signUp(weak).expect(400);
      expect((refused.body as { code: string }).code).toBe("PASSWORD_WEAK");
    }
    await signUp(PASSWORD).expect(201);
  });

  it("refuses a code after five minutes", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);
    await ownerDb.otpChallenge.updateMany({
      data: { expiresAt: new Date(Date.now() - 1) },
      where: { phone },
    });

    await who
      .post("/auth/sign-up", {
        code: lastCode(phone),
        installationId: randomUUID(),
        password: PASSWORD,
        phone,
      })
      .expect(410);
  });

  it("uses a code once, even when two sign-ups race on it", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);
    const body = {
      code: lastCode(phone),
      installationId: randomUUID(),
      password: PASSWORD,
      phone,
    };

    const answers = await Promise.all([
      who.post("/auth/sign-up", body),
      who.post("/auth/sign-up", body),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 410]);
    expect(await appDb.person.count({ where: { phone } })).toBe(1);
    await who.post("/auth/sign-up", body).expect(410);
  });

  it("refuses a number that gained an account while the code was out, and keeps the first password", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);
    await appDb.person.create({ data: { id: newId(), phone } });

    const refused = await who
      .post("/auth/sign-up", {
        code: lastCode(phone),
        installationId: randomUUID(),
        password: PASSWORD,
        phone,
      })
      .expect(409);

    expect((refused.body as { code: string }).code).toBe("PHONE_TAKEN");
    expect(
      await appDb.person.findFirst({
        select: { credential: true },
        where: { phone },
      }),
    ).toEqual({ credential: null });
  });

  it.each(["short1", "12345678", "onlyletters"])(
    "refuses the password %j",
    async (password) => {
      await visitor()
        .post("/auth/sign-up", {
          code: "123456",
          installationId: randomUUID(),
          password,
          phone: newPhone(),
        })
        .expect(400);
    },
  );
});

describe("POST /v1/auth/sign-in", () => {
  it("signs in on a phone the person has used, without a code, ending the session before it", async () => {
    const owner = await account();

    const response = await owner.visitor
      .post("/auth/sign-in", {
        installationId: owner.installationId,
        password: PASSWORD,
        phone: owner.phone,
      })
      .expect(200);

    const body = response.body as { step: string } & AppSession;
    expect(body.step).toBe("DONE");
    await owner.visitor.get("/auth/me", bearer(body.accessToken)).expect(200);
    expect((await sessionRow(owner.session)).revokedReason).toBe("REPLACED");
    await owner.visitor
      .post("/auth/refresh", { refreshToken: owner.session.refreshToken })
      .expect(401);
  });

  it("asks a new phone for the code texted to the number, then signs it in", async () => {
    const owner = await account();
    const who = visitor();
    const body = {
      installationId: randomUUID(),
      password: PASSWORD,
      phone: owner.phone,
    };

    const first = await who.post("/auth/sign-in", body).expect(200);

    expect(first.body).toEqual({
      expiresAt: expect.any(String) as string,
      resendAt: expect.any(String) as string,
      step: "CODE",
    });
    const code = lastCode(owner.phone);
    const refused = await who
      .post("/auth/sign-in", { ...body, code: wrong(code) })
      .expect(422);
    expect((refused.body as { code: string }).code).toBe("OTP_INVALID");
    const second = await who
      .post("/auth/sign-in", { ...body, code })
      .expect(200);
    expect((second.body as { step: string }).step).toBe("DONE");
    // The first phone stays signed in: sessions are per phone.
    await owner.visitor
      .get("/auth/me", bearer(owner.session.accessToken))
      .expect(200);
  });

  it("fails the same way for a wrong password and a number with no account", async () => {
    const owner = await account();
    const who = visitor();

    const wrongPassword = await who
      .post("/auth/sign-in", {
        installationId: owner.installationId,
        password: "kofi12345",
        phone: owner.phone,
      })
      .expect(401);
    const noAccount = await who
      .post("/auth/sign-in", {
        installationId: randomUUID(),
        password: PASSWORD,
        phone: newPhone(),
      })
      .expect(401);

    const { requestId: _a, ...first } = wrongPassword.body as Record<
      string,
      unknown
    >;
    const { requestId: _b, ...second } = noAccount.body as Record<
      string,
      unknown
    >;
    expect(first).toEqual(second);
    expect(first.code).toBe("INVALID_CREDENTIALS");
  });

  it("pauses a number after five wrong passwords, even for the right one, until the password is reset", async () => {
    const owner = await account();
    const body = {
      installationId: owner.installationId,
      password: "wrong-password-1",
      phone: owner.phone,
    };
    for (let tries = 0; tries < 5; tries++)
      await visitor().post("/auth/sign-in", body).expect(401);

    const held = await visitor()
      .post("/auth/sign-in", { ...body, password: PASSWORD })
      .expect(429);
    expect((held.body as { code: string }).code).toBe("RATE_LIMITED");

    await ageChallenges(owner.phone);
    await visitor()
      .post("/auth/otp", { phone: owner.phone, purpose: "PASSWORD_RESET" })
      .expect(202);
    const reset = (password: string) =>
      visitor().post("/auth/password-reset", {
        code: lastCode(owner.phone),
        password,
        phone: owner.phone,
      });
    await reset("password1").expect(400);
    await reset("ama56789").expect(204);
    await visitor()
      .post("/auth/sign-in", { ...body, password: "ama56789" })
      .expect(200);
  });

  it("lets no more than five wrong passwords through when they arrive together", async () => {
    const owner = await account();
    const answers = await Promise.all(
      Array.from({ length: 12 }, () =>
        visitor().post("/auth/sign-in", {
          installationId: owner.installationId,
          password: "wrong-password-1",
          phone: owner.phone,
        }),
      ),
    );

    expect(answers.filter(({ status }) => status === 401)).toHaveLength(5);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(7);
  });

  it("does not count a right password against the address", async () => {
    const owner = await account();
    await owner.visitor
      .post("/auth/sign-in", {
        installationId: owner.installationId,
        password: PASSWORD,
        phone: owner.phone,
      })
      .expect(200);

    expect(
      await ownerDb.loginAttempt.count({
        where: { phone: owner.phone, succeeded: false },
      }),
    ).toBe(0);
  });

  it("pauses an address after thirty wrong passwords across numbers", async () => {
    const who = visitor();
    await ownerDb.loginAttempt.createMany({
      data: Array.from({ length: 30 }, () => ({
        id: newId(),
        ip: who.ip,
        phone: newPhone(),
        succeeded: false,
      })),
    });
    const owner = await account();

    await who
      .post("/auth/sign-in", {
        installationId: owner.installationId,
        password: PASSWORD,
        phone: owner.phone,
      })
      .expect(429);
  });
});

describe("one session's requests", () => {
  it("are stopped past the limit in a minute, and another session's are not", async () => {
    const quiet = await account();
    const me = (who: Account) =>
      who.visitor.get("/auth/me", bearer(who.session.accessToken));
    const limit = SETTINGS["limits.requests_per_minute.session"].default;
    const minute = () => Math.floor(Date.now() / 60_000);

    // The count starts again each minute. A burst that ran across the turn
    // of one proves nothing, so it is sent again, as someone else.
    let answers: Awaited<ReturnType<typeof me>>[];
    for (;;) {
      const busy = await account();
      const began = minute();
      answers = [];
      for (let sent = 0; sent < limit + 20; sent += 62)
        answers.push(
          ...(await Promise.all(Array.from({ length: 62 }, () => me(busy)))),
        );
      if (minute() === began) break;
    }

    expect(answers.filter(({ status }) => status === 200)).toHaveLength(limit);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(20);
    await me(quiet).expect(200);
  });
});

describe("POST /v1/auth/refresh", () => {
  const refresh = (owner: Account, refreshToken: string) =>
    owner.visitor.post("/auth/refresh", { refreshToken });

  it("trades the token for a new pair that works", async () => {
    const owner = await account();

    const response = await refresh(owner, owner.session.refreshToken).expect(
      200,
    );

    const next = response.body as AppSession;
    expect(next.refreshToken).not.toBe(owner.session.refreshToken);
    expect(next.person).toEqual(owner.session.person);
    await owner.visitor.get("/auth/me", bearer(next.accessToken)).expect(200);
    await refresh(owner, next.refreshToken).expect(200);
  });

  it("honours the token just replaced, so a lost answer can be asked for again", async () => {
    const owner = await account();
    const lost = (await refresh(owner, owner.session.refreshToken).expect(200))
      .body as AppSession;

    const again = await refresh(owner, owner.session.refreshToken).expect(200);

    const kept = again.body as AppSession;
    expect(kept.refreshToken).not.toBe(lost.refreshToken);
    await refresh(owner, kept.refreshToken).expect(200);
  });

  it("revokes the session when a token older than the last one comes back", async () => {
    const owner = await account();
    const second = (
      await refresh(owner, owner.session.refreshToken).expect(200)
    ).body as AppSession;
    const third = (await refresh(owner, second.refreshToken).expect(200))
      .body as AppSession;

    await refresh(owner, owner.session.refreshToken).expect(401);

    const row = await sessionRow(owner.session);
    expect(row.revokedReason).toBe("REFRESH_REUSED");
    // Committed before the refusal: the newest token and its access token are dead too.
    await refresh(owner, third.refreshToken).expect(401);
    await owner.visitor.get("/auth/me", bearer(third.accessToken)).expect(401);
    const audit = await opsDb.auditEvent.findFirst({
      where: { action: "session.refresh_reused", resourceId: row.id },
    });
    expect(audit?.actorId).toBe(owner.session.person.id);
  });

  it("treats the replaced token as copied once the grace period has passed, and makes the phone prove itself again", async () => {
    const owner = await account();
    await refresh(owner, owner.session.refreshToken).expect(200);
    await ownerDb.deviceSession.updateMany({
      data: { rotatedAt: new Date(Date.now() - 61_000) },
      where: { personId: owner.session.person.id },
    });

    await refresh(owner, owner.session.refreshToken).expect(401);

    expect((await sessionRow(owner.session)).revokedReason).toBe(
      "REFRESH_REUSED",
    );
    await ageChallenges(owner.phone);
    const signIn = await owner.visitor
      .post("/auth/sign-in", {
        installationId: owner.installationId,
        password: PASSWORD,
        phone: owner.phone,
      })
      .expect(200);
    expect((signIn.body as { step: string }).step).toBe("CODE");
  });

  it("answers two refreshes racing on one token without ending the session", async () => {
    const owner = await account();

    const answers = await Promise.all([
      refresh(owner, owner.session.refreshToken),
      refresh(owner, owner.session.refreshToken),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect((await sessionRow(owner.session)).revokedAt).toBeNull();
  });

  it.each([
    ["a made-up token", `${newId()}.${"a".repeat(22)}`],
    ["a token with no session id", "a".repeat(40)],
  ])("refuses %s", async (_what, refreshToken) => {
    await visitor().post("/auth/refresh", { refreshToken }).expect(401);
  });

  it("refuses the right secret for a session that has expired", async () => {
    const owner = await account();
    await ownerDb.deviceSession.updateMany({
      data: { expiresAt: new Date(Date.now() - 1) },
      where: { personId: owner.session.person.id },
    });

    await refresh(owner, owner.session.refreshToken).expect(401);
    await owner.visitor
      .get("/auth/me", bearer(owner.session.accessToken))
      .expect(401);
  });
});

describe("POST /v1/auth/sign-out", () => {
  it("ends the phone's session at once, and succeeds again with nothing to end", async () => {
    const owner = await account();
    const body = { refreshToken: owner.session.refreshToken };

    await owner.visitor.post("/auth/sign-out", body).expect(204);

    await owner.visitor
      .get("/auth/me", bearer(owner.session.accessToken))
      .expect(401);
    await owner.visitor.post("/auth/refresh", body).expect(401);
    await owner.visitor.post("/auth/sign-out", body).expect(204);
    await owner.visitor.post("/auth/sign-out").expect(204);
  });

  it("does not end a session for someone who only knows its id", async () => {
    const owner = await account();
    const sessionId = owner.session.refreshToken.split(".")[0] ?? "";

    await visitor()
      .post("/auth/sign-out", {
        refreshToken: `${sessionId}.${"a".repeat(22)}`,
      })
      .expect(204);

    await owner.visitor
      .get("/auth/me", bearer(owner.session.accessToken))
      .expect(200);
  });
});

describe("POST /v1/auth/password-reset", () => {
  it("sets the new password and signs the person out everywhere", async () => {
    const owner = await account();
    const web = await browser(owner);
    await ageChallenges(owner.phone);
    await visitor()
      .post("/auth/otp", { phone: owner.phone, purpose: "PASSWORD_RESET" })
      .expect(202);

    await visitor()
      .post("/auth/password-reset", {
        code: lastCode(owner.phone),
        password: "ama56789",
        phone: owner.phone,
      })
      .expect(204);

    await owner.visitor
      .get("/auth/me", bearer(owner.session.accessToken))
      .expect(401);
    await owner.visitor
      .post("/auth/refresh", { refreshToken: owner.session.refreshToken })
      .expect(401);
    await web.visitor.get("/auth/me", { Cookie: web.cookie }).expect(401);
    const signIn = (password: string) =>
      owner.visitor.post("/auth/sign-in", {
        installationId: owner.installationId,
        password,
        phone: owner.phone,
      });
    await signIn(PASSWORD).expect(401);
    await signIn("ama56789").expect(200);
  });

  it("refuses a sign-up code: a code works only for what it was sent for", async () => {
    const who = visitor();
    const phone = newPhone();
    await who.post("/auth/otp", { phone, purpose: "SIGN_UP" }).expect(202);

    await who
      .post("/auth/password-reset", {
        code: lastCode(phone),
        password: "ama56789",
        phone,
      })
      .expect(422);
  });

  it("fails for a number with no account as a wrong code does", async () => {
    const who = visitor();
    const phone = newPhone();
    await who
      .post("/auth/otp", { phone, purpose: "PASSWORD_RESET" })
      .expect(202);

    const refused = await who
      .post("/auth/password-reset", {
        code: "123456",
        password: "ama56789",
        phone,
      })
      .expect(422);

    expect((refused.body as { code: string }).code).toBe("OTP_INVALID");
  });
});

describe("POST /v1/auth/web/sign-in", () => {
  it("signs a new browser in by password alone, sets an httpOnly session cookie and tells the page only its CSRF token", async () => {
    const owner = await account();

    const web = await browser(owner);

    expect(web.response.body).toEqual({
      csrfToken: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      person: owner.session.person,
      step: "DONE",
    });
    const session = web.set.find((line) => line.startsWith("omari_session="));
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/SameSite=Lax/);
    expect(session).toMatch(/Path=\//);
    expect(web.set.find((line) => line.startsWith("omari_browser="))).toMatch(
      /HttpOnly/,
    );
    const me = await web.visitor
      .get("/auth/me", { Cookie: web.cookie })
      .expect(200);
    expect(me.body).toEqual({
      csrfToken: web.csrfToken,
      person: owner.session.person,
    });
  });

  it("asks a new browser for a code once the person has chosen that, and not one they have used", async () => {
    const owner = await account();
    const web = await browser(owner);
    const headers = { Cookie: web.cookie, "X-CSRF-Token": web.csrfToken };
    const signIn = (code?: string, cookie = "") =>
      web.visitor.post(
        "/auth/web/sign-in",
        { password: PASSWORD, phone: owner.phone, ...(code ? { code } : {}) },
        { Cookie: cookie },
      );
    expect(
      (await web.visitor.get("/auth/security", headers).expect(200)).body,
    ).toEqual({ codeOnNewBrowser: false });

    await web.visitor
      .put("/auth/security", { codeOnNewBrowser: true }, headers)
      .expect(204);

    const usedHere = web.cookie
      .split("; ")
      .find((pair) => pair.startsWith("omari_browser="));
    expect(
      ((await signIn(undefined, usedHere).expect(200)).body as { step: string })
        .step,
    ).toBe("DONE");
    await ageChallenges(owner.phone);
    expect(((await signIn().expect(200)).body as { step: string }).step).toBe(
      "CODE",
    );
    const code = lastCode(owner.phone);
    await signIn(wrong(code)).expect(422);
    await signIn(code).expect(200);

    // Turning it off takes a fresh code: an open page is not enough.
    const off = () =>
      web.visitor.put("/auth/security", { codeOnNewBrowser: false }, headers);
    expect(((await off().expect(403)).body as { code: string }).code).toBe(
      "STEP_UP_REQUIRED",
    );
    await web.visitor.post("/auth/step-up", undefined, headers).expect(202);
    await web.visitor
      .post("/auth/step-up/verify", { code: lastCode(owner.phone) }, headers)
      .expect(204);
    await off().expect(204);
    expect(((await signIn().expect(200)).body as { step: string }).step).toBe(
      "DONE",
    );
  });

  it("changes a password after a fresh code, and signs every other phone and browser out", async () => {
    const owner = await account();
    const web = await browser(owner);
    const second = await browser(owner);
    const as = (it: typeof web) => ({
      Cookie: it.cookie,
      "X-CSRF-Token": it.csrfToken,
    });
    const change = (password: string) =>
      web.visitor.put("/auth/password", { password }, as(web));
    expect(
      ((await change("newer5678").expect(403)).body as { code: string }).code,
    ).toBe("STEP_UP_REQUIRED");

    await ageChallenges(owner.phone);
    await web.visitor.post("/auth/step-up", undefined, as(web)).expect(202);
    await web.visitor
      .post("/auth/step-up/verify", { code: lastCode(owner.phone) }, as(web))
      .expect(204);
    await change("short").expect(400);
    await change("password1").expect(400);
    await change(`a${owner.phone}`).expect(400);
    await change("newer5678").expect(204);

    await web.visitor.get("/auth/me", as(web)).expect(200);
    await second.visitor.get("/auth/me", as(second)).expect(401);
    expect((await sessionRow(owner.session)).revokedReason).toBe(
      "PASSWORD_CHANGED",
    );
    await web.visitor
      .post("/auth/web/sign-in", { password: PASSWORD, phone: owner.phone })
      .expect(401);
  });

  it("lists the browsers a person is signed in on, and signs the others out but no phone", async () => {
    const owner = await account();
    const web = await browser(owner);
    await browser(owner);
    const headers = { Cookie: web.cookie, "X-CSRF-Token": web.csrfToken };
    const current = async () =>
      (
        (await web.visitor.get("/auth/browsers", headers).expect(200)).body as {
          browsers: { current: boolean }[];
        }
      ).browsers.map((one) => one.current);
    expect(await current()).toEqual([false, true]);
    await web.visitor
      .post("/auth/browsers/sign-out-others", undefined, headers)
      .expect(204);
    expect(await current()).toEqual([true]);
    expect((await sessionRow(owner.session)).revokedAt).toBeNull();
  });

  it("requires the CSRF token on a cookie request that changes something", async () => {
    const owner = await account();
    const web = await browser(owner);
    await ageChallenges(owner.phone);
    const stepUp = (headers: Record<string, string>) =>
      web.visitor.post("/auth/step-up", undefined, {
        Cookie: web.cookie,
        ...headers,
      });

    const missing = await stepUp({}).expect(403);
    expect((missing.body as { code: string }).code).toBe("CSRF_FAILED");
    await stepUp({ "X-CSRF-Token": "0".repeat(64) }).expect(403);
    const other = await browser(await account());
    await stepUp({ "X-CSRF-Token": other.csrfToken }).expect(403);
    await stepUp({ "X-CSRF-Token": web.csrfToken }).expect(202);
  });

  it("signs out by cookie: the session ends and the cookie is cleared", async () => {
    const owner = await account();
    const web = await browser(owner);

    const out = await web.visitor
      .post("/auth/sign-out", undefined, { Cookie: web.cookie })
      .expect(204);

    expect((out.get("Set-Cookie") ?? []).join()).toMatch(/omari_session=;/);
    await web.visitor.get("/auth/me", { Cookie: web.cookie }).expect(401);
  });
});

describe("step-up", () => {
  it("guards a sensitive action until this session confirms a fresh code, for five minutes", async () => {
    const owner = await account();
    const headers = bearer(owner.session.accessToken);
    const sensitiveStatus = async () =>
      (await request(app).post("/sensitive").set(headers)).status;

    const refused = await request(app)
      .post("/sensitive")
      .set(headers)
      .expect(403);
    expect((refused.body as { code: string }).code).toBe("STEP_UP_REQUIRED");

    await ageChallenges(owner.phone);
    await owner.visitor.post("/auth/step-up", undefined, headers).expect(202);
    const code = lastCode(owner.phone);
    await owner.visitor
      .post("/auth/step-up/verify", { code: wrong(code) }, headers)
      .expect(422);
    expect(await sensitiveStatus()).toBe(403);
    await owner.visitor
      .post("/auth/step-up/verify", { code }, headers)
      .expect(204);
    expect(await sensitiveStatus()).toBe(200);

    await ownerDb.deviceSession.updateMany({
      data: { steppedUpAt: new Date(Date.now() - 5 * 60_000 - 1) },
      where: { personId: owner.session.person.id },
    });
    expect(await sensitiveStatus()).toBe(403);
  });

  it("confirms one session, not the person's others", async () => {
    const owner = await account();
    const web = await browser(owner);
    const headers = bearer(owner.session.accessToken);
    await ageChallenges(owner.phone);
    await owner.visitor.post("/auth/step-up", undefined, headers).expect(202);
    await owner.visitor
      .post("/auth/step-up/verify", { code: lastCode(owner.phone) }, headers)
      .expect(204);

    await request(app)
      .post("/sensitive")
      .set({ Cookie: web.cookie, "X-CSRF-Token": web.csrfToken })
      .expect(403);
    await request(app).post("/sensitive").set(headers).expect(200);
  });

  it("is refused without a session", async () => {
    await visitor().post("/auth/step-up").expect(401);
    await visitor()
      .post("/auth/step-up/verify", { code: "123456" })
      .expect(401);
  });
});

describe("INVARIANT: realms cannot cross", () => {
  const me = (headers: Record<string, string>) =>
    visitor().get("/auth/me", headers);

  it("refuses a console token on the merchant API, though the signature and session are real", async () => {
    const owner = await account();
    const claims = {
      sessionId: owner.session.refreshToken.split(".")[0] ?? "",
      subject: owner.session.person.id,
    };
    const merchant = await signAccessToken(AUDIENCES.MERCHANT, claims, 60);
    const console_ = await signAccessToken(AUDIENCES.CONSOLE, claims, 60);

    await me(bearer(merchant)).expect(200);
    await me(bearer(console_)).expect(401);
  });

  it("refuses a merchant token where a console token is checked", async () => {
    const owner = await account();

    expect(
      await verifyAccessToken(AUDIENCES.CONSOLE, owner.session.accessToken),
    ).toBeNull();
    expect(
      await verifyAccessToken(AUDIENCES.MERCHANT, owner.session.accessToken),
    ).toMatchObject({ subject: owner.session.person.id });
  });

  it("refuses each kind of merchant credential offered as another", async () => {
    const owner = await account();
    const web = await browser(owner);
    const sessionCookie = web.cookie
      .split("; ")
      .find((pair) => pair.startsWith("omari_session="));
    const sessionToken = sessionCookie?.split("=")[1] ?? "";

    // A browser's session token is not a bearer token.
    await me(bearer(sessionToken)).expect(401);
    // The app's tokens are not a session cookie.
    await me({ Cookie: `omari_session=${owner.session.accessToken}` }).expect(
      401,
    );
    await me({ Cookie: `omari_session=${owner.session.refreshToken}` }).expect(
      401,
    );
    // A refresh token is not an access token, and the reverse.
    await me(bearer(owner.session.refreshToken)).expect(401);
    // Too long to be a refresh token: refused at the boundary.
    await visitor()
      .post("/auth/refresh", { refreshToken: owner.session.accessToken })
      .expect(400);
    await visitor()
      .post("/auth/refresh", { refreshToken: sessionToken.padEnd(30, "a") })
      .expect(401);
  });

  it.each([
    ["no credentials", {}],
    ["a token that is not one", bearer("not-a-token")],
    ["an unsigned token", bearer("eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.")],
  ])("refuses %s", async (_what, headers) => {
    await me(headers).expect(401);
  });

  it("refuses an expired token and one signed with another secret", async () => {
    const owner = await account();
    const claims = {
      sessionId: owner.session.refreshToken.split(".")[0] ?? "",
      subject: owner.session.person.id,
    };
    const expired = await signAccessToken(AUDIENCES.MERCHANT, claims, -1);
    const [header, payload] = owner.session.accessToken.split(".");
    const forged = `${header ?? ""}.${payload ?? ""}.${"A".repeat(43)}`;

    await me(bearer(expired)).expect(401);
    await me(bearer(forged)).expect(401);
  });
});

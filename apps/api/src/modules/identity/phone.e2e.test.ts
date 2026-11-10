import type { AddressInfo } from "node:net";

import { randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ApiError, createApi } from "../../../../mobile/src/lib/api";
import { createSession, type Vault } from "../../../../mobile/src/lib/session";
import { ownerDb } from "../../../test/db";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { sentSms } from "../../platform/sms";
import { mountRoutes } from "../../routes";

/*
 * The phone's own session code against the real API over HTTP (build plan
 * 1.1): only the screens and the secure store are missing.
 */
const server = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
}).listen(0);
let baseUrl = "";

beforeAll(() => {
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(async () => {
  server.close();
  await Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]);
});

const PASSWORD = "kofi1234";
const newPhone = () => `+2332${String(randomInt(10 ** 8)).padStart(8, "0")}`;

function lastCode(phone: string): string {
  const text = sentSms.filter((sms) => sms.to === phone).at(-1)?.text ?? "";
  const code = /\d{6}/.exec(text)?.[0];
  if (!code) throw new Error(`no code was texted to ${phone}`);
  return code;
}

const waitOutResendTimer = (phone: string) =>
  ownerDb.$executeRaw`UPDATE otp_challenge SET created_at = created_at - interval '61 seconds' WHERE phone = ${phone}`;

/** A phone: its own address, secure store and install id, and a clock a test can move. */
function phone(options: { baseUrl?: string } = {}) {
  const ip = `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
  let stored: null | string = null;
  const vault: Vault = {
    get: () => Promise.resolve(stored),
    set: (value) => {
      stored = value;
      return Promise.resolve();
    },
  };
  const clock = { ahead: 0 };
  const calls: string[] = [];
  const installationId = randomUUID();
  const make = (url: string, timeoutMs = 15_000) =>
    createSession({
      api: createApi({
        appVersion: "0.1.0",
        baseUrl: url,
        fetch: (input, init) => {
          calls.push((input as string).replace(/^.*\/v1/, ""));
          const headers = new Headers(init?.headers);
          headers.set("X-Forwarded-For", ip);
          return fetch(input, { ...init, headers });
        },
        timeoutMs,
      }),
      installationId: () => Promise.resolve(installationId),
      now: () => Date.now() + clock.ahead,
      vault,
    });
  return {
    calls,
    clock,
    /** The same phone with no network: nothing listens at this address. */
    offline: () => make("http://127.0.0.1:9", 500),
    session: make(options.baseUrl ?? baseUrl),
    /** The app restarted: a new session object over the same secure store. */
    restart: () => make(options.baseUrl ?? baseUrl),
    stored: () => stored,
  };
}

async function signedUp() {
  const device = phone();
  const number = newPhone();
  await device.session.sendCode(number, "SIGN_UP");
  const code = lastCode(number);
  await device.session.checkCode(number, "SIGN_UP", code);
  await device.session.signUp({ code, password: PASSWORD, phone: number });
  return { device, number };
}

const me = (session: ReturnType<typeof phone>["session"]) =>
  session.request("GET", "/auth/me");

describe("a phone signing up and staying signed in", () => {
  it("signs up with the texted code, and is still signed in after a restart", async () => {
    const { device, number } = await signedUp();

    expect(device.session.person()?.phone).toBe(number);
    expect(await me(device.session)).toMatchObject({
      person: { phone: number },
    });

    const restarted = device.restart();
    expect(restarted.person()).toBeNull();
    await restarted.load();
    expect(restarted.person()?.phone).toBe(number);
    expect(await me(restarted)).toMatchObject({ person: { phone: number } });
  });

  it("tells a wrong code on the code screen, before a password is asked for", async () => {
    const device = phone();
    const number = newPhone();
    await device.session.sendCode(number, "SIGN_UP");
    const code = lastCode(number);

    await expect(
      device.session.checkCode(
        number,
        "SIGN_UP",
        code === "000000" ? "000001" : "000000",
      ),
    ).rejects.toMatchObject({ code: "OTP_INVALID" });
    await device.session.checkCode(number, "SIGN_UP", code);
  });

  it("refreshes a token about to expire, once, however many calls are waiting", async () => {
    const { device } = await signedUp();
    const before = device.stored();
    device.clock.ahead = 14.5 * 60_000;
    device.calls.length = 0;

    await Promise.all([
      me(device.session),
      me(device.session),
      me(device.session),
    ]);

    expect(
      device.calls.filter((path) => path === "/auth/refresh"),
    ).toHaveLength(1);
    expect(device.stored()).not.toBe(before);
    // The new pair was kept: the app restarts and carries on.
    const restarted = device.restart();
    await restarted.load();
    await me(restarted);
  });

  it("stays signed in through no network, and carries on when it returns", async () => {
    const { device, number } = await signedUp();
    device.clock.ahead = 16 * 60_000;
    const offline = device.offline();
    await offline.load();

    await expect(me(offline)).rejects.toMatchObject({ code: "OFFLINE" });

    expect(offline.person()?.phone).toBe(number);
    expect(device.stored()).not.toBeNull();
    expect(await me(device.session)).toMatchObject({
      person: { phone: number },
    });
  });

  it("is signed out when the server ends the session, and says so", async () => {
    const { device } = await signedUp();
    const seen: unknown[] = [];
    await ownerDb.deviceSession.updateMany({
      data: { revokedAt: new Date(), revokedReason: "REPLACED" },
      where: { person: { phone: device.session.person()?.phone ?? "" } },
    });

    await me(device.session).catch((error: unknown) => seen.push(error));

    expect(seen[0]).toBeInstanceOf(ApiError);
    expect(seen[0]).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(device.session.person()).toBeNull();
    expect(device.stored()).toBeNull();
  });

  it("signs out, then back in on the same phone without a code", async () => {
    const { device, number } = await signedUp();

    await device.session.signOut();

    expect(device.session.person()).toBeNull();
    await expect(me(device.session)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    expect(
      await device.session.signIn({ password: PASSWORD, phone: number }),
    ).toBeNull();
    expect(await me(device.session)).toMatchObject({
      person: { phone: number },
    });
  });

  it("signs out with no network: the phone forgets the session at once", async () => {
    const { device } = await signedUp();
    const offline = device.offline();
    await offline.load();

    await offline.signOut();

    expect(offline.person()).toBeNull();
    expect(device.stored()).toBeNull();
  });

  it("asks a second phone for the texted code before signing it in", async () => {
    const { number } = await signedUp();
    const second = phone();
    await waitOutResendTimer(number);

    const sent = await second.session.signIn({
      password: PASSWORD,
      phone: number,
    });

    expect(Date.parse(sent?.resendAt ?? "")).toBeGreaterThan(Date.now());
    expect(second.session.person()).toBeNull();
    expect(
      await second.session.signIn({
        code: lastCode(number),
        password: PASSWORD,
        phone: number,
      }),
    ).toBeNull();
    expect(second.session.person()?.phone).toBe(number);
  });

  it("resets a forgotten password and signs in with the new one", async () => {
    const { device, number } = await signedUp();
    await waitOutResendTimer(number);

    await device.session.sendCode(number, "PASSWORD_RESET");
    const code = lastCode(number);
    await device.session.checkCode(number, "PASSWORD_RESET", code);
    await device.session.resetPassword({
      code,
      password: "ama56789",
      phone: number,
    });

    await expect(
      device.session.signIn({ password: PASSWORD, phone: number }),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect(
      await device.session.signIn({ password: "ama56789", phone: number }),
    ).toBeNull();
  });
});

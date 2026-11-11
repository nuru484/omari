import type { AppSession } from "@omari/core";
import type { Express } from "express";

import { randomInt, randomUUID } from "node:crypto";
import request from "supertest";

import { sentSms } from "../src/platform/sms";

// Never ending 00 to 09: the memory provider reads those endings of a
// wallet's or a payer's number as a script (a provider that does not
// answer, a name that is not given), and a test that wants one says so.
export const newPhone = (): string =>
  `+2332${String(randomInt(10 ** 6)).padStart(6, "0")}${String(randomInt(10, 100))}`;

/** The last six-digit code texted to a number. */
export function lastCode(phone: string): string {
  const text = sentSms.filter((sms) => sms.to === phone).at(-1)?.text ?? "";
  const code = /\d{6}/.exec(text)?.[0];
  if (!code) throw new Error(`no code was texted to ${phone}`);
  return code;
}

/**
 * Asks for a sign-up code for a number nobody has. The test database is
 * never emptied, so now and then a random number is somebody's already,
 * and sign-up texts those a notice with no code: another number is drawn.
 */
export async function freshPhone(
  ask: (phone: string) => Promise<unknown>,
): Promise<string> {
  for (let tries = 0; ; tries++) {
    const phone = newPhone();
    await ask(phone);
    // A number that already has an account is texted too, but a notice
    // with no code in it: only a code means the number was free.
    const texted = sentSms.filter((sms) => sms.to === phone).at(-1)?.text;
    if (/\d{6}/.test(texted ?? "") || tries === 4) return phone;
  }
}

export const wrongCode = (code: string): string =>
  code === "000000" ? "000001" : "000000";

export interface TestPerson {
  /** Requests as this person, from their own address. */
  as: ReturnType<typeof caller>;
  personId: string;
  phone: string;
  session: AppSession;
}

/**
 * Sends requests from one address with one set of headers, so the per-IP
 * limits of one test never meet another's.
 */
export function caller(app: Express, headers: Record<string, string> = {}) {
  const ip = `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
  const send = (method: "get" | "post" | "put", path: string) =>
    request(app)[method](`/v1${path}`).set("X-Forwarded-For", ip).set(headers);
  return {
    get: (path: string) => send("get", path),
    ip,
    post: (path: string, body?: object) => send("post", path).send(body),
    put: (path: string, body?: object) => send("put", path).send(body),
    /** Sends a file as the request body. */
    upload: (path: string, bytes: Buffer, type = "image/jpeg") =>
      send("put", path).set("Content-Type", type).send(bytes),
  };
}

/** A person signed up through the API, on one phone. */
export async function signedUp(app: Express): Promise<TestPerson> {
  const installationId = randomUUID();
  const anyone = caller(app);
  const phone = await freshPhone((number) =>
    anyone
      .post("/auth/otp", { installationId, phone: number, purpose: "SIGN_UP" })
      .expect(202),
  );
  const response = await anyone
    .post("/auth/sign-up", {
      code: lastCode(phone),
      installationId,
      password: "kofi1234",
      phone,
    })
    .expect(201);
  const session = response.body as AppSession;
  return {
    as: caller(app, { Authorization: `Bearer ${session.accessToken}` }),
    personId: session.person.id,
    phone,
    session,
  };
}

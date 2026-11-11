import type { Express } from "express";

import { newId } from "@omari/core";
import { randomBytes, randomInt } from "node:crypto";
import request from "supertest";

import { opsDb } from "../src/platform/db";
import { sealField } from "../src/platform/field-crypto";
import { hashPassword } from "../src/platform/password";
import { newTotpSecret, totpCode, totpStep } from "../src/platform/totp";

export const BANK_PASSWORD = "correct-horse-battery";

const address = () =>
  `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;

/** Requests to the bank portal from one address, with one set of headers. */
export function bankCaller(app: Express, headers: Record<string, string> = {}) {
  const ip = address();
  const send = (method: "get" | "post", path: string) =>
    request(app)
      [method](`/v1/bank${path}`)
      .set("X-Forwarded-For", ip)
      .set(headers);
  return {
    get: (path: string) => send("get", path),
    post: (path: string, body?: object) => send("post", path).send(body),
  };
}

// This database is never emptied, and an owner is offered the banks Omari
// works with: banks earlier runs made are set aside once, or one day they
// crowd a new one off the list.
let setAside: Promise<unknown> | undefined;
const setAsideOldBanks = () =>
  (setAside ??= opsDb.bank.updateMany({
    data: { active: false },
    where: { active: true, createdAt: { lt: new Date(Date.now() - 600_000) } },
  }));

/** A bank nobody else in this database is. */
export async function newBank(): Promise<{ id: string; name: string }> {
  await setAsideOldBanks();
  const id = newId();
  const name = `Test Bank ${randomBytes(4).toString("hex")}`;
  await opsDb.bank.create({ data: { id, name } });
  return { id, name };
}

export interface TestBankUser {
  as: ReturnType<typeof bankCaller>;
  bankId: string;
  bankName: string;
  /** The authenticator's code for now, or for a step away from now. */
  code: (stepsFromNow?: number) => string;
  cookie: string;
  email: string;
  id: string;
}

/**
 * An active bank user with a confirmed authenticator, written straight in,
 * and signed in through the API. Enrolment is tested on its own.
 */
export async function signedInBankUser(
  app: Express,
  bank?: { id: string; name: string },
): Promise<TestBankUser> {
  const at = bank ?? (await newBank());
  const id = newId();
  const email = `officer-${randomBytes(6).toString("hex")}@bank.test`;
  const secret = newTotpSecret();
  await opsDb.bankUser.create({
    data: {
      bankId: at.id,
      email,
      id,
      name: "Test Officer",
      passwordHash: await hashPassword(BANK_PASSWORD),
      status: "ACTIVE",
      totpConfirmedAt: new Date(),
      totpSecretEnc: sealField(secret, id),
    },
  });
  const code = (stepsFromNow = 0) =>
    totpCode(secret, totpStep() + stepsFromNow);
  const signedIn = await bankCaller(app)
    .post("/auth/sign-in", { code: code(), email, password: BANK_PASSWORD })
    .expect(200);
  const cookie = (signedIn.get("Set-Cookie") ?? [])
    .map((line) => line.split(";")[0])
    .join("; ");
  return {
    as: bankCaller(app, {
      Cookie: cookie,
      "X-CSRF-Token": (signedIn.body as { csrfToken: string }).csrfToken,
    }),
    bankId: at.id,
    bankName: at.name,
    code,
    cookie,
    email,
    id,
  };
}

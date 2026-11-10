import type { OperatorPermission } from "@omari/core";
import type { Express } from "express";

import { newId } from "@omari/core";
import { randomBytes, randomInt } from "node:crypto";
import request from "supertest";

import { opsDb } from "../src/platform/db";
import { sealField } from "../src/platform/field-crypto";
import { hashPassword } from "../src/platform/password";
import { newTotpSecret, totpCode, totpStep } from "../src/platform/totp";

export const OPERATOR_PASSWORD = "correct-horse-battery";
/** The built-in role's id, from the console's migration. */
export const ADMIN_ROLE = "01900000-0000-7000-8000-000000000001";

const address = () =>
  `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;

/** Requests to the console from one address, with one set of headers. */
export function consoleCaller(
  app: Express,
  headers: Record<string, string> = {},
) {
  const ip = address();
  const send = (method: "delete" | "get" | "post" | "put", path: string) =>
    request(app)
      [method](`/v1/console${path}`)
      .set("X-Forwarded-For", ip)
      .set(headers);
  return {
    delete: (path: string) => send("delete", path),
    get: (path: string) => send("get", path),
    post: (path: string, body?: object) => send("post", path).send(body),
    put: (path: string, body?: object) => send("put", path).send(body),
  };
}

export interface TestOperator {
  as: ReturnType<typeof consoleCaller>;
  cookie: string;
  email: string;
  id: string;
  /** The authenticator's code for now, or for a step away from now. */
  code: (stepsFromNow?: number) => string;
  secret: string;
}

/** A role holding exactly these permissions. */
export async function roleWith(
  permissions: OperatorPermission[],
): Promise<string> {
  const id = newId();
  await opsDb.operatorRole.create({
    data: { id, name: `role-${id.slice(-12)}`, permissions },
  });
  return id;
}

/**
 * An active operator with a confirmed authenticator, written straight in,
 * and signed in through the API. Enrolment is tested on its own.
 */
export async function signedInOperator(
  app: Express,
  roleId: string = ADMIN_ROLE,
): Promise<TestOperator> {
  const id = newId();
  const email = `op-${randomBytes(6).toString("hex")}@omari.test`;
  const secret = newTotpSecret();
  await opsDb.operator.create({
    data: {
      email,
      id,
      name: "Test Operator",
      passwordHash: await hashPassword(OPERATOR_PASSWORD),
      roleId,
      status: "ACTIVE",
      totpConfirmedAt: new Date(),
      totpSecretEnc: sealField(secret, id),
    },
  });
  const code = (stepsFromNow = 0) =>
    totpCode(secret, totpStep() + stepsFromNow);
  const signedIn = await consoleCaller(app)
    .post("/auth/sign-in", { code: code(), email, password: OPERATOR_PASSWORD })
    .expect(200);
  const cookie = (signedIn.get("Set-Cookie") ?? [])
    .map((line) => line.split(";")[0])
    .join("; ");
  return {
    as: consoleCaller(app, {
      Cookie: cookie,
      "X-CSRF-Token": (signedIn.body as { csrfToken: string }).csrfToken,
    }),
    code,
    cookie,
    email,
    id,
    secret,
  };
}

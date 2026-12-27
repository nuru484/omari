import { AppError, type AppSession, newId, newToken } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { csrfTokenFor, hashToken } from "../../platform/auth";
import { appDb, isUniqueViolation, type Tx } from "../../platform/db";
import { hashPassword, refuseWeak } from "../../platform/password";
import { checkOtp, otpError } from "./otp";
import { appSession, openDeviceSession, openWebSession } from "./sessions";
import type { WebSignedIn } from "./sign-in.usecase";

interface NewPerson {
  code: string;
  password: string;
  phone: string;
}

/**
 * Creates the person a phone number belongs to, once the code texted to it
 * comes back, and opens their first session in the same transaction. The
 * password is hashed only after the code proves right.
 */
async function createPerson<T>(
  input: NewPerson,
  realm: "APP" | "WEB",
  open: (tx: Tx, personId: string) => Promise<T>,
): Promise<{ id: string; opened: T }> {
  const { phone } = input;
  const result = await appDb
    .$transaction(async (tx) => {
      const verdict = await checkOtp(tx, phone, "SIGN_UP", input.code);
      if (verdict !== "OK") return { verdict };
      await refuseWeak(input.password, phone);
      const id = newId();
      await tx.person.create({
        data: {
          credential: {
            create: { passwordHash: await hashPassword(input.password) },
          },
          id,
          phone,
        },
      });
      const opened = await open(tx, id);
      await writeAudit(tx, {
        action: "person.signed_up",
        actor: { id, type: "PERSON" },
        realm,
        resource: { id, type: "person" },
      });
      return { id, opened, verdict };
    })
    .catch((error: unknown) => {
      if (isUniqueViolation(error)) throw new AppError("PHONE_TAKEN");
      throw error;
    });
  if (result.verdict !== "OK") throw otpError(result.verdict);
  return { id: result.id, opened: result.opened };
}

/** Signs a new person up on a phone, and signs that phone in. */
export async function signUp(
  input: { installationId: string } & NewPerson,
): Promise<AppSession> {
  const { id, opened } = await createPerson(input, "APP", (tx, personId) =>
    openDeviceSession(tx, personId, hashToken(input.installationId)),
  );
  return appSession(
    { id, phone: input.phone },
    opened.sessionId,
    opened.refreshToken,
  );
}

/**
 * Signs a new person up from a browser, and signs that browser in: the
 * code that proved the number proves the browser too, so no second code
 * is asked for (design 6.2).
 */
export async function signUpWeb(
  input: NewPerson,
  browserToken: string | undefined,
): Promise<WebSignedIn> {
  const browser = browserToken ?? newToken();
  const { id, opened } = await createPerson(input, "WEB", (tx, personId) =>
    openWebSession(tx, personId, hashToken(browser)),
  );
  return {
    browserToken: browser,
    csrfToken: csrfTokenFor(opened),
    person: { id, phone: input.phone },
    sessionToken: opened,
  };
}

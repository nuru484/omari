import { AppError, type AppSession, newId } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { hashToken } from "../../platform/auth";
import { appDb, isUniqueViolation } from "../../platform/db";
import { hashPassword } from "../../platform/password";
import { checkOtp, otpError } from "./otp";
import { appSession, openDeviceSession } from "./sessions";

/**
 * Creates the person a phone number belongs to, once the code texted to it
 * comes back, and signs this phone in. The password is hashed only after
 * the code proves right.
 */
export async function signUp(input: {
  code: string;
  installationId: string;
  password: string;
  phone: string;
}): Promise<AppSession> {
  const { phone } = input;
  const result = await appDb
    .$transaction(async (tx) => {
      const verdict = await checkOtp(tx, phone, "SIGN_UP", input.code);
      if (verdict !== "OK") return { verdict };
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
      const opened = await openDeviceSession(
        tx,
        id,
        hashToken(input.installationId),
      );
      await writeAudit(tx, {
        action: "person.signed_up",
        actor: { id, type: "PERSON" },
        realm: "APP",
        resource: { id, type: "person" },
      });
      return { id, opened, verdict };
    })
    .catch((error: unknown) => {
      if (isUniqueViolation(error)) throw new AppError("PHONE_TAKEN");
      throw error;
    });
  if (result.verdict !== "OK") throw otpError(result.verdict);
  return appSession(
    { id: result.id, phone },
    result.opened.sessionId,
    result.opened.refreshToken,
  );
}

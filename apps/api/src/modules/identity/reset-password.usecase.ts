import { AppError, newId } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { appDb } from "../../platform/db";
import { currentContext } from "../../platform/logging";
import { hashPassword, refuseWeak } from "../../platform/password";
import { checkOtp, otpError } from "./otp";
import { revokeAllSessions } from "./sessions";

/**
 * Sets a new password once the code texted to the number comes back, and
 * ends every session the person has: whoever knew the old password is out.
 * A number with no account fails as a wrong code does.
 */
export async function resetPassword(input: {
  code: string;
  password: string;
  phone: string;
}): Promise<void> {
  const { phone } = input;
  const verdict = await appDb.$transaction(async (tx) => {
    const checked = await checkOtp(tx, phone, "PASSWORD_RESET", input.code);
    if (checked !== "OK") return checked;
    const person = await tx.person.findFirst({
      select: { id: true, lockedAt: true },
      where: { deletedAt: null, phone },
    });
    if (!person) return "INVALID";
    // Whoever holds the number of a locked person sets no password.
    if (person.lockedAt !== null) return "LOCKED";
    await refuseWeak(input.password, phone);
    const passwordHash = await hashPassword(input.password);
    await tx.personCredential.upsert({
      create: { passwordHash, personId: person.id },
      update: { passwordHash, updatedAt: new Date() },
      where: { personId: person.id },
    });
    await revokeAllSessions(tx, person.id, "PASSWORD_RESET");
    // Counts as a good sign-in: the wrong tries before it no longer hold the number.
    await tx.loginAttempt.create({
      data: {
        id: newId(),
        ip: currentContext()?.ip ?? null,
        phone,
        succeeded: true,
      },
    });
    await writeAudit(tx, {
      action: "person.password_reset",
      actor: { id: person.id, type: "PERSON" },
      realm: "APP",
      resource: { id: person.id, type: "person" },
    });
    return "OK";
  });
  if (verdict === "LOCKED") throw new AppError("ACCOUNT_LOCKED");
  if (verdict !== "OK") throw otpError(verdict);
}

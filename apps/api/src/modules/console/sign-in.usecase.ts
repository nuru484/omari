import {
  AppError,
  type ConsoleSession,
  type ConsoleSignInStep,
  newId,
  newToken,
} from "@omari/core";
import { randomBytes } from "node:crypto";

import { writeAudit } from "../../platform/audit";
import { csrfTokenFor, hashToken } from "../../platform/auth";
import { opsDb } from "../../platform/db";
import { openField, sealField } from "../../platform/field-crypto";
import { verifyAgainstNothing, verifyPassword } from "../../platform/password";
import { newTotpSecret, totpUri, verifyTotp } from "../../platform/totp";
import { toOperatorView } from "./operator";

const MINUTE = 60_000;
/** Wrong passwords or codes in a row before sign-in pauses. */
export const SIGN_IN_TRIES = 5;
export const LOCK_MS = 15 * MINUTE;
export const SESSION_TTL_MS = 12 * 60 * MINUTE;
const RECOVERY_CODES = 8;
const ISSUER = "Omari Console";

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
/** Ten characters with nothing that reads as something else, shown as two fives. */
function recoveryCode(): string {
  const bytes = randomBytes(10);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length] ?? "a").join(
    "",
  );
}

/** Pauses an operator whose tries are all spent, and gives them back for after. */
const pause = (operatorId: string) =>
  opsDb.operator.updateMany({
    data: { failedSignIns: 0, lockedUntil: new Date(Date.now() + LOCK_MS) },
    where: {
      failedSignIns: { gte: SIGN_IN_TRIES },
      id: operatorId,
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
    },
  });

/** What a sign-in sets as its cookie, beside what the page is told. */
export interface ConsoleSignedIn extends ConsoleSession {
  sessionToken: string;
  step: "DONE";
}

/**
 * Signs an operator in to the console: email, password and an authenticator
 * code, always (design 6.2). Without a code the answer says what is needed:
 * the code, or at the first sign-in the secret to add to an authenticator.
 * The first right code confirms the authenticator and shows the recovery
 * codes once. A code works once; a recovery code is spent when used. Five
 * wrong passwords or codes in a row pause the operator for fifteen minutes,
 * and an unknown email fails exactly as a wrong password does.
 */
export async function consoleSignIn(input: {
  code?: string | undefined;
  email: string;
  password: string;
}): Promise<ConsoleSignedIn | ConsoleSignInStep> {
  const operator = await opsDb.operator.findUnique({
    include: { role: true },
    where: { email: input.email },
  });
  // A try is spent before anything is compared, one at a time, so tries
  // that arrive together cannot all be let through.
  if (operator) {
    const open = {
      id: operator.id,
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
    };
    const spent = await opsDb.operator.updateMany({
      data: { failedSignIns: { increment: 1 } },
      where: { ...open, failedSignIns: { lt: SIGN_IN_TRIES } },
    });
    if (spent.count === 0) {
      // Tries left spent by requests that never finished still pause.
      await pause(operator.id);
      throw new AppError("RATE_LIMITED", "operator is locked");
    }
  }

  /** Leaves the try spent, and pauses the operator once the fifth is. */
  const failed = async (code: "INVALID_CREDENTIALS" | "OTP_INVALID") => {
    if (operator) await pause(operator.id);
    return new AppError(code);
  };

  const usable = operator?.status === "ACTIVE" && operator.passwordHash;
  const right = usable
    ? await verifyPassword(input.password, usable)
    : await verifyAgainstNothing(input.password);
  if (!operator || !right) throw await failed("INVALID_CREDENTIALS");

  const enrolled = operator.totpConfirmedAt !== null;
  let secret = operator.totpSecretEnc
    ? openField(operator.totpSecretEnc, operator.id)
    : null;
  if (input.code === undefined) {
    // The password was right and no code was tried: the try comes back.
    await opsDb.operator.updateMany({
      data: { failedSignIns: { decrement: 1 } },
      where: { failedSignIns: { gt: 0 }, id: operator.id },
    });
    if (enrolled) return { step: "TOTP" };
    if (!secret) {
      secret = newTotpSecret();
      await opsDb.operator.update({
        data: { totpSecretEnc: sealField(secret, operator.id) },
        where: { id: operator.id },
      });
    }
    return {
      secret,
      step: "ENROL",
      uri: totpUri(secret, operator.email, ISSUER),
    };
  }
  if (!secret) throw await failed("OTP_INVALID");

  let recoveryCodes: string[] | undefined;
  if (/^\d{6}$/.test(input.code)) {
    const step = verifyTotp(secret, input.code);
    if (step === null) throw await failed("OTP_INVALID");
    if (!enrolled)
      recoveryCodes = Array.from({ length: RECOVERY_CODES }, recoveryCode);
    // A code works once: the step must be later than any accepted before,
    // whatever else is signing in beside this.
    const used = await opsDb.operator.updateMany({
      data: {
        totpLastStep: BigInt(step),
        ...(recoveryCodes
          ? {
              recoveryHashes: recoveryCodes.map(hashToken),
              totpConfirmedAt: new Date(),
            }
          : {}),
      },
      where: {
        id: operator.id,
        OR: [{ totpLastStep: null }, { totpLastStep: { lt: BigInt(step) } }],
      },
    });
    if (used.count === 0) throw await failed("OTP_INVALID");
  } else {
    // A recovery code, for an operator without their authenticator.
    const hash = hashToken(input.code);
    if (!enrolled || !operator.recoveryHashes.includes(hash))
      throw await failed("OTP_INVALID");
    const spent = await opsDb.operator.updateMany({
      data: {
        recoveryHashes: operator.recoveryHashes.filter((kept) => kept !== hash),
      },
      where: { id: operator.id, recoveryHashes: { has: hash } },
    });
    if (spent.count === 0) throw await failed("OTP_INVALID");
  }

  const sessionToken = newToken();
  await opsDb.$transaction(async (tx) => {
    await tx.operator.update({
      data: { failedSignIns: 0, lockedUntil: null },
      where: { id: operator.id },
    });
    await tx.operatorSession.create({
      data: {
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        id: newId(),
        operatorId: operator.id,
        tokenHash: hashToken(sessionToken),
      },
    });
    await writeAudit(tx, {
      action: recoveryCodes ? "operator.enrolled" : "operator.signed_in",
      actor: { id: operator.id, type: "OPERATOR" },
      realm: "CONSOLE",
      resource: { id: operator.id, type: "operator" },
    });
  });
  return {
    csrfToken: csrfTokenFor(sessionToken),
    operator: toOperatorView(operator),
    ...(recoveryCodes
      ? {
          recoveryCodes: recoveryCodes.map(
            (code) => `${code.slice(0, 5)}-${code.slice(5)}`,
          ),
        }
      : {}),
    sessionToken,
    step: "DONE",
  };
}

/** Ends a console session. Always succeeds: nothing left to end is no error. */
export async function consoleSignOut(
  sessionToken: string | undefined,
): Promise<void> {
  if (sessionToken)
    await opsDb.operatorSession.updateMany({
      data: { revokedAt: new Date() },
      where: { revokedAt: null, tokenHash: hashToken(sessionToken) },
    });
}

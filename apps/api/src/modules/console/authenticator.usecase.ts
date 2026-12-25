import { AppError, type AuthenticatorSecret } from "@omari/core";

import { opsDb } from "../../platform/db";
import { openField, sealField } from "../../platform/field-crypto";
import {
  newRecoveryCodes,
  type StaffAccount,
  verifyStaff,
} from "../../platform/staff-sign-in";
import { newTotpSecret, totpUri, verifyTotp } from "../../platform/totp";
import { auditAs, type OperatorContext } from "./operator";
import { operatorStore } from "./sign-in.usecase";

const ISSUER = "Omari Console";

/*
 * An operator's own authenticator, which is theirs to have or not (design
 * 6.2). Turning it on or off asks for the password again, inside the same
 * limit on wrong tries as signing in, so a console left open is not enough.
 */

/** The operator, once they have proved themselves again. */
async function proven(
  operator: OperatorContext,
  given: { code?: string; password: string },
): Promise<StaffAccount> {
  const checked = await verifyStaff(operatorStore, {
    ...given,
    email: operator.email,
  });
  if ("step" in checked)
    throw new AppError("CONFLICT", "an authenticator is already on");
  await opsDb.operator.update({
    data: { failedSignIns: 0, lockedUntil: null },
    where: { id: operator.id },
  });
  return checked.account;
}

/** Makes a secret to add to an authenticator. Nothing is on until a code from it is given. */
export async function startAuthenticator(
  operator: OperatorContext,
  password: string,
): Promise<AuthenticatorSecret> {
  if (operator.twoFactor)
    throw new AppError("CONFLICT", "an authenticator is already on");
  await proven(operator, { password });
  const secret = newTotpSecret();
  const kept = await opsDb.operator.updateMany({
    data: { totpSecretEnc: sealField(secret, operator.id) },
    where: { id: operator.id, totpConfirmedAt: null },
  });
  if (kept.count === 0)
    throw new AppError("CONFLICT", "an authenticator is already on");
  return { secret, uri: totpUri(secret, operator.email, ISSUER) };
}

/** Turns the authenticator on with its first code, and gives the recovery codes, once. */
export async function confirmAuthenticator(
  operator: OperatorContext,
  code: string,
): Promise<{ recoveryCodes: string[] }> {
  const { totpSecretEnc } = await opsDb.operator.findUniqueOrThrow({
    select: { totpSecretEnc: true },
    where: { id: operator.id },
  });
  const step = totpSecretEnc
    ? verifyTotp(openField(totpSecretEnc, operator.id), code)
    : null;
  if (step === null) throw new AppError("OTP_INVALID");
  const recovery = newRecoveryCodes();
  await opsDb.$transaction(async (tx) => {
    const on = await tx.operator.updateMany({
      data: {
        recoveryHashes: recovery.hashes,
        totpConfirmedAt: new Date(),
        totpLastStep: BigInt(step),
      },
      // The secret the code was checked against, and not one made since.
      where: { id: operator.id, totpConfirmedAt: null, totpSecretEnc },
    });
    if (on.count === 0)
      throw new AppError("CONFLICT", "an authenticator is already on");
    await auditAs(tx, operator, {
      action: "operator.authenticator_on",
      resource: { id: operator.id, type: "operator" },
    });
  });
  return { recoveryCodes: recovery.shown };
}

/** Turns it off: signing in asks for the password alone again. */
export async function removeAuthenticator(
  operator: OperatorContext,
  given: { code: string; password: string },
): Promise<void> {
  if (!operator.twoFactor)
    throw new AppError("CONFLICT", "no authenticator is on");
  await proven(operator, given);
  await opsDb.$transaction(async (tx) => {
    await tx.operator.update({
      data: {
        recoveryHashes: [],
        totpConfirmedAt: null,
        totpLastStep: null,
        totpSecretEnc: null,
      },
      where: { id: operator.id },
    });
    await auditAs(tx, operator, {
      action: "operator.authenticator_off",
      resource: { id: operator.id, type: "operator" },
    });
  });
}

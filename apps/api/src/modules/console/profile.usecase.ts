import { AppError, newToken, type SignedInBrowser } from "@omari/core";

import { isUniqueViolation, opsDb } from "../../platform/db";
import { hashPassword, refuseWeak } from "../../platform/password";
import { FACE_SIDE, keptPicture } from "../../platform/picture";
import { scan } from "../../platform/scanner";
import { putPublic } from "../../platform/storage";
import { verifyStaff } from "../../platform/staff-sign-in";
import { auditAs, type OperatorContext } from "./operator";
import { operatorStore } from "./sign-in.usecase";

/*
 * An operator's own record: their name, the email and password they sign
 * in with, and the browsers they are signed in on. Their role is another
 * operator's to change, so nobody raises their own.
 */

export const renameOperator = (
  operator: OperatorContext,
  name: string,
): Promise<void> =>
  opsDb.$transaction(async (tx) => {
    await tx.operator.update({ data: { name }, where: { id: operator.id } });
    await auditAs(tx, operator, {
      action: "operator.renamed",
      after: { name },
      before: { name: operator.name },
      resource: { id: operator.id, type: "operator" },
    });
  });

/** Their own photo, kept under their id; no bytes takes it away. */
export async function setOperatorPhoto(
  operator: OperatorContext,
  bytes: Buffer | null,
): Promise<void> {
  let photoKey: null | string = null;
  if (bytes) {
    if ((await scan(bytes)) === "INFECTED")
      throw new AppError("FILE_REJECTED", "scanner flagged the file");
    photoKey = `${operator.id}/${newToken()}.webp`;
    await putPublic(photoKey, await keptPicture(bytes, FACE_SIDE));
  }
  await opsDb.$transaction(async (tx) => {
    await tx.operator.update({
      data: { photoKey },
      where: { id: operator.id },
    });
    await auditAs(tx, operator, {
      action: photoKey ? "operator.photo_set" : "operator.photo_removed",
      resource: { id: operator.id, type: "operator" },
    });
  });
}

/** Every live session but the one asking. */
const others = (operator: OperatorContext) => ({
  expiresAt: { gt: new Date() },
  id: { not: operator.sessionId },
  operatorId: operator.id,
  revokedAt: null,
});

/**
 * Sets a new password once the old one, and a code when there is an
 * authenticator, prove who is asking; inside the same limit on wrong tries
 * as signing in. Every other browser is signed out.
 */
export async function changeOperatorPassword(
  operator: OperatorContext,
  input: { code?: string | undefined; newPassword: string; password: string },
): Promise<void> {
  const checked = await verifyStaff(operatorStore, {
    code: input.code,
    email: operator.email,
    password: input.password,
  });
  if ("step" in checked) throw new AppError("OTP_INVALID", "a code is needed");
  await refuseWeak(input.newPassword);
  const passwordHash = await hashPassword(input.newPassword);
  await opsDb.$transaction(async (tx) => {
    await tx.operator.update({
      data: { failedSignIns: 0, lockedUntil: null, passwordHash },
      where: { id: operator.id },
    });
    await tx.operatorSession.updateMany({
      data: { revokedAt: new Date() },
      where: others(operator),
    });
    await auditAs(tx, operator, {
      action: "operator.password_changed",
      resource: { id: operator.id, type: "operator" },
    });
  });
}

/**
 * Changes the address they sign in with, once their password, and a code
 * when there is an authenticator, prove who is asking.
 */
export async function changeOperatorEmail(
  operator: OperatorContext,
  input: { code?: string | undefined; newEmail: string; password: string },
): Promise<void> {
  const checked = await verifyStaff(operatorStore, {
    code: input.code,
    email: operator.email,
    password: input.password,
  });
  if ("step" in checked) throw new AppError("OTP_INVALID", "a code is needed");
  try {
    await opsDb.$transaction(async (tx) => {
      await tx.operator.update({
        data: { email: input.newEmail },
        where: { id: operator.id },
      });
      await auditAs(tx, operator, {
        action: "operator.email_changed",
        after: { email: input.newEmail },
        before: { email: operator.email },
        resource: { id: operator.id, type: "operator" },
      });
    });
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", "another operator has this email");
    throw error;
  }
}

/** The browsers they are signed in on, the newest first. */
export async function operatorBrowsers(
  operator: OperatorContext,
): Promise<SignedInBrowser[]> {
  const rows = await opsDb.operatorSession.findMany({
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, id: true },
    take: 50,
    where: {
      expiresAt: { gt: new Date() },
      operatorId: operator.id,
      revokedAt: null,
    },
  });
  return rows.map(({ createdAt, id }) => ({
    current: id === operator.sessionId,
    id,
    signedInAt: createdAt.toISOString(),
  }));
}

/** Signs them out everywhere but here. */
export const signOutOtherOperatorBrowsers = (
  operator: OperatorContext,
): Promise<void> =>
  opsDb.$transaction(async (tx) => {
    await tx.operatorSession.updateMany({
      data: { revokedAt: new Date() },
      where: others(operator),
    });
    await auditAs(tx, operator, {
      action: "operator.signed_out_others",
      resource: { id: operator.id, type: "operator" },
    });
  });

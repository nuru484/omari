import {
  AppError,
  type BankSession,
  type ConsoleSignInStep,
  newId,
  newToken,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { csrfTokenFor, hashToken } from "../../platform/auth";
import { opsDb } from "../../platform/db";
import { hashPassword } from "../../platform/password";
import { verifyStaff } from "../../platform/staff-sign-in";

/** A working day: a bank officer signs in again each morning. */
export const BANK_SESSION_TTL_MS = 8 * 60 * 60_000;
const ISSUER = "Omari Bank Access";

/** What a sign-in sets as its cookie, beside what the page is told. */
export interface BankSignedIn extends BankSession {
  sessionToken: string;
  step: "DONE";
}

/**
 * Signs a bank's person in: email, password and an authenticator code,
 * always, as `verifyStaff` checks them for an operator. Someone whose bank
 * Omari no longer works with fails as an unknown email does.
 */
export async function bankSignIn(input: {
  code?: string | undefined;
  email: string;
  password: string;
}): Promise<BankSignedIn | ConsoleSignInStep> {
  const checked = await verifyStaff(
    {
      // The two realms' tables carry the same sign-in columns.
      change: (data, where) =>
        opsDb.bankUser
          .updateMany({
            data,
            where: where as unknown as Prisma.BankUserWhereInput,
          })
          .then(({ count }) => count),
      find: async (email) => {
        const user = await opsDb.bankUser.findUnique({
          include: { bank: { select: { active: true } } },
          where: { email },
        });
        return user?.bank.active ? user : null;
      },
    },
    input,
    ISSUER,
  );
  if ("step" in checked) return checked;
  const { recoveryCodes } = checked;
  const user = await opsDb.bankUser.findUniqueOrThrow({
    select: {
      bank: { select: { name: true } },
      email: true,
      id: true,
      name: true,
    },
    where: { id: checked.account.id },
  });

  const sessionToken = newToken();
  await opsDb.$transaction(async (tx) => {
    await tx.bankUser.update({
      data: { failedSignIns: 0, lockedUntil: null },
      where: { id: user.id },
    });
    await tx.bankSession.create({
      data: {
        bankUserId: user.id,
        expiresAt: new Date(Date.now() + BANK_SESSION_TTL_MS),
        id: newId(),
        tokenHash: hashToken(sessionToken),
      },
    });
    await writeAudit(tx, {
      action: recoveryCodes ? "bank_user.enrolled" : "bank_user.signed_in",
      actor: { id: user.id, type: "BANK_USER" },
      realm: "BANK",
      resource: { id: user.id, type: "bank_user" },
    });
  });
  return {
    csrfToken: csrfTokenFor(sessionToken),
    ...(recoveryCodes ? { recoveryCodes } : {}),
    sessionToken,
    step: "DONE",
    user: {
      bank: user.bank.name,
      email: user.email,
      id: user.id,
      name: user.name,
    },
  };
}

/** Ends a bank user's session. Always succeeds: nothing left to end is no error. */
export async function bankSignOut(
  sessionToken: string | undefined,
): Promise<void> {
  if (sessionToken)
    await opsDb.bankSession.updateMany({
      data: { revokedAt: new Date() },
      where: { revokedAt: null, tokenHash: hashToken(sessionToken) },
    });
}

/**
 * Lets an invited bank user choose their password, once, with the link an
 * operator passed on. A link that was used, has run out or never was
 * answers as a page that is not there.
 */
export async function setUpBankUser(input: {
  password: string;
  token: string;
}): Promise<void> {
  const passwordHash = await hashPassword(input.password);
  const done = await opsDb.bankUser.updateMany({
    data: {
      passwordHash,
      setupExpiresAt: null,
      setupHash: null,
      status: "ACTIVE",
    },
    where: {
      setupExpiresAt: { gt: new Date() },
      setupHash: hashToken(input.token),
      status: "INVITED",
    },
  });
  if (done.count === 0) throw new AppError("NOT_FOUND", "no such setup link");
}

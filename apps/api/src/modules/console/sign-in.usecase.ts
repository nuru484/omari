import {
  type ConsoleSession,
  type ConsoleSignInStep,
  newId,
  newToken,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { csrfTokenFor, hashToken } from "../../platform/auth";
import { opsDb } from "../../platform/db";
import { verifyStaff } from "../../platform/staff-sign-in";
import { toOperatorView } from "./operator";

export const SESSION_TTL_MS = 12 * 60 * 60_000;
const ISSUER = "Omari Console";

/** What a sign-in sets as its cookie, beside what the page is told. */
export interface ConsoleSignedIn extends ConsoleSession {
  sessionToken: string;
  step: "DONE";
}

/**
 * Signs an operator in to the console: email, password and an authenticator
 * code, always (design 6.2), as `verifyStaff` checks them. A sign-in opens
 * a session of twelve hours and is written to the audit trail.
 */
export async function consoleSignIn(input: {
  code?: string | undefined;
  email: string;
  password: string;
}): Promise<ConsoleSignedIn | ConsoleSignInStep> {
  const checked = await verifyStaff(
    {
      change: (data, where) =>
        opsDb.operator.updateMany({ data, where }).then(({ count }) => count),
      find: (email) => opsDb.operator.findUnique({ where: { email } }),
    },
    input,
    ISSUER,
  );
  if ("step" in checked) return checked;
  const { recoveryCodes } = checked;
  const operator = await opsDb.operator.findUniqueOrThrow({
    include: { role: true },
    where: { id: checked.account.id },
  });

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
    ...(recoveryCodes ? { recoveryCodes } : {}),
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

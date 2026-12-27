import type { SignedInBrowser } from "@omari/core";

import type { PersonSession } from "./require-person";

import { writeAudit } from "../../platform/audit";
import { appDb, type Tx } from "../../platform/db";
import { hashPassword, refuseWeak } from "../../platform/password";
import { revokeAllSessions, type RevokedReason } from "./sessions";

const auditSelf = (tx: Tx, session: PersonSession, action: string) =>
  writeAudit(tx, {
    action,
    actor: { id: session.personId, type: "PERSON" },
    realm: session.via,
    resource: { id: session.personId, type: "person" },
  });

/**
 * Sets a new password for someone signed in; the route has just had a code
 * from their own phone. Every other phone and browser is signed out, as a
 * reset does: whoever knew the old password is out.
 */
export async function changePassword(
  session: PersonSession,
  password: string,
): Promise<void> {
  const { phone } = await appDb.person.findUniqueOrThrow({
    select: { phone: true },
    where: { id: session.personId },
  });
  await refuseWeak(password, phone);
  const passwordHash = await hashPassword(password);
  await appDb.$transaction(async (tx) => {
    await tx.personCredential.upsert({
      create: { passwordHash, personId: session.personId },
      update: { passwordHash, updatedAt: new Date() },
      where: { personId: session.personId },
    });
    await revokeAllSessions(
      tx,
      session.personId,
      "PASSWORD_CHANGED",
      session.sessionId,
    );
    await auditSelf(tx, session, "person.password_changed");
  });
}

const live = (session: PersonSession) => ({
  expiresAt: { gt: new Date() },
  personId: session.personId,
  revokedAt: null,
});

/** The browsers they are signed in on, the newest first. */
export async function browsersOf(
  session: PersonSession,
): Promise<SignedInBrowser[]> {
  const rows = await appDb.webSession.findMany({
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, id: true },
    take: 50,
    where: live(session),
  });
  return rows.map(({ createdAt, id }) => ({
    current: id === session.sessionId,
    id,
    signedInAt: createdAt.toISOString(),
  }));
}

/** Signs them out of every other browser. A phone may hold unsent sales, so phones stay. */
export const signOutOtherBrowsers = (session: PersonSession): Promise<void> =>
  appDb.$transaction(async (tx) => {
    await tx.webSession.updateMany({
      data: {
        revokedAt: new Date(),
        revokedReason: "SIGNED_OUT" satisfies RevokedReason,
      },
      where: { ...live(session), id: { not: session.sessionId } },
    });
    await auditSelf(tx, session, "person.signed_out_others");
  });

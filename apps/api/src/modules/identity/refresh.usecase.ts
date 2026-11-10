import { AppError, type AppSession, newToken, zId } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { hashToken } from "../../platform/auth";
import { appDb } from "../../platform/db";
import { DEVICE_SESSION_TTL_MS, judgeRefresh } from "./domain/policy";
import { appSession, refreshTokenOf, type RevokedReason } from "./sessions";

/** A refresh token split into the session it names and the hash of its secret. */
export function readRefreshToken(
  refreshToken: string,
): { presented: string; sessionId: string } | null {
  const [sessionId, secret, ...rest] = refreshToken.split(".");
  if (!secret || rest.length > 0 || !zId.safeParse(sessionId).success)
    return null;
  return { presented: hashToken(secret), sessionId: sessionId ?? "" };
}

/**
 * Trades a refresh token for a new pair; the old token stops working.
 *
 * The token just replaced is honoured for a short grace period, because a
 * phone on a poor network can lose the answer and must ask again; the last
 * answer given is the one that works. Any older token means a copy exists:
 * the session is revoked, and that is committed before the refusal.
 */
export async function refreshSession(
  refreshToken: string,
): Promise<AppSession> {
  const read = readRefreshToken(refreshToken);
  if (!read) throw new AppError("UNAUTHENTICATED", "malformed refresh token");
  const { presented, sessionId } = read;

  // A rotation that loses a race to another is judged again, once.
  for (let turn = 0; turn < 2; turn++) {
    const session = await appDb.deviceSession.findUnique({
      include: { person: { select: { id: true, phone: true } } },
      where: { id: sessionId },
    });
    if (!session) throw new AppError("UNAUTHENTICATED", "unknown session");
    const now = new Date();
    const verdict = judgeRefresh(session, presented, now);
    if (verdict === "DEAD")
      throw new AppError("UNAUTHENTICATED", "session is over");
    if (verdict === "REUSED") {
      await appDb.$transaction(async (tx) => {
        const revoked = await tx.deviceSession.updateMany({
          data: {
            revokedAt: now,
            revokedReason: "REFRESH_REUSED" satisfies RevokedReason,
          },
          where: { id: sessionId, revokedAt: null },
        });
        if (revoked.count === 1)
          await writeAudit(tx, {
            action: "session.refresh_reused",
            actor: { id: session.personId, type: "PERSON" },
            realm: "APP",
            resource: { id: sessionId, type: "device_session" },
          });
      });
      throw new AppError("UNAUTHENTICATED", "refresh token reused");
    }
    const secret = newToken();
    const moved = await appDb.deviceSession.updateMany({
      data: {
        expiresAt: new Date(now.getTime() + DEVICE_SESSION_TTL_MS),
        previousHash: presented,
        refreshHash: hashToken(secret),
        // The grace period runs from the first replacement, not from each retry.
        ...(verdict === "ROTATE" ? { rotatedAt: now } : {}),
      },
      where: {
        id: sessionId,
        refreshHash: session.refreshHash,
        revokedAt: null,
      },
    });
    if (moved.count === 1)
      return appSession(
        session.person,
        sessionId,
        refreshTokenOf(sessionId, secret),
      );
  }
  throw new AppError("CONFLICT", "refresh raced twice");
}

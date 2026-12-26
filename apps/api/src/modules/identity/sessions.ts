import { type AppSession, newId, newToken, type PersonView } from "@omari/core";

import type { Tx } from "../../platform/db";

import { AUDIENCES, hashToken, signAccessToken } from "../../platform/auth";
import {
  ACCESS_TTL_SECONDS,
  DEVICE_SESSION_TTL_MS,
  WEB_SESSION_TTL_MS,
} from "./domain/policy";

/** Why a session ended. REFRESH_REUSED also makes the phone prove itself again. */
export type RevokedReason =
  | "ACCOUNT_DELETED"
  | "LOCKED"
  | "PASSWORD_CHANGED"
  | "PASSWORD_RESET"
  | "REFRESH_REUSED"
  | "REPLACED"
  | "SIGNED_OUT";

/** The refresh token is <session id>.<secret>: the id finds the row, the secret proves it. */
export const refreshTokenOf = (sessionId: string, secret: string): string =>
  `${sessionId}.${secret}`;

/** What the app is handed for a session: a fresh access token beside the refresh token. */
export async function appSession(
  person: PersonView,
  sessionId: string,
  refreshToken: string,
): Promise<AppSession> {
  return {
    accessToken: await signAccessToken(
      AUDIENCES.MERCHANT,
      { sessionId, subject: person.id },
      ACCESS_TTL_SECONDS,
    ),
    expiresAt: new Date(Date.now() + ACCESS_TTL_SECONDS * 1000).toISOString(),
    person,
    refreshToken,
  };
}

/** Opens the one live session a person has on a phone, ending any before it. */
export async function openDeviceSession(
  tx: Tx,
  personId: string,
  installationHash: string,
): Promise<{ refreshToken: string; sessionId: string }> {
  const now = new Date();
  await tx.deviceSession.updateMany({
    data: { revokedAt: now, revokedReason: "REPLACED" satisfies RevokedReason },
    where: { installationHash, personId, revokedAt: null },
  });
  const sessionId = newId();
  const secret = newToken();
  await tx.deviceSession.create({
    data: {
      expiresAt: new Date(now.getTime() + DEVICE_SESSION_TTL_MS),
      id: sessionId,
      installationHash,
      personId,
      refreshHash: hashToken(secret),
    },
  });
  return { refreshToken: refreshTokenOf(sessionId, secret), sessionId };
}

/** Opens a browser session and returns the cookie value; only its hash is stored. */
export async function openWebSession(
  tx: Tx,
  personId: string,
  browserHash: string,
): Promise<string> {
  const token = newToken();
  await tx.webSession.create({
    data: {
      browserHash,
      expiresAt: new Date(Date.now() + WEB_SESSION_TTL_MS),
      id: newId(),
      personId,
      tokenHash: hashToken(token),
    },
  });
  return token;
}

/** Ends every session a person has, on phones and in browsers, but the one kept. */
export async function revokeAllSessions(
  tx: Tx,
  personId: string,
  reason: RevokedReason,
  keep?: string,
): Promise<void> {
  const change = {
    data: { revokedAt: new Date(), revokedReason: reason },
    where: {
      personId,
      revokedAt: null,
      ...(keep ? { id: { not: keep } } : {}),
    },
  };
  await tx.deviceSession.updateMany(change);
  await tx.webSession.updateMany(change);
}

import type { RevokedReason } from "./sessions";

import { hashToken } from "../../platform/auth";
import { appDb } from "../../platform/db";
import { readRefreshToken } from "./refresh.usecase";

const signedOut = () => ({
  revokedAt: new Date(),
  revokedReason: "SIGNED_OUT" satisfies RevokedReason,
});

/**
 * Ends the session a refresh token or a session cookie belongs to. Always
 * succeeds: a token that is missing, unknown or already over has nothing
 * left to end.
 */
export async function signOut(input: {
  refreshToken?: string | undefined;
  sessionToken?: string | undefined;
}): Promise<void> {
  const read = input.refreshToken && readRefreshToken(input.refreshToken);
  if (read)
    await appDb.deviceSession.updateMany({
      data: signedOut(),
      where: {
        id: read.sessionId,
        OR: [{ refreshHash: read.presented }, { previousHash: read.presented }],
        revokedAt: null,
      },
    });
  if (input.sessionToken)
    await appDb.webSession.updateMany({
      data: signedOut(),
      where: { revokedAt: null, tokenHash: hashToken(input.sessionToken) },
    });
}

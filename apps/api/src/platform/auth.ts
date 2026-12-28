import { jwtVerify, SignJWT } from "jose";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { env } from "./config";

/**
 * One audience per realm (design 6.2). A token is only ever checked against
 * the audience of the realm serving the request, so a merchant's token is
 * refused by the console and an operator's by the merchant API.
 */
export const AUDIENCES = {
  CONSOLE: "omari:console",
  /** One download of a business's own records, for a few minutes. */
  EXPORT: "omari:export",
  /** One download of a business's sales history, for a few minutes. */
  HISTORY: "omari:history",
  MERCHANT: "omari:merchant",
  /** One download of a business statement, for a few minutes. */
  STATEMENT: "omari:statement",
} as const;
export type Audience = (typeof AUDIENCES)[keyof typeof AUDIENCES];

const key = new TextEncoder().encode(env.AUTH_SECRET);

export interface AccessClaims {
  sessionId: string;
  subject: string;
}

export const signAccessToken = (
  audience: Audience,
  claims: AccessClaims,
  ttlSeconds: number,
): Promise<string> =>
  new SignJWT({ sid: claims.sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.subject)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSeconds)
    .sign(key);

/** The claims of a token signed here, unexpired, for this audience; otherwise null. */
export async function verifyAccessToken(
  audience: Audience,
  token: string,
): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      audience,
    });
    if (typeof payload.sub !== "string" || typeof payload.sid !== "string")
      return null;
    return { sessionId: payload.sid, subject: payload.sub };
  } catch {
    return null;
  }
}

/** For tokens that already carry 128 random bits: fast, and indexable. */
export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export const sameHash = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The CSRF token of a web session: derived, so nothing more is stored. */
export const csrfTokenFor = (sessionToken: string): string =>
  createHmac("sha256", env.AUTH_SECRET)
    .update(`csrf:${sessionToken}`)
    .digest("hex");

/**
 * Session cookies travel only over HTTPS wherever Omari is served over it:
 * always in production, and on a preview by the address its pages have.
 */
export const SECURE_COOKIES =
  env.NODE_ENV === "production" || env.PUBLIC_PAY_URL.startsWith("https:");

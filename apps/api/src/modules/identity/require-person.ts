import type { Request, RequestHandler, Response } from "express";

import { AppError } from "@omari/core";

import {
  AUDIENCES,
  csrfTokenFor,
  hashToken,
  sameHash,
  verifyAccessToken,
} from "../../platform/auth";
import { appDb } from "../../platform/db";
import { countSessionRequest } from "../../platform/rate-limit";
import { isSteppedUp } from "./domain/policy";

export const SESSION_COOKIE = "omari_session";
export const BROWSER_COOKIE = "omari_browser";

/** One cookie's value. Ours are base62, so nothing needs decoding. */
export function cookieOf(req: Request, name: string): string | undefined {
  const value = req
    .get("cookie")
    ?.split(/;\s*/)
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  return value === "" ? undefined : value;
}

/** The verified person a request comes from. Identity is taken from here, never from the body. */
export interface PersonSession {
  /** Present for a browser: what its pages send back as X-CSRF-Token. */
  csrfToken?: string;
  /** Present for the app: names the install, which a phone is registered by. */
  installationHash?: string;
  personId: string;
  phone: string;
  sessionId: string;
  steppedUpAt: Date | null;
  via: "APP" | "WEB";
}

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The app session a bearer token belongs to, if it is live. */
export async function fromBearer(token: string): Promise<null | PersonSession> {
  const claims = await verifyAccessToken(AUDIENCES.MERCHANT, token);
  if (!claims) return null;
  // The token lives 15 minutes; the row is checked so that signing out, a
  // password reset or a revocation ends access at the next request.
  const session = await appDb.deviceSession.findUnique({
    select: {
      expiresAt: true,
      installationHash: true,
      person: { select: { phone: true } },
      personId: true,
      revokedAt: true,
      steppedUpAt: true,
    },
    where: { id: claims.sessionId },
  });
  if (!session) return null;
  if (
    session.personId !== claims.subject ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date()
  )
    return null;
  return {
    installationHash: session.installationHash,
    personId: session.personId,
    phone: session.person.phone,
    sessionId: claims.sessionId,
    steppedUpAt: session.steppedUpAt,
    via: "APP",
  };
}

async function fromCookie(req: Request): Promise<null | PersonSession> {
  const token = cookieOf(req, SESSION_COOKIE);
  if (!token) return null;
  const session = await appDb.webSession.findUnique({
    select: {
      expiresAt: true,
      id: true,
      person: { select: { phone: true } },
      personId: true,
      revokedAt: true,
      steppedUpAt: true,
    },
    where: { tokenHash: hashToken(token) },
  });
  if (!session) return null;
  if (session.revokedAt !== null || session.expiresAt <= new Date())
    return null;
  const csrfToken = csrfTokenFor(token);
  // A cookie is sent by the browser on its own, so a request that changes
  // something must also carry the token only this site's pages can read.
  if (
    !READS.has(req.method) &&
    !sameHash(req.get("x-csrf-token") ?? "", csrfToken)
  )
    throw new AppError("CSRF_FAILED");
  return {
    csrfToken,
    personId: session.personId,
    phone: session.person.phone,
    sessionId: session.id,
    steppedUpAt: session.steppedUpAt,
    via: "WEB",
  };
}

/**
 * Admits a signed-in person of the merchant realm: the app by its bearer
 * token, a browser by its session cookie. A token of another realm, or one
 * kind of token offered as the other, is refused.
 */
export const requirePerson: RequestHandler = async (req, res, next) => {
  const [scheme, token] = (req.get("authorization") ?? "").split(" ");
  const session =
    scheme === "Bearer" && token
      ? await fromBearer(token)
      : await fromCookie(req);
  if (!session) throw new AppError("UNAUTHENTICATED");
  await countSessionRequest(session.sessionId);
  res.locals.person = session;
  next();
};

/** The person `requirePerson` admitted. */
export const personOf = (res: Response): PersonSession =>
  res.locals.person as PersonSession;

/** Whether the admitted session confirmed a code in the last five minutes. */
export const hasSteppedUp = (res: Response): boolean =>
  isSteppedUp(personOf(res).steppedUpAt, new Date());

/**
 * After `requirePerson`: admits only a session that confirmed a code in the
 * last five minutes (design 6.2). The client asks for one and comes back.
 */
export const requireStepUp: RequestHandler = (_req, res, next) => {
  if (!isSteppedUp(personOf(res).steppedUpAt, new Date()))
    throw new AppError("STEP_UP_REQUIRED");
  next();
};

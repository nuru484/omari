import type { Request, RequestHandler, Response } from "express";

import { pictureUrl } from "../../platform/brand";
import { AppError } from "@omari/core";

import { csrfTokenFor, hashToken, sameHash } from "../../platform/auth";
import { opsDb } from "../../platform/db";
import { type OperatorContext, permissionsOf } from "./operator";

/** The console's own cookie: the merchant web's is never read here, nor this one there. */
export const CONSOLE_COOKIE = "omari_console";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

const cookieOf = (req: Request, name: string): string | undefined => {
  const value = req
    .get("cookie")
    ?.split(/;\s*/)
    .find((pair) => pair.startsWith(`${name}=`))
    ?.slice(name.length + 1);
  return value === "" ? undefined : value;
};

export const consoleCookieOf = (req: Request): string | undefined =>
  cookieOf(req, CONSOLE_COOKIE);

/**
 * Admits a signed-in, active operator by the console's session cookie. A
 * merchant's bearer token or session cookie is nothing here: the realms
 * keep separate cookies, tables and database roles (design 6.2). A request
 * that changes something must also carry the session's CSRF token.
 */
export const requireOperator: RequestHandler = async (req, res, next) => {
  const token = consoleCookieOf(req);
  if (!token) throw new AppError("UNAUTHENTICATED");
  const session = await opsDb.operatorSession.findUnique({
    select: {
      expiresAt: true,
      id: true,
      operator: {
        select: {
          email: true,
          id: true,
          name: true,
          photoKey: true,
          role: true,
          status: true,
          totpConfirmedAt: true,
        },
      },
      revokedAt: true,
    },
    where: { tokenHash: hashToken(token) },
  });
  if (!session) throw new AppError("UNAUTHENTICATED");
  if (
    session.revokedAt !== null ||
    session.expiresAt <= new Date() ||
    session.operator.status !== "ACTIVE"
  )
    throw new AppError("UNAUTHENTICATED");
  const csrfToken = csrfTokenFor(token);
  if (
    !READS.has(req.method) &&
    !sameHash(req.get("x-csrf-token") ?? "", csrfToken)
  )
    throw new AppError("CSRF_FAILED");
  const context: OperatorContext = {
    csrfToken,
    email: session.operator.email,
    id: session.operator.id,
    name: session.operator.name,
    permissions: new Set(permissionsOf(session.operator.role)),
    photoUrl: pictureUrl(session.operator.photoKey),
    role: session.operator.role.name,
    sessionId: session.id,
    twoFactor: session.operator.totpConfirmedAt !== null,
  };
  res.locals.operator = context;
  next();
};

/** The operator `requireOperator` admitted. */
export const operatorOf = (res: Response): OperatorContext =>
  res.locals.operator as OperatorContext;

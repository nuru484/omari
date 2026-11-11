import type { BankUserView } from "@omari/core";
import type { Request, RequestHandler, Response } from "express";

import { AppError } from "@omari/core";

import { csrfTokenFor, hashToken, sameHash } from "../../platform/auth";
import { opsDb } from "../../platform/db";

/** The bank realm's own cookie: nothing else reads it, and it reads nothing else. */
export const BANK_COOKIE = "omari_bank";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

export const bankCookieOf = (req: Request): string | undefined => {
  const value = req
    .get("cookie")
    ?.split(/;\s*/)
    .find((pair) => pair.startsWith(`${BANK_COOKIE}=`))
    ?.slice(BANK_COOKIE.length + 1);
  return value === "" ? undefined : value;
};

/** The verified person at a bank a request comes from. */
export interface BankUserContext extends BankUserView {
  bankId: string;
  /** Sent back as X-CSRF-Token on anything that changes something. */
  csrfToken: string;
  sessionId: string;
}

/**
 * Admits a signed-in, active person of a bank Omari still works with, by
 * the bank realm's session cookie. A merchant's token or cookie and an
 * operator's cookie are nothing here: the realms keep separate cookies and
 * tables (design 6.2). A request that changes something must also carry the
 * session's CSRF token.
 */
export const requireBankUser: RequestHandler = async (req, res, next) => {
  const token = bankCookieOf(req);
  if (!token) throw new AppError("UNAUTHENTICATED");
  const session = await opsDb.bankSession.findUnique({
    select: {
      bankUser: {
        select: {
          bank: { select: { active: true, id: true, name: true } },
          email: true,
          id: true,
          name: true,
          status: true,
        },
      },
      expiresAt: true,
      id: true,
      revokedAt: true,
    },
    where: { tokenHash: hashToken(token) },
  });
  if (!session) throw new AppError("UNAUTHENTICATED");
  if (
    session.revokedAt !== null ||
    session.expiresAt <= new Date() ||
    session.bankUser.status !== "ACTIVE" ||
    !session.bankUser.bank.active
  )
    throw new AppError("UNAUTHENTICATED");
  const csrfToken = csrfTokenFor(token);
  if (
    !READS.has(req.method) &&
    !sameHash(req.get("x-csrf-token") ?? "", csrfToken)
  )
    throw new AppError("CSRF_FAILED");
  const context: BankUserContext = {
    bank: session.bankUser.bank.name,
    bankId: session.bankUser.bank.id,
    csrfToken,
    email: session.bankUser.email,
    id: session.bankUser.id,
    name: session.bankUser.name,
    sessionId: session.id,
  };
  res.locals.bankUser = context;
  next();
};

/** The bank user `requireBankUser` admitted. */
export const bankUserOf = (res: Response): BankUserContext =>
  res.locals.bankUser as BankUserContext;

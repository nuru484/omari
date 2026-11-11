import { type BankSession, zConsoleSignIn, zOperatorSetup } from "@omari/core";
import { type CookieOptions, Router } from "express";

import { access } from "../../platform/access";
import { env } from "../../platform/config";
import {
  BANK_COOKIE,
  bankCookieOf,
  bankUserOf,
  requireBankUser,
} from "./bank-user";
import {
  BANK_SESSION_TTL_MS,
  bankSignIn,
  bankSignOut,
  setUpBankUser,
} from "./sign-in.usecase";

// Host-only and strict: the bank's pages are their own host, and their
// cookie is never sent from a link on another site (design 3.5).
const COOKIE: CookieOptions = {
  httpOnly: true,
  path: "/",
  sameSite: "strict",
  secure: env.NODE_ENV === "production",
};

/** The bank realm's API (design 7.28), under /bank. */
export function bankRoutes(): Router {
  const router = Router();

  // A bank user signs in as an operator does, and holds a password to the
  // same rule: what they read is other people's businesses.
  router.post("/bank/auth/sign-in", access("public"), async (req, res) => {
    const result = await bankSignIn(zConsoleSignIn.parse(req.body));
    if (result.step !== "DONE") {
      res.json(result);
      return;
    }
    const { sessionToken, ...body } = result;
    res.cookie(BANK_COOKIE, sessionToken, {
      ...COOKIE,
      maxAge: BANK_SESSION_TTL_MS,
    });
    res.json(body);
  });

  router.post("/bank/auth/setup", access("public"), async (req, res) => {
    await setUpBankUser(zOperatorSetup.parse(req.body));
    res.status(204).end();
  });

  router.post("/bank/auth/sign-out", access("public"), async (req, res) => {
    await bankSignOut(bankCookieOf(req));
    res.clearCookie(BANK_COOKIE, COOKIE);
    res.status(204).end();
  });

  router.get("/bank/auth/me", access("bank"), requireBankUser, (_req, res) => {
    const { bank, csrfToken, email, id, name } = bankUserOf(res);
    const body: BankSession = { csrfToken, user: { bank, email, id, name } };
    res.json(body);
  });

  return router;
}

import {
  type WebSession,
  zOtpCheck,
  zOtpRequest,
  zPasswordChange,
  zPasswordReset,
  zRefresh,
  zSignIn,
  zSignInSecurity,
  zSignUp,
  zStepUpVerify,
  zWebSignIn,
  zWebSignUp,
} from "@omari/core";
import { type CookieOptions, type Response, Router } from "express";
import { z } from "zod";
import { access } from "../../platform/access";

import { env } from "../../platform/config";
import { demandHuman } from "../../platform/human";
import { BROWSER_COOKIE_TTL_MS, WEB_SESSION_TTL_MS } from "./domain/policy";
import {
  browsersOf,
  changePassword,
  signOutOtherBrowsers,
} from "./profile.usecase";
import { refreshSession } from "./refresh.usecase";
import { checkCode, requestOtp } from "./request-otp.usecase";
import {
  BROWSER_COOKIE,
  cookieOf,
  personOf,
  requirePerson,
  requireStepUp,
  SESSION_COOKIE,
} from "./require-person";
import { resetPassword } from "./reset-password.usecase";
import { changeSignInSecurity, signInSecurity } from "./security.usecase";
import { signInApp, signInWeb, type WebSignedIn } from "./sign-in.usecase";
import { signOut } from "./sign-out.usecase";
import { signUp, signUpWeb } from "./sign-up.usecase";
import { requestStepUp, verifyStepUp } from "./step-up.usecase";

// Host-only cookies: each web host keeps its own, so one realm's cookie is
// never sent to another's host (design 3.5).
const COOKIE: CookieOptions = {
  httpOnly: true,
  path: "/",
  sameSite: "lax",
  secure: env.NODE_ENV === "production",
};

const zSignOut = z
  .strictObject({ refreshToken: z.string().max(200) })
  .partial();

export function identityRoutes(): Router {
  const router = Router();

  router.post("/auth/otp", access("public"), async (req, res) => {
    const input = zOtpRequest.parse(req.body);
    // The app names its install; a browser has none, and is checked.
    if (!input.installationId) await demandHuman(req);
    res.status(202).json(await requestOtp(input));
  });

  router.post("/auth/otp/check", access("public"), async (req, res) => {
    await checkCode(zOtpCheck.parse(req.body));
    res.status(204).end();
  });

  router.post("/auth/sign-up", access("public"), async (req, res) => {
    res.status(201).json(await signUp(zSignUp.parse(req.body)));
  });

  router.post("/auth/sign-in", access("public"), async (req, res) => {
    res.json(await signInApp(zSignIn.parse(req.body)));
  });

  router.post("/auth/refresh", access("public"), async (req, res) => {
    res.json(await refreshSession(zRefresh.parse(req.body).refreshToken));
  });

  router.post("/auth/password-reset", access("public"), async (req, res) => {
    await resetPassword(zPasswordReset.parse(req.body));
    res.status(204).end();
  });

  /** Hands a browser its session, and the mark that it has signed in before. */
  const signedIn = (res: Response, result: WebSignedIn) => {
    const { browserToken, sessionToken, ...body } = result;
    res.cookie(SESSION_COOKIE, sessionToken, {
      ...COOKIE,
      maxAge: WEB_SESSION_TTL_MS,
    });
    res.cookie(BROWSER_COOKIE, browserToken, {
      ...COOKIE,
      maxAge: BROWSER_COOKIE_TTL_MS,
    });
    return body;
  };

  router.post("/auth/web/sign-up", access("public"), async (req, res) => {
    const result = await signUpWeb(
      zWebSignUp.parse(req.body),
      cookieOf(req, BROWSER_COOKIE),
    );
    res.status(201).json(signedIn(res, result));
  });

  router.post("/auth/web/sign-in", access("public"), async (req, res) => {
    await demandHuman(req);
    const result = await signInWeb(
      zWebSignIn.parse(req.body),
      cookieOf(req, BROWSER_COOKIE),
    );
    res.json(result.step === "CODE" ? result : signedIn(res, result));
  });

  // No session is required: signing out with nothing to end still succeeds,
  // and the cookie is cleared either way.
  router.post("/auth/sign-out", access("public"), async (req, res) => {
    const { refreshToken } = zSignOut.parse(req.body ?? {});
    await signOut({
      refreshToken,
      sessionToken: cookieOf(req, SESSION_COOKIE),
    });
    res.clearCookie(SESSION_COOKIE, COOKIE);
    res.status(204).end();
  });

  router.get("/auth/me", access("session"), requirePerson, (_req, res) => {
    const session = personOf(res);
    const body: Partial<WebSession> & Pick<WebSession, "person"> = {
      person: { id: session.personId, phone: session.phone },
      ...(session.csrfToken === undefined
        ? {}
        : { csrfToken: session.csrfToken }),
    };
    res.json(body);
  });

  router.get(
    "/auth/security",
    access("session"),
    requirePerson,
    async (_req, res) => {
      res.json(await signInSecurity(personOf(res).personId));
    },
  );

  router.put(
    "/auth/security",
    access("session"),
    requirePerson,
    // Asking for less is the sensitive way: it takes a fresh code.
    (req, res, next) => {
      if (zSignInSecurity.parse(req.body).codeOnNewBrowser) next();
      else void requireStepUp(req, res, next);
    },
    async (req, res) => {
      await changeSignInSecurity(
        personOf(res),
        zSignInSecurity.parse(req.body),
      );
      res.status(204).end();
    },
  );

  // A new password takes a fresh code from their own phone.
  router.put(
    "/auth/password",
    access("session"),
    requirePerson,
    requireStepUp,
    async (req, res) => {
      await changePassword(
        personOf(res),
        zPasswordChange.parse(req.body).password,
      );
      res.status(204).end();
    },
  );

  router.get(
    "/auth/browsers",
    access("session"),
    requirePerson,
    async (_req, res) => {
      res.json({ browsers: await browsersOf(personOf(res)) });
    },
  );

  router.post(
    "/auth/browsers/sign-out-others",
    access("session"),
    requirePerson,
    async (_req, res) => {
      await signOutOtherBrowsers(personOf(res));
      res.status(204).end();
    },
  );

  router.post(
    "/auth/step-up",
    access("session"),
    requirePerson,
    async (_req, res) => {
      res.status(202).json(await requestStepUp(personOf(res)));
    },
  );

  router.post(
    "/auth/step-up/verify",
    access("session"),
    requirePerson,
    async (req, res) => {
      await verifyStepUp(personOf(res), zStepUpVerify.parse(req.body).code);
      res.status(204).end();
    },
  );

  return router;
}

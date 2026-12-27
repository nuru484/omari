import {
  BUSINESS_STATUSES,
  type ConsoleSession,
  zAuthenticatorConfirm,
  zAuthenticatorRemove,
  zAuthenticatorStart,
  zConsoleSignIn,
  zId,
  zLegalPublish,
  zOperatorChange,
  zOperatorCreate,
  zOperatorEmailChange,
  zOperatorPasswordChange,
  zOperatorProfile,
  zOperatorRole,
  zOperatorSetup,
  zReportPeriod,
  zRequestInformation,
  zVerificationCheck,
  zSenderIdDecision,
  zSiteContact,
  zMessagesPause,
  zSmsComplaint,
  zSupportReply,
  zPlanChange,
  zPlanInput,
  zSubscriptionPayment,
  zSubscriptionTime,
  zSmsAllowanceChange,
  zSmsCreditGrant,
  zSmsPackInput,
  zSmsRoute,
  zWalletDecision,
  zNotificationsRead,
  zWithReason,
  zExceptionFilter,
  zExceptionResolve,
  zProviderRefund,
  zCollectionFilter,
  zSetCollection,
  zAnnouncementInput,
} from "@omari/core";
import express, { type CookieOptions, type Request, Router } from "express";
import { z } from "zod";

import { demandHuman } from "../../platform/human";
import { access } from "../../platform/access";
import { SECURE_COOKIES } from "../../platform/auth";
import { MAX_PICTURE_BYTES } from "../../platform/picture";
import {
  confirmAuthenticator,
  removeAuthenticator,
  startAuthenticator,
} from "./authenticator.usecase";
import {
  businessProfile,
  listBusinesses,
  openBusinessRecord,
  setSuspended,
} from "./businesses.usecase";
import {
  changeOperator,
  createOperator,
  deleteRole,
  listOperators,
  listRoles,
  saveRole,
  setUpOperator,
} from "./operators.usecase";
import { listCollection, setCollection } from "./collection.usecase";
import {
  listAnnouncements,
  publishAnnouncement,
  withdrawAnnouncement,
} from "./announcements.usecase";
import { listLegal, publishLegal, readLegal } from "./legal.usecase";
import { browseAudit, changeSetting, listSettings } from "./platform.usecase";
import {
  exceptionCase,
  exceptionQueue,
  refundException,
  resolveException,
} from "./exceptions.usecase";
import {
  reconciliationRun,
  reconciliationRuns,
  runReconciliation,
} from "./reconciliation.usecase";
import { decideWalletChange, walletCase, walletQueue } from "./wallets.usecase";
import { waitingCounts } from "./waiting.usecase";
import { changeSmsRoute, smsOverview, smsUsage } from "./sms.usecase";
import { decideSenderId, senderIdQueue } from "./sender-ids.usecase";
import { pauseMessages, recordComplaint } from "./messages.usecase";
import { grantSmsCredits, saveSmsPack, smsPacks } from "./sms-credits.usecase";
import {
  giveSubscriptionTime,
  listPlans,
  moveToPlan,
  recordSubscriptionPayment,
  savePlan,
  setSmsAllowance,
} from "./plans.usecase";
import { setPersonLocked } from "./lock-person.usecase";
import { pilotMeasures, stalePhones } from "./pilot.usecase";
import {
  changeOperatorEmail,
  changeOperatorPassword,
  operatorBrowsers,
  renameOperator,
  setOperatorPhoto,
  signOutOtherOperatorBrowsers,
} from "./profile.usecase";
import {
  markConsoleNotifications,
  readConsoleNotifications,
  zNotificationsPage,
} from "../notifications";
import { answerSupport, supportQueue } from "./support.usecase";
import { readSiteContact, saveSiteContact } from "./site-contact.usecase";
import { platformReport } from "./reports.usecase";
import { revenue } from "./revenue.usecase";
import {
  CONSOLE_COOKIE,
  consoleCookieOf,
  operatorOf,
  requireOperator,
} from "./require-operator";
import {
  consoleSignIn,
  consoleSignOut,
  SESSION_TTL_MS,
} from "./sign-in.usecase";
import {
  approve,
  askForMore,
  beginReview,
  confirmTransfer,
  openCase,
  readDocument,
  recordCheck,
  reject,
  revealGhanaCard,
  verificationQueue,
} from "./verification.usecase";

// Host-only and strict: the console is its own host, and its cookie is
// never sent from a link on another site (design 3.5).
const COOKIE: CookieOptions = {
  httpOnly: true,
  path: "/",
  sameSite: "strict",
  secure: SECURE_COOKIES,
};

const zBusiness = z.strictObject({ businessId: zId });
const zDocument = z.strictObject({ businessId: zId, documentId: zId });
const zTarget = z.strictObject({ id: zId });
const zPage = z.strictObject({ after: zId.optional() });
const zQueuePage = z.strictObject({
  afterBusiness: zId.optional(),
  afterTime: z.iso.datetime().optional(),
});
const zBusinessFilter = z.strictObject({
  after: zId.optional(),
  search: z.string().trim().max(120).optional(),
  status: z.enum(BUSINESS_STATUSES).optional(),
});
const zAuditFilter = z.strictObject({
  action: z
    .string()
    .trim()
    .regex(/^[a-z_.]{1,120}$/)
    .optional(),
  actorId: zId.optional(),
  after: zId.optional(),
  businessId: zId.optional(),
});
const zSetting = z.strictObject({ value: z.number() });
const zWalletPage = z.strictObject({
  afterAccount: zId.optional(),
  afterTime: z.iso.datetime().optional(),
});
const zStalePage = z.strictObject({
  afterDevice: zId.optional(),
  afterTime: z.iso.datetime().optional(),
});
const zWalletChange = z.strictObject({ accountId: zId, businessId: zId });
const zException = z.strictObject({ businessId: zId, id: zId });

const businessOf = (req: Request) => zBusiness.parse(req.params).businessId;
/** Drops keys left undefined, so an optional filter is simply absent. */
const present = <T extends object>(value: T) =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };

/** The operator console's API (design 7.27), under /console. */
export function consoleRoutes(): Router {
  const router = Router();
  const REVIEW = access("verification.review");
  const OPERATORS = access("operator.manage");

  router.post("/console/auth/sign-in", access("public"), async (req, res) => {
    await demandHuman(req);
    const result = await consoleSignIn(zConsoleSignIn.parse(req.body));
    if (result.step !== "DONE") {
      res.json(result);
      return;
    }
    const { sessionToken, ...body } = result;
    res.cookie(CONSOLE_COOKIE, sessionToken, {
      ...COOKIE,
      maxAge: SESSION_TTL_MS,
    });
    res.json(body);
  });

  router.post("/console/auth/setup", access("public"), async (req, res) => {
    await setUpOperator(zOperatorSetup.parse(req.body));
    res.status(204).end();
  });

  router.post("/console/auth/sign-out", access("public"), async (req, res) => {
    await consoleSignOut(consoleCookieOf(req));
    res.clearCookie(CONSOLE_COOKIE, COOKIE);
    res.status(204).end();
  });

  // An operator's own authenticator, whatever their role.
  router.post(
    "/console/auth/authenticator",
    access("operator"),
    requireOperator,
    async (req, res) => {
      const { password } = zAuthenticatorStart.parse(req.body);
      res.json(await startAuthenticator(operatorOf(res), password));
    },
  );

  router.post(
    "/console/auth/authenticator/confirm",
    access("operator"),
    requireOperator,
    async (req, res) => {
      const { code } = zAuthenticatorConfirm.parse(req.body);
      res.json(await confirmAuthenticator(operatorOf(res), code));
    },
  );

  router.post(
    "/console/auth/authenticator/remove",
    access("operator"),
    requireOperator,
    async (req, res) => {
      await removeAuthenticator(
        operatorOf(res),
        zAuthenticatorRemove.parse(req.body),
      );
      res.status(204).end();
    },
  );

  // An operator's own record, whatever their role.
  const OPERATOR = access("operator");
  router.put(
    "/console/auth/profile",
    OPERATOR,
    requireOperator,
    async (req, res) => {
      const { name } = zOperatorProfile.parse(req.body);
      await renameOperator(operatorOf(res), name);
      res.status(204).end();
    },
  );
  router.put(
    "/console/auth/photo",
    OPERATOR,
    requireOperator,
    express.raw({ limit: MAX_PICTURE_BYTES, type: () => true }),
    async (req, res) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      await setOperatorPhoto(operatorOf(res), bytes);
      res.status(204).end();
    },
  );
  router.post(
    "/console/auth/photo/remove",
    OPERATOR,
    requireOperator,
    async (_req, res) => {
      await setOperatorPhoto(operatorOf(res), null);
      res.status(204).end();
    },
  );
  router.put(
    "/console/auth/password",
    OPERATOR,
    requireOperator,
    async (req, res) => {
      await changeOperatorPassword(
        operatorOf(res),
        zOperatorPasswordChange.parse(req.body),
      );
      res.status(204).end();
    },
  );
  router.put(
    "/console/auth/email",
    OPERATOR,
    requireOperator,
    async (req, res) => {
      await changeOperatorEmail(
        operatorOf(res),
        zOperatorEmailChange.parse(req.body),
      );
      res.status(204).end();
    },
  );
  router.get(
    "/console/auth/browsers",
    OPERATOR,
    requireOperator,
    async (_req, res) => {
      res.json({ browsers: await operatorBrowsers(operatorOf(res)) });
    },
  );
  router.post(
    "/console/auth/browsers/sign-out-others",
    OPERATOR,
    requireOperator,
    async (_req, res) => {
      await signOutOtherOperatorBrowsers(operatorOf(res));
      res.status(204).end();
    },
  );

  // What businesses have written to Omari.
  router.get(
    "/console/notifications",
    OPERATOR,
    requireOperator,
    async (req, res) => {
      const { after } = zNotificationsPage.parse(req.query);
      res.json(await readConsoleNotifications(operatorOf(res), after));
    },
  );
  router.post(
    "/console/notifications/read",
    OPERATOR,
    requireOperator,
    async (req, res) => {
      const { ids } = zNotificationsRead.parse(req.body);
      await markConsoleNotifications(operatorOf(res), ids);
      res.status(204).end();
    },
  );

  const READ = access("merchant.read");
  router.get(
    "/console/waiting",
    OPERATOR,
    requireOperator,
    async (_req, res) => {
      res.json(await waitingCounts(operatorOf(res)));
    },
  );
  router.get("/console/support", READ, requireOperator, async (req, res) => {
    const { answered } = z
      .strictObject({ answered: z.literal("1").optional() })
      .parse(req.query);
    res.json(await supportQueue(operatorOf(res), answered === "1"));
  });
  router.post(
    "/console/support/:businessId/:id/reply",
    READ,
    requireOperator,
    async (req, res) => {
      const { businessId, id } = zException.parse(req.params);
      const { reply } = zSupportReply.parse(req.body);
      await answerSupport(operatorOf(res), businessId, id, reply);
      res.status(204).end();
    },
  );

  const SETTINGS = access("settings.manage");

  router.get(
    "/console/announcements",
    SETTINGS,
    requireOperator,
    async (req, res) => {
      const { after } = zPage.parse(req.query);
      res.json(await listAnnouncements(operatorOf(res), after));
    },
  );
  router.post(
    "/console/announcements",
    SETTINGS,
    requireOperator,
    async (req, res) => {
      const input = zAnnouncementInput.parse(req.body);
      res.status(201).json(await publishAnnouncement(operatorOf(res), input));
    },
  );
  router.post(
    "/console/announcements/:id/withdraw",
    SETTINGS,
    requireOperator,
    async (req, res) => {
      const { id } = zTarget.parse(req.params);
      await withdrawAnnouncement(operatorOf(res), id);
      res.status(204).end();
    },
  );

  // Whose account takes each business's mobile money.
  router.get(
    "/console/collection",
    SETTINGS,
    requireOperator,
    async (req, res) => {
      const filter = zCollectionFilter.parse(req.query);
      res.json(await listCollection(operatorOf(res), filter));
    },
  );
  router.put(
    "/console/collection/:businessId",
    SETTINGS,
    requireOperator,
    async (req, res) => {
      const { businessId } = z
        .strictObject({ businessId: zId })
        .parse(req.params);
      const { mode, reason } = zSetCollection.parse(req.body);
      await setCollection(operatorOf(res), businessId, mode, reason);
      res.status(204).end();
    },
  );

  // How the public site says to reach Omari.
  router.get(
    "/console/site-contact",
    SETTINGS,
    requireOperator,
    async (_req, res) => {
      res.json({ contact: await readSiteContact(operatorOf(res)) });
    },
  );
  router.put(
    "/console/site-contact",
    SETTINGS,
    requireOperator,
    async (req, res) => {
      await saveSiteContact(operatorOf(res), zSiteContact.parse(req.body));
      res.status(204).end();
    },
  );

  router.get(
    "/console/auth/me",
    access("operator"),
    requireOperator,
    (_req, res) => {
      const operator = operatorOf(res);
      const body: ConsoleSession = {
        csrfToken: operator.csrfToken,
        operator: {
          email: operator.email,
          id: operator.id,
          name: operator.name,
          permissions: [...operator.permissions],
          photoUrl: operator.photoUrl,
          role: operator.role,
          twoFactor: operator.twoFactor,
        },
      };
      res.json(body);
    },
  );

  router.get(
    "/console/verification",
    REVIEW,
    requireOperator,
    async (req, res) => {
      const { afterBusiness, afterTime } = zQueuePage.parse(req.query);
      res.json(
        await verificationQueue(
          operatorOf(res),
          afterBusiness && afterTime
            ? { businessId: afterBusiness, submittedAt: afterTime }
            : undefined,
        ),
      );
    },
  );

  // Wallet changes waiting for a person (design 7.12).
  const WALLETS = access("wallet.review");
  router.get("/console/wallets", WALLETS, requireOperator, async (req, res) => {
    const page = zWalletPage.parse(req.query);
    res.json(
      await walletQueue(
        operatorOf(res),
        page.afterAccount && page.afterTime
          ? { accountId: page.afterAccount, since: page.afterTime }
          : undefined,
      ),
    );
  });
  const walletChange = "/console/wallets/:businessId/:accountId";
  router.get(walletChange, WALLETS, requireOperator, async (req, res) => {
    const { accountId, businessId } = zWalletChange.parse(req.params);
    res.json(await walletCase(operatorOf(res), businessId, accountId));
  });
  router.post(
    `${walletChange}/decision`,
    WALLETS,
    requireOperator,
    async (req, res) => {
      const { accountId, businessId } = zWalletChange.parse(req.params);
      const decision = zWalletDecision.parse(req.body);
      await decideWalletChange(
        operatorOf(res),
        businessId,
        accountId,
        decision,
      );
      res.status(204).end();
    },
  );

  // SMS credit packs, and credits given to a business (design 7.21).
  const PLANS = access("plan.manage");
  router.get(
    "/console/sms-packs",
    PLANS,
    requireOperator,
    async (_req, res) => {
      res.json({ packs: await smsPacks(operatorOf(res)) });
    },
  );
  // Omari's accounts at the SMS providers, and what businesses use.
  router.get("/console/sms", PLANS, requireOperator, async (_req, res) => {
    res.json(await smsOverview(operatorOf(res)));
  });
  router.get("/console/sms/usage", PLANS, requireOperator, async (req, res) => {
    const query = z
      .strictObject({
        page: z.coerce.number().int().min(1).max(10_000).default(1),
        search: z.string().trim().max(120).optional(),
      })
      .parse(req.query);
    res.json(await smsUsage(operatorOf(res), query));
  });
  router.put(
    "/console/sms/route",
    access("settings.manage"),
    requireOperator,
    async (req, res) => {
      await changeSmsRoute(operatorOf(res), zSmsRoute.parse(req.body));
      res.status(204).end();
    },
  );
  router.post(
    "/console/sms-packs",
    PLANS,
    requireOperator,
    async (req, res) => {
      const input = zSmsPackInput.parse(req.body);
      res.status(201).json(await saveSmsPack(operatorOf(res), null, input));
    },
  );
  router.put(
    "/console/sms-packs/:id",
    PLANS,
    requireOperator,
    async (req, res) => {
      const { id } = z.strictObject({ id: zId }).parse(req.params);
      const input = zSmsPackInput.parse(req.body);
      res.json(await saveSmsPack(operatorOf(res), id, input));
    },
  );
  router.post(
    "/console/businesses/:businessId/sms-credits",
    PLANS,
    requireOperator,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const grant = zSmsCreditGrant.parse(req.body);
      await grantSmsCredits(operatorOf(res), businessId, grant);
      res.status(204).end();
    },
  );

  // What Omari earned, month by month (build plan 8.3).
  router.get(
    "/console/revenue",
    access("payment.reconcile"),
    requireOperator,
    async (_req, res) => {
      res.json(await revenue(operatorOf(res)));
    },
  );

  // Plans, and which one a business is on (design 7.25).
  router.get("/console/plans", PLANS, requireOperator, async (_req, res) => {
    res.json({ plans: await listPlans(operatorOf(res)) });
  });
  router.post("/console/plans", PLANS, requireOperator, async (req, res) => {
    const input = zPlanInput.parse(req.body);
    res.status(201).json(await savePlan(operatorOf(res), null, input));
  });
  router.put("/console/plans/:id", PLANS, requireOperator, async (req, res) => {
    const { id } = z.strictObject({ id: zId }).parse(req.params);
    const input = zPlanInput.parse(req.body);
    res.json(await savePlan(operatorOf(res), id, input));
  });
  router.put(
    "/console/businesses/:businessId/sms-allowance",
    PLANS,
    requireOperator,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      await setSmsAllowance(
        operatorOf(res),
        businessId,
        zSmsAllowanceChange.parse(req.body),
      );
      res.status(204).end();
    },
  );
  router.put(
    "/console/businesses/:businessId/plan",
    PLANS,
    requireOperator,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      await moveToPlan(
        operatorOf(res),
        businessId,
        zPlanChange.parse(req.body),
      );
      res.status(204).end();
    },
  );

  router.post(
    "/console/businesses/:businessId/subscription/payments",
    PLANS,
    requireOperator,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zSubscriptionPayment.parse(req.body);
      await recordSubscriptionPayment(operatorOf(res), businessId, input);
      res.status(204).end();
    },
  );
  router.post(
    "/console/businesses/:businessId/subscription/time",
    PLANS,
    requireOperator,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zSubscriptionTime.parse(req.body);
      await giveSubscriptionTime(operatorOf(res), businessId, input);
      res.status(204).end();
    },
  );

  // A business's messages to customers: stopped, freed, complained of (design 7.20).
  const SUSPEND = access("merchant.suspend");
  router.post(
    "/console/businesses/:businessId/messages",
    SUSPEND,
    requireOperator,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const input = zMessagesPause.parse(req.body);
      await pauseMessages(operatorOf(res), businessId, input);
      res.status(204).end();
    },
  );
  router.post(
    "/console/businesses/:businessId/sms-complaints",
    SUSPEND,
    requireOperator,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { note } = zSmsComplaint.parse(req.body);
      res
        .status(201)
        .json(await recordComplaint(operatorOf(res), businessId, note));
    },
  );

  // Sender names businesses have asked for (design 7.20).
  const SENDERS = access("sender.review");
  router.get(
    "/console/sender-ids",
    SENDERS,
    requireOperator,
    async (_req, res) => {
      res.json(await senderIdQueue(operatorOf(res)));
    },
  );
  router.post(
    "/console/sender-ids/:businessId/:id/decision",
    SENDERS,
    requireOperator,
    async (req, res) => {
      const { businessId, id } = z
        .strictObject({ businessId: zId, id: zId })
        .parse(req.params);
      const decision = zSenderIdDecision.parse(req.body);
      await decideSenderId(operatorOf(res), businessId, id, decision);
      res.status(204).end();
    },
  );

  // Omari's payments against the provider's records (design 7.15).
  const RECONCILE = access("payment.reconcile");
  const runs = "/console/reconciliation";
  router.get(runs, RECONCILE, requireOperator, async (req, res) => {
    const { after } = zPage.parse(req.query);
    res.json(await reconciliationRuns(operatorOf(res), after));
  });
  router.post(runs, RECONCILE, requireOperator, async (_req, res) => {
    res.status(201).json(await runReconciliation(operatorOf(res)));
  });
  router.get(`${runs}/:id`, RECONCILE, requireOperator, async (req, res) => {
    const { id } = zTarget.parse(req.params);
    res.json(await reconciliationRun(operatorOf(res), id));
  });

  // Payments a person must put right (design 7.15).
  const RESOLVE = access("payment.resolve");
  router.get(
    "/console/exceptions",
    RESOLVE,
    requireOperator,
    async (req, res) => {
      const filter = zExceptionFilter.parse(req.query);
      res.json(await exceptionQueue(operatorOf(res), filter));
    },
  );
  const exception = "/console/exceptions/:businessId/:id";
  router.get(exception, RESOLVE, requireOperator, async (req, res) => {
    const { businessId, id } = zException.parse(req.params);
    res.json(await exceptionCase(operatorOf(res), businessId, id));
  });
  router.post(
    `${exception}/resolve`,
    RESOLVE,
    requireOperator,
    async (req, res) => {
      const { businessId, id } = zException.parse(req.params);
      const decision = zExceptionResolve.parse(req.body);
      await resolveException(operatorOf(res), businessId, id, decision);
      res.status(204).end();
    },
  );
  // Sending money back is its own permission: not everyone who reads may.
  router.post(
    `${exception}/refund`,
    access("refund.initiate"),
    requireOperator,
    async (req, res) => {
      const { businessId, id } = zException.parse(req.params);
      const { reason } = zProviderRefund.parse(req.body);
      await refundException(operatorOf(res), businessId, id, reason);
      res.status(204).end();
    },
  );

  const cases = "/console/verification/:businessId";
  router.get(cases, REVIEW, requireOperator, async (req, res) => {
    res.json(await openCase(operatorOf(res), businessOf(req)));
  });

  router.post(
    `${cases}/ghana-card`,
    REVIEW,
    requireOperator,
    async (req, res) => {
      res.json(await revealGhanaCard(operatorOf(res), businessOf(req)));
    },
  );

  router.get(
    `${cases}/documents/:documentId`,
    REVIEW,
    requireOperator,
    async (req, res) => {
      const { businessId, documentId } = zDocument.parse(req.params);
      const file = await readDocument(operatorOf(res), businessId, documentId);
      // Shown in the console's viewer and nowhere else: never cached, never
      // guessed at, never a download with a name. A photo is sandboxed
      // outright; a PDF opens in the browser's own viewer, which a sandbox
      // would stop.
      res
        .set({
          "Cache-Control": "no-store",
          "Content-Disposition": "inline",
          "Content-Type": file.contentType,
          "X-Content-Type-Options": "nosniff",
          ...(file.contentType === "application/pdf"
            ? {}
            : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
        })
        .send(file.bytes);
    },
  );

  router.post(`${cases}/checks`, REVIEW, requireOperator, async (req, res) => {
    const check = zVerificationCheck.parse(req.body);
    await recordCheck(operatorOf(res), businessOf(req), check);
    res.status(204).end();
  });

  router.post(`${cases}/start`, REVIEW, requireOperator, async (req, res) => {
    await beginReview(operatorOf(res), businessOf(req));
    res.status(204).end();
  });

  router.post(`${cases}/approve`, REVIEW, requireOperator, async (req, res) => {
    await approve(operatorOf(res), businessOf(req));
    res.status(204).end();
  });

  router.post(
    `${cases}/request-information`,
    REVIEW,
    requireOperator,
    async (req, res) => {
      const ask = zRequestInformation.parse(req.body);
      await askForMore(operatorOf(res), businessOf(req), ask);
      res.status(204).end();
    },
  );

  router.post(`${cases}/reject`, REVIEW, requireOperator, async (req, res) => {
    const { reason } = zWithReason.parse(req.body);
    await reject(operatorOf(res), businessOf(req), reason);
    res.status(204).end();
  });

  router.get("/console/businesses", READ, requireOperator, async (req, res) => {
    const filter = zBusinessFilter.parse(req.query);
    res.json(await listBusinesses(operatorOf(res), present(filter)));
  });

  const business = "/console/businesses/:businessId";
  router.get(business, READ, requireOperator, async (req, res) => {
    res.json(await businessProfile(operatorOf(res), businessOf(req)));
  });

  // The pilot (UI-SPEC 4.10): phones holding unsent sales, and its measures.
  router.get(
    "/console/phones/stale",
    READ,
    requireOperator,
    async (req, res) => {
      const page = zStalePage.parse(req.query);
      res.json(
        await stalePhones(
          operatorOf(res),
          page.afterDevice && page.afterTime
            ? { deviceId: page.afterDevice, since: page.afterTime }
            : undefined,
        ),
      );
    },
  );
  router.get("/console/pilot", READ, requireOperator, async (_req, res) => {
    res.json(await pilotMeasures(operatorOf(res)));
  });

  // The whole platform for a period of days: sales, payments, messages.
  router.get(
    "/console/reports/platform",
    READ,
    requireOperator,
    async (req, res) => {
      res.json(
        await platformReport(operatorOf(res), zReportPeriod.parse(req.query)),
      );
    },
  );

  // A read, sent as a POST because it carries the operator's reason.
  router.post(`${business}/record`, READ, requireOperator, async (req, res) => {
    const { reason } = zWithReason.parse(req.body);
    res.json(
      await openBusinessRecord(operatorOf(res), businessOf(req), reason),
    );
  });

  // A person's sign-in, locked and lifted from a business they work at.
  for (const [path, locked] of [
    ["lock", true],
    ["unlock", false],
  ] as const)
    router.post(
      `${business}/people/:personId/${path}`,
      access("merchant.suspend"),
      requireOperator,
      async (req, res) => {
        const { businessId, personId } = z
          .strictObject({ businessId: zId, personId: zId })
          .parse(req.params);
        const { reason } = zWithReason.parse(req.body);
        await setPersonLocked(
          operatorOf(res),
          businessId,
          personId,
          locked,
          reason,
        );
        res.status(204).end();
      },
    );

  for (const [path, suspended] of [
    ["suspend", true],
    ["reinstate", false],
  ] as const)
    router.post(
      `${business}/${path}`,
      access("merchant.suspend"),
      requireOperator,
      async (req, res) => {
        const { reason } = zWithReason.parse(req.body);
        await setSuspended(operatorOf(res), businessOf(req), suspended, reason);
        res.status(204).end();
      },
    );

  router.post(
    `${business}/ownership-transfer/confirm`,
    REVIEW,
    requireOperator,
    async (req, res) => {
      await confirmTransfer(operatorOf(res), businessOf(req));
      res.status(204).end();
    },
  );

  const LEGAL = access("legal.publish");
  router.get("/console/legal", LEGAL, requireOperator, async (_req, res) => {
    res.json({ versions: await listLegal(operatorOf(res)) });
  });

  router.get("/console/legal/:id", LEGAL, requireOperator, async (req, res) => {
    const { id } = z.strictObject({ id: zId }).parse(req.params);
    res.json(await readLegal(operatorOf(res), id));
  });

  router.post("/console/legal", LEGAL, requireOperator, async (req, res) => {
    const input = zLegalPublish.parse(req.body);
    res.status(201).json(await publishLegal(operatorOf(res), input));
  });

  router.get(
    "/console/settings",
    SETTINGS,
    requireOperator,
    async (_req, res) => {
      res.json({ settings: await listSettings(operatorOf(res)) });
    },
  );

  router.put(
    "/console/settings/:key",
    SETTINGS,
    requireOperator,
    async (req, res) => {
      const { key } = z
        .strictObject({ key: z.string().max(80) })
        .parse(req.params);
      await changeSetting(operatorOf(res), key, zSetting.parse(req.body).value);
      res.status(204).end();
    },
  );

  router.get(
    "/console/audit",
    access("audit.read"),
    requireOperator,
    async (req, res) => {
      const filter = zAuditFilter.parse(req.query);
      res.json(await browseAudit(operatorOf(res), present(filter)));
    },
  );

  router.get(
    "/console/operators",
    OPERATORS,
    requireOperator,
    async (req, res) => {
      const { after } = zPage.parse(req.query);
      res.json(await listOperators(operatorOf(res), after));
    },
  );

  router.post(
    "/console/operators",
    OPERATORS,
    requireOperator,
    async (req, res) => {
      const input = zOperatorCreate.parse(req.body);
      res.status(201).json(await createOperator(operatorOf(res), input));
    },
  );

  router.put(
    "/console/operators/:id",
    OPERATORS,
    requireOperator,
    async (req, res) => {
      const { id } = zTarget.parse(req.params);
      await changeOperator(
        operatorOf(res),
        id,
        zOperatorChange.parse(req.body),
      );
      res.status(204).end();
    },
  );

  router.get(
    "/console/roles",
    OPERATORS,
    requireOperator,
    async (_req, res) => {
      res.json({ roles: await listRoles(operatorOf(res)) });
    },
  );

  router.post(
    "/console/roles",
    OPERATORS,
    requireOperator,
    async (req, res) => {
      res
        .status(201)
        .json(await saveRole(operatorOf(res), zOperatorRole.parse(req.body)));
    },
  );

  router.put(
    "/console/roles/:id",
    OPERATORS,
    requireOperator,
    async (req, res) => {
      const { id } = zTarget.parse(req.params);
      res.json(
        await saveRole(operatorOf(res), zOperatorRole.parse(req.body), id),
      );
    },
  );

  router.delete(
    "/console/roles/:id",
    OPERATORS,
    requireOperator,
    async (req, res) => {
      const { id } = zTarget.parse(req.params);
      await deleteRole(operatorOf(res), id);
      res.status(204).end();
    },
  );

  return router;
}

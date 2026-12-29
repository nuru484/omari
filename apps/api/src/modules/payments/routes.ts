import {
  AppError,
  zId,
  zPayCode,
  zPaymentCredentials,
  zPaymentProvider,
  zSmsCreditPurchase,
  zIssueFilter,
  zLateChoice,
  zPayStart,
  zRepaymentAsk,
  zShopBasket,
  zShopPay,
  zWalletEntry,
  zWalletVerify,
} from "@omari/core";
import { type Request, Router } from "express";
import { requireHumanWhenBusy } from "../../platform/human";
import { access } from "../../platform/access";
import { z } from "zod";

import type { RawBodyRequest } from "../../app";
import { webPayment } from "../sales";
import { deviceOf, requireDevice } from "../devices";
import { personOf, requirePerson, requireStepUp } from "../identity";
import { chooseLate, listIssues, readIssue } from "./exceptions.usecase";
import { viewByToken, viewForBusiness } from "./pay-view.usecase";
import {
  chooseOwnAccount,
  collectionView,
  removeOwnAccount,
  saveOwnAccount,
} from "./own-accounts.usecase";
import { listPayouts, readPayout } from "./payouts.usecase";
import { buySmsCredits, chargePaper, smsPurchase } from "./platform-charge";
import {
  askRepayment,
  cancelRepayment,
  repaymentOf,
} from "./repayment.usecase";
import {
  reminderPreview,
  remindersPreview,
  sendReminder,
  sendReminders,
} from "./reminder.usecase";
import { receiveEvent, receiveOwnEvent } from "./receive-event.usecase";
import {
  cancelWalletChange,
  confirmWalletChange,
  requestWalletChange,
  walletView,
} from "./settlement.usecase";
import {
  findShopItems,
  payCode,
  payCodeAtCounter,
  payShop,
  quoteShopBasket,
  rotatePayCode,
  shopView,
} from "./shop-code.usecase";
import { startAttempt } from "./start-attempt.usecase";
import { submitPayCode } from "./submit-code.usecase";

const zBusiness = z.strictObject({ businessId: zId });
const zBranch = z.strictObject({ branchId: zId, businessId: zId });
const zOne = z.strictObject({ businessId: zId, id: zId });
const zAfter = z.strictObject({ after: zId.optional() });

// 128 bits in base62 (design 4.7). Anything else is not a token.
const zToken = z.string().regex(/^[0-9A-Za-z]{22}$/);
const token = (value: unknown): string => {
  const parsed = zToken.safeParse(value);
  if (!parsed.success) throw new AppError("NOT_FOUND", "not a pay token");
  return parsed.data;
};

const headersOf = (req: Request) =>
  Object.fromEntries(
    Object.entries(req.headers).map(([name, value]) => [
      name,
      Array.isArray(value) ? value[0] : value,
    ]),
  );

export function paymentRoutes(): Router {
  const router = Router();

  // The payment page: no account, the token is the only key.
  router.get("/pay/:token", access("public"), async (req, res) => {
    res.json(await viewByToken(token(req.params.token)));
  });
  // What a business pays Omari for, as its invoice and receipt print it.
  router.get("/pay/:token/paper", access("public"), async (req, res) => {
    res.json(await chargePaper(token(req.params.token)));
  });
  router.post(
    "/pay/:token/attempts",
    access("public"),
    requireHumanWhenBusy,
    async (req, res) => {
      const payToken = token(req.params.token);
      res
        .status(202)
        .json(await startAttempt(payToken, zPayStart.parse(req.body)));
    },
  );

  // A shop's own QR: the customer types what they are paying.
  router.get("/shop/:token", access("public"), async (req, res) => {
    res.json(await shopView(token(req.params.token)));
  });
  // What they can pick there, and what the things they picked come to.
  router.get("/shop/:token/items", access("public"), async (req, res) => {
    const { search } = z
      .strictObject({ search: z.string().max(80).optional() })
      .parse(req.query);
    res.json(await findShopItems(token(req.params.token), search));
  });
  router.post("/shop/:token/basket", access("public"), async (req, res) => {
    const { items } = z.strictObject({ items: zShopBasket }).parse(req.body);
    res.json(await quoteShopBasket(token(req.params.token), items));
  });
  router.post(
    "/shop/:token/payments",
    access("public"),
    requireHumanWhenBusy,
    async (req, res) => {
      const shopToken = token(req.params.token);
      res.status(201).json(await payShop(shopToken, zShopPay.parse(req.body)));
    },
  );
  // The QR of the branch a counter phone is at, to show or share.
  router.get(
    "/pay-code",
    access("device"),
    requireDevice,
    async (_req, res) => {
      res.json(await payCodeAtCounter(deviceOf(res)));
    },
  );
  const branchCode = "/businesses/:businessId/branches/:branchId/pay-code";
  router.get(
    branchCode,
    access("sale.collect_digital"),
    requirePerson,
    async (req, res) => {
      const { branchId, businessId } = zBranch.parse(req.params);
      res.json(await payCode(personOf(res), businessId, branchId));
    },
  );
  router.post(
    `${branchCode}/rotate`,
    access("branch.manage"),
    requirePerson,
    async (req, res) => {
      const { branchId, businessId } = zBranch.parse(req.params);
      res.json(await rotatePayCode(personOf(res), businessId, branchId));
    },
  );

  // The cashier's phone, while it waits for the customer.
  router.get(
    "/sales/:id/payment",
    access("device"),
    requireDevice,
    async (req, res) => {
      const saleId = zId.parse(req.params.id);
      res.json(await viewForBusiness(deviceOf(res), saleId));
    },
  );

  // The code a customer's network texted them, typed on the payment page.
  // The same, for a sale made in a browser.
  router.get(
    "/businesses/:businessId/sales/:id/payment",
    access("sale.collect_digital"),
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      res.json(
        await webPayment(personOf(res), businessId, id, viewForBusiness),
      );
    },
  );

  router.post("/pay/:token/code", access("public"), async (req, res) => {
    const { code } = zPayCode.parse(req.body);
    res.json(await submitPayCode(token(req.params.token), code));
  });

  // A shop's own account at a provider: the address names it.
  router.post("/webhooks/pay/:token", access("public"), async (req, res) => {
    const { rawBody } = req as RawBodyRequest;
    const taken =
      rawBody !== undefined &&
      (await receiveOwnEvent(token(req.params.token), rawBody, headersOf(req)));
    if (!taken) throw new AppError("UNAUTHENTICATED", "bad event signature");
    res.json({ received: true });
  });

  // One route a provider. Each checks its own signature scheme.
  router.post("/webhooks/:provider", access("public"), async (req, res) => {
    const { rawBody } = req as RawBodyRequest;
    const headers = headersOf(req);
    const signed =
      rawBody !== undefined &&
      (await receiveEvent(String(req.params.provider), rawBody, headers));
    if (!signed) throw new AppError("UNAUTHENTICATED", "bad event signature");
    res.json({ received: true });
  });
  // Payments a person must put right, as the business reads them (7.15).
  const issues = "/businesses/:businessId/payment-issues";
  const FINANCE = access("report.view_financial");
  router.get(issues, FINANCE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const filter = zIssueFilter.parse(req.query);
    res.json(await listIssues(personOf(res), businessId, filter));
  });
  router.get(`${issues}/:id`, FINANCE, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    res.json(await readIssue(personOf(res), businessId, id));
  });
  // A payment that came after its sale ran out: a manager decides (S5).
  router.post(
    `${issues}/:id/late`,
    access("sale.approve_override"),
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      const choice = zLateChoice.parse(req.body);
      res.json(await chooseLate(personOf(res), businessId, id, choice));
    },
  );
  // A link a customer pays what they owe by (design 7.17, S11).
  const repayment = "/businesses/:businessId/customers/:id/repayment";
  const COLLECT = access("credit.collect");
  router.get(repayment, COLLECT, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    res.json(await repaymentOf(personOf(res), businessId, id));
  });
  router.post(repayment, COLLECT, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    const { amount } = zRepaymentAsk.parse(req.body ?? {});
    res
      .status(201)
      .json(await askRepayment(personOf(res), businessId, id, amount));
  });
  router.post(
    `${repayment}/cancel`,
    COLLECT,
    requirePerson,
    async (req, res) => {
      const { businessId, id } = zOne.parse(req.params);
      res.json(await cancelRepayment(personOf(res), businessId, id));
    },
  );
  // Reminders of what is owed, to one customer or to everyone who owes (design 7.17).
  const reminder = "/businesses/:businessId/customers/:id/reminder";
  router.get(reminder, COLLECT, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    res.json(await reminderPreview(personOf(res), businessId, id));
  });
  router.post(reminder, COLLECT, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    res.status(201).json(await sendReminder(personOf(res), businessId, id));
  });
  const reminders = "/businesses/:businessId/credit-reminders";
  router.get(reminders, COLLECT, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await remindersPreview(personOf(res), businessId));
  });
  router.post(reminders, COLLECT, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.status(201).json(await sendReminders(personOf(res), businessId));
  });
  // What has reached the wallet, and what has not yet.
  const payouts = "/businesses/:businessId/payouts";
  router.get(payouts, FINANCE, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    const { after } = zAfter.parse(req.query);
    res.json(await listPayouts(personOf(res), businessId, after));
  });
  router.get(`${payouts}/:id`, FINANCE, requirePerson, async (req, res) => {
    const { businessId, id } = zOne.parse(req.params);
    res.json(await readPayout(personOf(res), businessId, id));
  });

  // The business's own account at a provider: its owner's alone, and a
  // fresh code first for anything that moves where the money goes.
  const accounts = "/businesses/:businessId/payment-accounts";
  const ACCOUNTS = access("settlement.manage");
  router.get(accounts, ACCOUNTS, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await collectionView(personOf(res), businessId));
  });
  router.put(
    accounts,
    ACCOUNTS,
    requirePerson,
    requireStepUp,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const keys = zPaymentCredentials.parse(req.body);
      res.json(await saveOwnAccount(personOf(res), businessId, keys));
    },
  );
  const zAccount = zBusiness.extend({ provider: zPaymentProvider });
  router.post(
    `${accounts}/:provider/use`,
    ACCOUNTS,
    requirePerson,
    requireStepUp,
    async (req, res) => {
      const { businessId, provider } = zAccount.parse(req.params);
      res.json(await chooseOwnAccount(personOf(res), businessId, provider));
    },
  );
  router.post(
    `${accounts}/:provider/remove`,
    ACCOUNTS,
    requirePerson,
    requireStepUp,
    async (req, res) => {
      const { businessId, provider } = zAccount.parse(req.params);
      res.json(await removeOwnAccount(personOf(res), businessId, provider));
    },
  );

  // Where the business is paid out (design 7.12): the owner's alone.
  const wallet = "/businesses/:businessId/wallet";
  const OWNER = access("settlement.manage");
  router.get(wallet, OWNER, requirePerson, async (req, res) => {
    const { businessId } = zBusiness.parse(req.params);
    res.json(await walletView(personOf(res), businessId));
  });
  // Changing it is the most valuable thing to steal here: a fresh code to
  // the owner's own number comes first, then one to the new wallet's.
  router.post(
    `${wallet}/change`,
    OWNER,
    requirePerson,
    requireStepUp,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const entry = zWalletEntry.parse(req.body);
      res
        .status(202)
        .json(await requestWalletChange(personOf(res), businessId, entry));
    },
  );
  router.post(
    `${wallet}/change/confirm`,
    OWNER,
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      const { code } = zWalletVerify.parse(req.body);
      res.json(await confirmWalletChange(personOf(res), businessId, code));
    },
  );
  router.post(
    `${wallet}/change/cancel`,
    OWNER,
    requirePerson,
    async (req, res) => {
      const { businessId } = zBusiness.parse(req.params);
      res.json(await cancelWalletChange(personOf(res), businessId));
    },
  );

  // Buying SMS credits: a payment to Omari itself (design 7.21). On the
  // web only (A7): the phone app links nowhere to it.
  const purchases = "/businesses/:businessId/sms-credits/purchases";
  const BUY = access("sms_credits.buy");
  router.post(purchases, BUY, requirePerson, async (req, res) => {
    const { businessId } = z
      .strictObject({ businessId: zId })
      .parse(req.params);
    const input = zSmsCreditPurchase.parse(req.body);
    res.status(201).json(await buySmsCredits(personOf(res), businessId, input));
  });
  router.get(`${purchases}/:chargeId`, BUY, requirePerson, async (req, res) => {
    const { businessId, chargeId } = z
      .strictObject({ businessId: zId, chargeId: zId })
      .parse(req.params);
    res.json(await smsPurchase(personOf(res), businessId, chargeId));
  });

  return router;
}

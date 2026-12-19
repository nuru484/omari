import { AppError, businessStanding, isMerchantCode, newId } from "@omari/core";

import type { UssdSession } from "../../../generated/prisma/client";
import type { UssdCallback, UssdReply } from "./domain/gateway";

import { isUniqueViolation, opsDb, withTenant } from "../../platform/db";
import { setting } from "../../platform/settings";
import {
  guardPrompts,
  openCustomerSale,
  providerPaused,
  readPayment,
  shopAmountLimits,
} from "../payments";
import {
  branchScreen,
  confirmScreen,
  menuScreen,
  MOST_BRANCHES,
  optInScreen,
  SCREEN,
  typedAmount,
  wrongAmountScreen,
} from "./domain/menu";
import { gatewayByKey } from "./infra/gateways";

/*
 * Paying by USSD (design 7.14, scenario S8). A dial arrives with no business
 * known, so the session's own row is the platform's, read and written as
 * the platform role; everything of a business's is then done inside that
 * business (design 3.6). The handler keeps nothing in memory: each callback reads the session's row, takes one step, writes
 * the row back and answers with one screen. No money moves here. A session
 * that ends with the customer's yes leaves a charge to be sent once the
 * session has closed (`dispatchUssdCharges`).
 */

/** Wrong shop codes a session takes before it ends (UI-SPEC 4.5). */
const SHOP_TRIES = 3;
/** Wrong sale codes a session takes before it ends (S8). */
const SALE_TRIES = 5;
const HOUR_MS = 3_600_000;

const say = (message: string): UssdReply => ({ end: false, message });

/** Moves a session on, and shows the next screen. */
async function go(
  session: UssdSession,
  data: Partial<UssdSession>,
  message: string,
): Promise<UssdReply> {
  await opsDb.ussdSession.update({ data, where: { id: session.id } });
  return say(message);
}

/** Ends a session with no charge, saying why to the customer and to the record. */
async function end(
  session: UssdSession,
  endReason: string,
  message: string,
  data: Partial<UssdSession> = {},
): Promise<UssdReply> {
  await opsDb.ussdSession.update({
    data: { ...data, endReason, state: "ENDED" },
    where: { id: session.id },
  });
  return { end: true, message };
}

/** The business a session has named, as the customer may know it. */
const businessOf = (session: UssdSession) =>
  opsDb.business.findUniqueOrThrow({
    select: { id: true, name: true },
    where: { id: session.businessId ?? "" },
  });

/** The open branches of a business, in the order they were made. */
const branchesOf = (businessId: string) =>
  withTenant(businessId, (tx) =>
    tx.branch.findMany({
      orderBy: { id: "asc" },
      select: { id: true, name: true },
      take: MOST_BRANCHES,
      where: { businessId, status: "OPEN" },
    }),
  );

/** A wrong code: counted, and the session ended once there have been too many. */
function wrong(
  session: UssdSession,
  tries: number,
  again: string,
  last: string,
): Promise<UssdReply> {
  const wrongCodes = session.wrongCodes + 1;
  return wrongCodes >= tries
    ? end(session, "WRONG_CODES", last, { wrongCodes })
    : go(session, { wrongCodes }, again);
}

/**
 * Whether this number has never paid this business nor been added as its
 * customer: only then is it asked about offers (design 7.14).
 *
 * ponytail: every business counts as having messages on. The switch a
 * business turns off arrives with marketing consent (build plan 6.2).
 */
const isNewCustomer = (businessId: string, msisdn: string) =>
  withTenant(businessId, async (tx) => {
    const known =
      (await tx.customer.count({ where: { businessId, phone: msisdn } })) +
      (await tx.paymentAttempt.count({
        where: { businessId, payerMsisdn: msisdn },
      }));
    return known === 0;
  });

/** The customer said yes: what must hold before a charge is promised, then the promise. */
async function confirmed(
  session: UssdSession,
  optIn: boolean,
  now: Date,
): Promise<UssdReply> {
  const { amount, branchId, businessId } = session;
  if (!businessId || amount === null) return end(session, "LOST", SCREEN.ended);
  let saleId = session.saleId;
  try {
    // The same limits as the payment page: a prompt goes to this number.
    await guardPrompts(saleId, session.msisdn, null);
    // An amount the customer typed becomes a sale only now.
    if (!saleId) {
      if (!branchId) return await end(session, "LOST", SCREEN.ended);
      ({ saleId } = await openCustomerSale(businessId, branchId, amount));
    }
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return end(
      session,
      error.code,
      error.code === "PAYMENT_RATE_LIMITED" ? SCREEN.limited : SCREEN.cannotPay,
    );
  }
  const delay = await setting("ussd.charge_delay_seconds");
  await opsDb.ussdSession.update({
    data: {
      dispatchAt: new Date(now.getTime() + delay * 1000),
      optIn,
      saleId,
      state: "CONFIRMED",
    },
    where: { id: session.id },
  });
  return { end: true, message: SCREEN.approve };
}

/** One step of a session that is under way. */
async function step(
  session: UssdSession,
  input: string,
  now: Date,
): Promise<UssdReply> {
  switch (session.state) {
    case "AMOUNT": {
      const amount = typedAmount(input);
      const { least, most } = await shopAmountLimits();
      if (amount === null || amount < least || amount > most)
        return say(wrongAmountScreen(least, most));
      const { name } = await businessOf(session);
      return go(
        session,
        { amount, state: "CONFIRM" },
        confirmScreen(amount, name),
      );
    }
    case "BRANCH": {
      const branches = await branchesOf(session.businessId ?? "");
      const chosen = /^\d$/.test(input) ? branches[Number(input) - 1] : null;
      return chosen
        ? go(
            session,
            { branchId: chosen.id, state: "AMOUNT" },
            SCREEN.askAmount,
          )
        : say(branchScreen(branches.map((branch) => branch.name)));
    }
    case "CONFIRM": {
      const { id, name } = await businessOf(session);
      if (input === "2") return end(session, "CANCELLED", SCREEN.cancelled);
      if (input !== "1") return say(confirmScreen(session.amount ?? 0n, name));
      return (await isNewCustomer(id, session.msisdn))
        ? go(session, { state: "OPT_IN" }, optInScreen(name))
        : confirmed(session, false, now);
    }
    case "MENU": {
      const { id, name } = await businessOf(session);
      if (input === "0") return end(session, "CANCELLED", SCREEN.cancelled);
      if (input === "1")
        return go(session, { state: "SALE_CODE" }, SCREEN.askSaleCode);
      if (input !== "2") return say(menuScreen(name));
      const branches = await branchesOf(id);
      const [only] = branches;
      if (!only) return end(session, "SHOP_NOT_PAYABLE", SCREEN.cannotPay);
      return branches.length === 1
        ? go(session, { branchId: only.id, state: "AMOUNT" }, SCREEN.askAmount)
        : go(
            session,
            { state: "BRANCH" },
            branchScreen(branches.map((branch) => branch.name)),
          );
    }
    // Yes only when they say yes: anything else is no (design 7.18).
    case "OPT_IN":
      return confirmed(session, input === "1", now);
    case "SALE_CODE": {
      const { id, name } = await businessOf(session);
      const payment = /^\d{6}$/.test(input)
        ? await withTenant(id, async (tx) => {
            const sale = await tx.sale.findFirst({
              select: { id: true },
              where: {
                businessId: id,
                expiresAt: { gt: now },
                saleCode: input,
                status: "AWAITING_PAYMENT",
              },
            });
            return sale ? readPayment(tx, sale.id, now) : null;
          })
        : null;
      if (payment?.view.state === "WAITING")
        return end(session, "ATTEMPT_IN_PROGRESS", SCREEN.saleBusy);
      if (
        !payment ||
        (payment.view.state !== "PAYABLE" && payment.view.state !== "FAILED")
      )
        return wrong(
          session,
          SALE_TRIES,
          SCREEN.wrongSale,
          SCREEN.wrongSaleEnd,
        );
      const amount = payment.sale.tender.amount;
      return go(
        session,
        { amount, saleId: payment.sale.saleId, state: "CONFIRM" },
        confirmScreen(amount, name),
      );
    }
    case "SHOP": {
      // A mistyped code fails on its check digit, with no lookup (S8).
      const shop = isMerchantCode(input)
        ? await opsDb.business.findUnique({
            select: {
              id: true,
              name: true,
              status: true,
              verificationDueAt: true,
            },
            where: { merchantCode: input },
          })
        : null;
      if (!shop)
        return wrong(
          session,
          SHOP_TRIES,
          SCREEN.wrongShop,
          SCREEN.wrongShopEnd,
        );
      const wallet = await withTenant(shop.id, (tx) =>
        tx.settlementAccount.count({
          where: { businessId: shop.id, status: "ACTIVE" },
        }),
      );
      // INV-15: only a business that may trade, with a wallet in use, is
      // paid, and nobody is while mobile money is paused.
      if (
        businessStanding(shop.status, shop.verificationDueAt) !== "OPEN" ||
        wallet === 0 ||
        (await providerPaused())
      )
        return end(session, "SHOP_NOT_PAYABLE", SCREEN.cannotPay);
      return go(
        session,
        { businessId: shop.id, state: "MENU" },
        menuScreen(shop.name),
      );
    }
    default:
      // Confirmed, dispatched or ended: there is nothing left to answer.
      return { end: true, message: SCREEN.ended };
  }
}

/** Begins a session for a dial, unless this number has typed too many wrong codes lately. */
async function begin(
  gateway: string,
  call: UssdCallback,
  now: Date,
): Promise<UssdReply> {
  const lately = await opsDb.ussdSession.aggregate({
    _sum: { wrongCodes: true },
    where: {
      createdAt: { gte: new Date(now.getTime() - HOUR_MS) },
      msisdn: call.msisdn,
    },
  });
  const barred =
    (lately._sum.wrongCodes ?? 0) >=
    (await setting("ussd.wrong_codes_per_hour"));
  await opsDb.ussdSession.create({
    data: {
      gateway,
      gatewaySessionId: call.sessionId,
      id: newId(),
      msisdn: call.msisdn,
      network: call.network,
      ...(barred
        ? { endReason: "NUMBER_BARRED", state: "ENDED" as const }
        : {}),
    },
  });
  return barred
    ? { end: true, message: SCREEN.tooManyWrong }
    : say(SCREEN.welcome);
}

/**
 * Answers one callback of a gateway's session with the next screen. The
 * dialler's number is the gateway's word, never something typed.
 */
export async function answerUssd(
  gateway: string,
  call: UssdCallback,
  now: Date = new Date(),
): Promise<UssdReply> {
  const session = await opsDb.ussdSession.findUnique({
    where: {
      gateway_gatewaySessionId: { gateway, gatewaySessionId: call.sessionId },
    },
  });
  if (!session) {
    // A session this API never saw begin has nothing to continue.
    if (!call.isNew) return { end: true, message: SCREEN.ended };
    return begin(gateway, call, now).catch((error: unknown) => {
      // The gateway sent the first callback twice: the dial is the same one.
      if (isUniqueViolation(error)) return say(SCREEN.welcome);
      throw error;
    });
  }
  // A session belongs to the number that began it.
  if (session.msisdn !== call.msisdn)
    return { end: true, message: SCREEN.ended };
  if (call.isNew && session.state === "SHOP") return say(SCREEN.welcome);
  return step(session, call.input.trim(), now);
}

/**
 * A gateway's callback, as it arrived. Returns the reply in the gateway's
 * own format, or null when the callback is not that gateway's own.
 */
export async function receiveUssd(
  gatewayKey: string,
  rawBody: Buffer,
  headers: Record<string, string | undefined>,
): Promise<{ body: string; contentType: string } | null> {
  const gateway = gatewayByKey(gatewayKey);
  const call = gateway?.parse(rawBody, headers);
  if (!gateway || !call) return null;
  return gateway.format(await answerUssd(gateway.key, call));
}

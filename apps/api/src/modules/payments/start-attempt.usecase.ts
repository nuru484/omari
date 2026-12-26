import {
  AppError,
  Money,
  newId,
  type PayerNetwork,
  type PayView,
  percentOf,
} from "@omari/core";

import type { ChargeResult, CollectionProvider } from "./domain/provider";

import {
  isUniqueViolation,
  opsDb,
  type Tx,
  withTenant,
} from "../../platform/db";
import { currentContext, reportError } from "../../platform/logging";
import { type Claim, claim } from "../../platform/rate-limit";
import { setting } from "../../platform/settings";
import { tradingOf } from "../businesses";
import { planOf, refuseWhileSuspended } from "../plans";
import { waitForPayment } from "../sales";
import {
  collectionProvider,
  notifyUrl,
  ownAccountOf,
  ownNotifyUrl,
  providerByKey,
} from "./infra/providers";
import { readPayable, scopeOfToken } from "./pay-view.usecase";
import { PLATFORM_PAYEE } from "./platform-charge";
import { activeDestination } from "./settlement.usecase";
import { refuseOverUnverifiedLimit } from "./unverified-limit";

const TEN_MINUTES_MS = 10 * 60_000;

/**
 * Whether mobile money is paused across Omari (design 7.11): the switch an
 * operator throws when the provider is down. Payments already started run
 * to their end; nothing new starts. Cash and credit never pass through here.
 */
export const providerPaused = async (): Promise<boolean> =>
  (await setting("pay.provider_paused")) === 1;

/** Refuses anything that would start a new mobile money payment while it is paused. */
export async function refuseWhilePaused(): Promise<void> {
  if (await providerPaused())
    throw new AppError("PROVIDER_UNAVAILABLE", "paused by Omari");
}

/**
 * Refuses a payment try past the limits (design 7.13): so many prompts to
 * one number, from one address, on one sale, in ten minutes. A static code
 * on a counter, or a link passed around, must not become a way to bombard
 * a stranger's phone with prompts. The counts run across every business,
 * since the stranger's phone does not care whose shop it was.
 *
 * ponytail: a hard refusal for ten minutes. The challenge the design puts
 * in front of the limit needs a captcha service and its keys (9.0).
 */
export async function guardPrompts(
  /** Null before the sale exists: only the number and the address are counted. */
  saleId: null | string,
  msisdn: string,
  ip: null | string,
  /** For a payment of what a customer owes: its link, counted as a sale is. */
  repaymentId: null | string = null,
  /** For a payment to Omari itself: its charge, counted the same way. */
  platformChargeId: null | string = null,
): Promise<void> {
  const since = { gte: new Date(Date.now() - TEN_MINUTES_MS) };
  const [toNumber, fromAddress, onSale] = [
    await opsDb.paymentAttempt.count({
      where: { initiatedAt: since, payerMsisdn: msisdn },
    }),
    ip
      ? await opsDb.paymentAttempt.count({
          where: { clientIp: ip, initiatedAt: since },
        })
      : 0,
    saleId
      ? await opsDb.paymentAttempt.count({
          where: { initiatedAt: since, tender: { saleId } },
        })
      : repaymentId
        ? await opsDb.paymentAttempt.count({
            where: { initiatedAt: since, repaymentId },
          })
        : platformChargeId
          ? await opsDb.paymentAttempt.count({
              where: { initiatedAt: since, platformChargeId },
            })
          : 0,
  ];
  if (
    toNumber >= (await setting("pay.prompts_per_10_minutes.number")) ||
    fromAddress >= (await setting("pay.prompts_per_10_minutes.address")) ||
    onSale >= (await setting("pay.prompts_per_10_minutes.sale"))
  )
    throw new AppError(
      "PAYMENT_RATE_LIMITED",
      saleId ?? repaymentId ?? platformChargeId ?? "sale to be",
    );
}

/**
 * Takes this prompt's place among those one number, and one address, may
 * be sent in ten minutes. `guardPrompts` reads its counts and then acts,
 * so tries sent all at once would each see room; a place is taken in one
 * step, so only as many as the limit get through.
 */
async function claimPrompt(msisdn: string, ip: null | string) {
  const held: Claim[] = [];
  for (const [key, limit] of [
    [`prompt:number:${msisdn}`, "pay.prompts_per_10_minutes.number"],
    ...(ip
      ? ([
          [`prompt:address:${ip}`, "pay.prompts_per_10_minutes.address"],
        ] as const)
      : []),
  ] as const) {
    const place = await claim(key, await setting(limit), 600);
    if (!place) {
      for (const taken of held) await taken.release();
      throw new AppError("PAYMENT_RATE_LIMITED", key.split(":")[1]);
    }
    held.push(place);
  }
  return {
    release: async () => {
      for (const taken of held) await taken.release();
    },
  };
}

interface Collector {
  notifyUrl: string;
  own: boolean;
  payeeCode: string;
  provider: CollectionProvider;
  settlementAccountId: null | string;
}

/** What a payment through a shop's own account names as its payee: there is no other. */
const OWN_PAYEE = "own_account";

/** Whose account takes a payment now, and where the money goes from it. */
async function collectorOf(
  tx: Tx,
  businessId: string,
  toOmari: boolean,
): Promise<Collector> {
  if (!toOmari) {
    const own = await ownAccountOf(tx, businessId);
    if (own)
      return {
        notifyUrl: ownNotifyUrl(own.webhookToken),
        own: true,
        payeeCode: OWN_PAYEE,
        provider: own.provider,
        settlementAccountId: null,
      };
    const wallet = await activeDestination(tx, businessId);
    const provider = providerByKey(wallet.provider);
    if (!provider)
      throw new AppError("PROVIDER_UNAVAILABLE", `no ${wallet.provider}`);
    return {
      notifyUrl: notifyUrl(provider.key),
      own: false,
      payeeCode: wallet.providerPayeeCode,
      provider,
      settlementAccountId: wallet.id,
    };
  }
  const provider = collectionProvider();
  return {
    notifyUrl: notifyUrl(provider.key),
    own: false,
    payeeCode: PLATFORM_PAYEE,
    provider,
    settlementAccountId: null,
  };
}

/**
 * Starts one payment for a sale (design 7.11). The attempt is committed
 * first, so there is a record before any money can move. The provider is
 * called outside the transaction, and its answer recorded: accepted is
 * PENDING, refused is FAILED, and no answer is UNKNOWN, which is never
 * retried with a second charge (S4).
 *
 * Before anything, the limits of `guardPrompts`: a payment page is open to
 * the world, and each try sends a prompt to somebody's phone.
 */
export async function startAttempt(
  payToken: string,
  payer: { msisdn: string; network: PayerNetwork; optIn?: boolean | undefined },
  channel: "QR_DYNAMIC" | "QR_STATIC" | "USSD" = "QR_DYNAMIC",
): Promise<PayView> {
  await refuseWhilePaused();
  const target = await scopeOfToken(payToken);
  const { businessId } = target;
  const saleId = "saleId" in target ? target.saleId : null;
  const repaymentId = "repaymentId" in target ? target.repaymentId : null;
  const platformChargeId =
    "platformChargeId" in target ? target.platformChargeId : null;
  const ip = currentContext()?.ip ?? null;
  await guardPrompts(saleId, payer.msisdn, ip, repaymentId, platformChargeId);
  const places = await claimPrompt(payer.msisdn, ip);
  const unverifiedLimit =
    BigInt(await setting("verification.unverified_limit_ghs")) * 100n;

  const attempt = await withTenant(businessId, async (tx) => {
    // INV-15: a business stopped after the sale was made takes no payment.
    const business = await tradingOf(tx, businessId);
    if (business.standing !== "OPEN")
      throw new AppError(
        "SALE_NOT_PAYABLE",
        `business is ${business.standing}`,
      );
    // What a business pays Omari is the way out of a suspension.
    if (!platformChargeId) await refuseWhileSuspended(tx, businessId);
    const payment = await readPayable(tx, target);
    if (!payment) throw new AppError("NOT_FOUND", "nothing to pay");
    const { state } = payment.view;
    if (state === "WAITING") throw new AppError("ATTEMPT_IN_PROGRESS");
    if (state === "EXPIRED") throw new AppError("SALE_EXPIRED");
    if (state === "PAID") throw new AppError("SALE_NOT_PAYABLE");
    // A payment in progress is waited for as long as a sale may wait.
    if (saleId) await waitForPayment(tx, saleId);
    // Omari's fee is the business's plan's, worked out now and kept on the
    // attempt: a later change of rate or plan does not reach back (D16).
    const feeRate = (await planOf(tx, businessId)).feeBasisPoints;
    // Who takes this money and where it goes is fixed here, for good
    // (INV-8): the business's own account at a provider, or Omari's, to
    // the business's wallet or, for what it pays Omari, to Omari.
    const by = await collectorOf(tx, businessId, platformChargeId !== null);
    const id = newId();
    const { amount, tenderId } = payment;
    if (!business.verified && !platformChargeId)
      await refuseOverUnverifiedLimit(tx, businessId, amount, unverifiedLimit);
    // The waiting tender is paid by whichever way the customer is using
    // now: the same sale may be tried on the page and then dialled.
    const method = channel === "USSD" ? "USSD" : "QR";
    if (tenderId)
      await tx.saleTender.updateMany({
        data: { method },
        where: { id: tenderId, method: { not: method } },
      });
    const created = {
      amount,
      business: business.name,
      number: payment.number,
      by,
      purpose: payment.view.purpose,
      // Omari takes no fee from what is paid to Omari.
      platformFee: platformChargeId
        ? Money.of(0n)
        : percentOf(Money.of(amount), feeRate),
      reference: `omr_${id}`,
    };
    await tx.paymentAttempt.create({
      data: {
        amount: created.amount,
        businessId,
        // What a customer owes, and what a business pays Omari, is paid by
        // a link, however it was reached.
        channel: repaymentId || platformChargeId ? "LINK" : channel,
        clientIp: ip,
        id,
        marketingOptIn: payer.optIn === true && !platformChargeId,
        // Only a customer of the business can agree to its messages: the
        // box is not offered, and never taken, on a payment to Omari.
        // The sweep asks the provider about it from here on, until it is final.
        nextCheckAt: new Date(Date.now() + 30_000),
        payerMsisdn: payer.msisdn,
        payerNetwork: payer.network,
        platformFee: created.platformFee,
        ownAccount: by.own,
        provider: by.provider.key,
        providerPayeeCode: by.payeeCode,
        requestReference: created.reference,
        platformChargeId,
        purpose: payment.view.purpose,
        repaymentId,
        settlementAccountId: by.settlementAccountId,
        tenderId,
      },
    });
    return { ...created, id };
  }).catch(async (error: unknown) => {
    // No attempt was made, so no prompt goes out: the places come back.
    await places.release();
    // Two submits at once: the index lets one attempt live (INV-6).
    if (isUniqueViolation(error)) throw new AppError("ATTEMPT_IN_PROGRESS");
    throw error;
  });

  const answer = await attempt.by.provider
    .charge({
      amountMinor: attempt.amount,
      description: `${attempt.business.slice(0, 40)}, ${attempt.purpose === "SALE" ? "sale" : attempt.purpose === "PLATFORM" ? "SMS credits" : "credit"} ${attempt.number}`,
      msisdn: payer.msisdn,
      network: payer.network,
      notifyUrl: attempt.by.notifyUrl,
      payeeCode: attempt.by.payeeCode,
      platformFeeMinor: attempt.platformFee,
      reference: attempt.reference,
    })
    .catch((error: unknown): ChargeResult => {
      // No answer is not a refusal: money may still move (S4).
      reportError(error, { attemptId: attempt.id }, "provider did not answer");
      return { providerReference: null, status: "unknown" };
    });

  return withTenant(businessId, async (tx) => {
    // Only from CREATED: the provider's event can arrive before its answer.
    await tx.paymentAttempt.updateMany({
      data: {
        status:
          answer.status === "pending" || answer.status === "code"
            ? "PENDING"
            : answer.status === "refused"
              ? "FAILED"
              : "UNKNOWN",
        version: { increment: 1 },
        ...(answer.providerReference
          ? { providerReference: answer.providerReference }
          : {}),
        ...(answer.status === "refused" ? { failureCode: "REFUSED" } : {}),
        ...(answer.status === "code" ? { awaitingCode: true } : {}),
      },
      where: { id: attempt.id, status: "CREATED" },
    });
    const payment = await readPayable(tx, target);
    if (!payment) throw new AppError("NOT_FOUND", "nothing to pay");
    return payment.view;
  });
}

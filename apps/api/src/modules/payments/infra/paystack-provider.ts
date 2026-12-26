import { AppError, type PayerNetwork } from "@omari/core";

import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type {
  ChargeResult,
  CollectionProvider,
  DateRange,
  ProviderTransaction,
  StatusResult,
} from "../domain/provider";

import { env } from "../../../platform/config";
import { ask, type Fetcher, fromWire, localNumber, toWire } from "./wire";

/*
 * Paystack (design 8.1), by its public API specification
 * (github.com/PaystackOSS/openapi) and its payment pages.
 *
 * VERIFY on the client's own test account before real money moves (design
 * 8.2): that a subaccount settles to a mobile money wallet (item 1), what
 * each side nets of a split (item 5), and settlements asked by subaccount
 * (item 8), which the specification does not describe.
 */

const BASE = "https://api.paystack.co";
const PAGE = 100;
/** A payment nobody approved in this long is not going to be. */
const ABANDONED_AFTER_MS = 15 * 60_000;

const PROVIDER: Record<PayerNetwork, string> = {
  AT: "atl",
  MTN: "mtn",
  TELECEL: "vod",
};
/** The networks as Paystack's list of Ghana's "banks" names them. */
const BANK: Record<PayerNetwork, string> = {
  AT: "ATL",
  MTN: "MTN",
  TELECEL: "VOD",
};

const zAnswer = z.object({
  data: z.unknown().optional(),
  message: z.string().optional(),
  status: z.boolean(),
});
const zCharge = z.object({
  amount: z.number().int().optional(),
  created_at: z.string().optional(),
  currency: z.string().optional(),
  display_text: z.string().nullish(),
  fees: z.number().int().nullish(),
  id: z.number().int().optional(),
  paid_at: z.string().nullish(),
  reference: z.string(),
  status: z.string(),
  subaccount: z.object({ subaccount_code: z.string().optional() }).nullish(),
});
type Charge = z.output<typeof zCharge>;
const zEvent = z.object({
  data: zCharge.extend({
    amount: z.number().int(),
    currency: z.string(),
    id: z.number().int(),
  }),
  event: z.enum(["charge.success", "charge.failed"]),
});
const zSettlement = z.object({
  effective_amount: z.number().int().nullish(),
  id: z.number().int(),
  settlement_date: z.string().nullish(),
  status: z.string(),
  total_amount: z.number().int().nullish(),
});

const referenceOf = (charge: Charge) =>
  charge.id === undefined ? null : String(charge.id);
const feeOf = (charge: Charge) =>
  charge.fees === null || charge.fees === undefined
    ? null
    : BigInt(charge.fees);

/** What a charge's own status means for the payment. */
function standing(
  charge: Charge,
  now: number,
): "failed" | "pending" | "succeeded" {
  if (charge.status === "success") return "succeeded";
  if (["failed", "reversed", "timeout"].includes(charge.status))
    return "failed";
  // "abandoned" is also what a payment still on the customer's phone reads as.
  if (charge.status === "abandoned") {
    const since = Date.parse(charge.created_at ?? "");
    return Number.isFinite(since) && now - since > ABANDONED_AFTER_MS
      ? "failed"
      : "pending";
  }
  return "pending";
}

/** What must happen next, as Paystack's answer to a charge or a code says it. */
function nextOf(charge: Charge): ChargeResult {
  const providerReference = referenceOf(charge);
  if (charge.status === "failed" || charge.status === "timeout")
    return { providerReference, status: "refused" };
  if (charge.status === "send_otp")
    return {
      providerReference,
      status: "code",
      ...(charge.display_text ? { nextStep: charge.display_text } : {}),
    };
  return { providerReference, status: "pending" };
}

/**
 * Paystack, with one account's secret key: Omari's, whose payments name a
 * shop's subaccount, or a shop's own (`own`), whose payments are its own.
 */
export function paystackProvider(
  secretKey: string,
  { own = false }: { own?: boolean } = {},
  fetcher: Fetcher = fetch,
): CollectionProvider {
  const call = async (
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>,
  ) => {
    const answer = await ask(fetcher, `${BASE}${path}`, {
      headers: {
        Authorization: `Bearer ${secretKey}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const read = zAnswer.safeParse(answer.body);
    // Nothing it said can be relied on: money may or may not move.
    if (answer.status >= 500 || !read.success)
      throw new Error(`paystack answered ${String(answer.status)}`);
    return { ...read.data, http: answer.status };
  };
  /** Every page of a list, until one comes short. */
  async function* pages(path: string): AsyncIterable<unknown> {
    for (let page = 1; ; page++) {
      const answer = await call(
        "GET",
        `${path}${path.includes("?") ? "&" : "?"}perPage=${String(PAGE)}&page=${String(page)}`,
      );
      if (!answer.status) throw new Error(`paystack: ${answer.message ?? ""}`);
      const rows = Array.isArray(answer.data) ? answer.data : [];
      yield* rows;
      if (rows.length < PAGE) return;
    }
  }
  const days = (range: DateRange) =>
    `from=${encodeURIComponent(range.from.toISOString())}&to=${encodeURIComponent(range.to.toISOString())}`;

  return {
    async charge(input) {
      const answer = await call("POST", "/charge", {
        amount: Number(input.amountMinor),
        currency: "GHS",
        // Paystack asks every customer for an email; ours give a number.
        email: `${localNumber(input.msisdn)}@${new URL(env.PUBLIC_PAY_URL).hostname}`,
        metadata: { description: input.description },
        mobile_money: {
          phone: localNumber(input.msisdn),
          provider: PROVIDER[input.network],
        },
        reference: toWire(input.reference),
        // Omari's fee stays with Omari's account, the shop's wallet bears
        // Paystack's own, and the rest is paid out to it. What is paid to
        // Omari itself names no subaccount.
        ...(own || !input.payeeCode.startsWith("ACCT_")
          ? {}
          : {
              bearer: "subaccount",
              subaccount: input.payeeCode,
              transaction_charge: Number(input.platformFeeMinor),
            }),
      });
      const charge = zCharge.safeParse(answer.data);
      if (answer.status && charge.success) return nextOf(charge.data);
      // A reference it already has means it did take the charge.
      if (/duplicate/i.test(answer.message ?? ""))
        return { providerReference: null, status: "unknown" };
      return answer.status
        ? { providerReference: null, status: "unknown" }
        : { providerReference: null, status: "refused" };
    },

    async checkCredential() {
      const answer = await call("GET", "/balance");
      if (!answer.status)
        throw new AppError("PAYMENT_KEYS_REFUSED", answer.message);
      const held = z
        .array(z.object({ currency: z.string() }))
        .safeParse(answer.data);
      if (held.success && !held.data.some(({ currency }) => currency === "GHS"))
        throw new AppError("PAYMENT_ACCOUNT_NOT_CEDIS");
    },

    async createPayee(input) {
      const answer = await call("POST", "/subaccount", {
        account_number: localNumber(input.msisdn),
        business_name: input.businessName,
        // Each payment says its own fee, so the standing share is nothing.
        percentage_charge: 0,
        settlement_bank: BANK[input.network],
      });
      const made = z
        .object({ subaccount_code: z.string().startsWith("ACCT_") })
        .safeParse(answer.data);
      if (!answer.status || !made.success)
        throw new Error(`paystack made no subaccount: ${answer.message ?? ""}`);
      return { payeeCode: made.data.subaccount_code };
    },

    async fetchStatus(reference): Promise<StatusResult> {
      const answer = await call(
        "GET",
        `/transaction/verify/${toWire(reference)}`,
      );
      if (!answer.status) {
        if (answer.http === 401) throw new Error("paystack refused the key");
        return { status: "not_found" };
      }
      const charge = zCharge.parse(answer.data);
      const state = standing(charge, Date.now());
      if (state === "failed")
        return { code: charge.status.toUpperCase(), status: "failed" };
      if (state === "pending") return { status: "pending" };
      if (charge.amount === undefined || charge.currency !== "GHS")
        throw new Error("paystack confirmed no amount in cedis");
      return {
        amountMinor: BigInt(charge.amount),
        feeMinor: feeOf(charge),
        providerReference: referenceOf(charge),
        status: "succeeded",
      };
    },

    key: "paystack",

    async *listSettlements(range, payees) {
      for (const payeeCode of payees) {
        const whose = payeeCode.startsWith("ACCT_") ? payeeCode : "none";
        for await (const row of pages(
          `/settlement?subaccount=${whose}&${days(range)}`,
        )) {
          const paid = zSettlement.safeParse(row);
          // Only money that has gone out: the rest is read once it has.
          if (!paid.success || paid.data.status !== "success") continue;
          const references: string[] = [];
          for await (const one of pages(
            `/settlement/${String(paid.data.id)}/transactions`,
          )) {
            const charge = zCharge.safeParse(one);
            if (charge.success)
              references.push(fromWire(charge.data.reference));
          }
          yield {
            amountMinor: BigInt(
              paid.data.effective_amount ?? paid.data.total_amount ?? 0,
            ),
            at: new Date(paid.data.settlement_date ?? range.to),
            id: `ps_${String(paid.data.id)}`,
            payeeCode,
            references,
          };
        }
      }
    },

    async *listTransactions(range) {
      for await (const row of pages(`/transaction?${days(range)}`)) {
        const charge = zCharge.safeParse(row);
        if (!charge.success || charge.data.amount === undefined) continue;
        const transaction: ProviderTransaction = {
          amountMinor: BigInt(charge.data.amount),
          at: new Date(charge.data.paid_at ?? charge.data.created_at ?? 0),
          feeMinor: feeOf(charge.data),
          payeeCode: charge.data.subaccount?.subaccount_code ?? "",
          providerReference: referenceOf(charge.data),
          reference: fromWire(charge.data.reference),
          status: standing(charge.data, range.to.getTime()),
        };
        yield transaction;
      }
    },

    parseEvent(rawBody) {
      let body: unknown;
      try {
        body = JSON.parse(rawBody.toString("utf8"));
      } catch {
        return null;
      }
      const read = zEvent.safeParse(body);
      if (!read.success) return null;
      const { data, event } = read.data;
      return {
        amountMinor: BigInt(data.amount),
        currency: data.currency,
        eventId: `${event}:${String(data.id)}`,
        feeMinor: feeOf(data),
        kind: event,
        providerReference: String(data.id),
        reference: fromWire(data.reference),
      };
    },

    async refund(input) {
      const answer = await call("POST", "/refund", {
        amount: Number(input.amountMinor),
        merchant_note: input.reason.slice(0, 200),
        transaction: toWire(input.chargeReference),
      });
      const made = z.object({ id: z.number() }).safeParse(answer.data);
      return {
        providerReference: made.success ? String(made.data.id) : null,
        status: answer.status ? "accepted" : "refused",
      };
    },

    async resolveWallet(input) {
      const answer = await call(
        "GET",
        `/bank/resolve?account_number=${localNumber(input.msisdn)}&bank_code=${BANK[input.network]}`,
      );
      const held = z
        .object({ account_name: z.string().min(1) })
        .safeParse(answer.data);
      return { accountName: held.success ? held.data.account_name : null };
    },

    async submitCode(reference, code) {
      const answer = await call("POST", "/charge/submit_otp", {
        otp: code,
        reference: toWire(reference),
      });
      const charge = zCharge.safeParse(answer.data);
      if (charge.success) return nextOf(charge.data);
      // A code it would not take can be typed again.
      return { providerReference: null, status: "code" };
    },

    verifyEvent(rawBody, headers) {
      const given = Buffer.from(headers["x-paystack-signature"] ?? "", "hex");
      const ours = createHmac("sha512", secretKey).update(rawBody).digest();
      return given.length === ours.length && timingSafeEqual(given, ours);
    },
  };
}

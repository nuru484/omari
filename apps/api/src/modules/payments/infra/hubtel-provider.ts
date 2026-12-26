import { AppError, Money, type PayerNetwork } from "@omari/core";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import type { CollectionProvider, StatusResult } from "../domain/provider";

import { ask, type Fetcher, fromWire, toWire } from "./wire";

/*
 * Hubtel's Direct Receive Money (design 8.1), with a business's own keys.
 * Hubtel's documentation is closed to automated readers, so this follows
 * its open-source client (github.com/scynett/Scynett.Hubtel.Payments).
 *
 * It signs nothing it sends, so what it sends is never proof: a payment
 * counts only once its status service says so. That service answers only
 * the servers Hubtel was told of.
 *
 * VERIFY on a real Hubtel account before real money moves.
 */

const PAY = "https://rmp.hubtel.com/merchantaccount/merchants";
const STATUS = "https://api-txnstatus.hubtel.com/transactions";
/** A prompt not approved in this long is not going to be. */
const UNPAID_AFTER_MS = 15 * 60_000;

const CHANNEL: Record<PayerNetwork, string> = {
  AT: "tigo-gh",
  MTN: "mtn-gh",
  TELECEL: "vodafone-gh",
};

const zAmount = z.union([z.number(), z.string()]);
/** Cedis as Hubtel writes them, 12.5 or "12.50", in pesewas; null for anything else. */
function minor(amount: null | number | string | undefined): bigint | null {
  if (amount === null || amount === undefined) return null;
  const text = String(amount);
  return /^\d+(\.\d{1,2})?0*$/.test(text)
    ? Money.parse(Number(text).toFixed(2))
    : null;
}

const zData = z.object({
  Amount: zAmount.nullish(),
  Charges: zAmount.nullish(),
  ClientReference: z.string().nullish(),
  TransactionId: z.string().nullish(),
});
const zAnswer = z.object({
  Data: zData.nullish(),
  Message: z.string().nullish(),
  ResponseCode: z.string(),
});

/** Hubtel's status service writes its names in either case. */
const lower = (value: unknown): unknown =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [
          key.toLowerCase(),
          lower(inner),
        ]),
      )
    : value;
const zStatus = z.object({
  data: z
    .object({
      amount: zAmount.nullish(),
      charges: zAmount.nullish(),
      currencycode: z.string().nullish(),
      date: z.string().nullish(),
      status: z.string().nullish(),
      transactionid: z.string().nullish(),
    })
    .nullish(),
  responsecode: z.string().nullish(),
});

export function hubtelProvider(
  keys: { clientId: string; clientSecret: string; merchantAccount: string },
  fetcher: Fetcher = fetch,
): CollectionProvider {
  const headers = {
    Accept: "application/json",
    Authorization: `Basic ${Buffer.from(`${keys.clientId}:${keys.clientSecret}`).toString("base64")}`,
  };
  const statusOf = (wire: string) =>
    ask(
      fetcher,
      `${STATUS}/${keys.merchantAccount}/status?clientReference=${wire}`,
      { headers, method: "GET" },
    );
  const never = () => Promise.reject(new Error("not with Hubtel"));

  return {
    async charge(input) {
      const answer = await ask(
        fetcher,
        `${PAY}/${keys.merchantAccount}/receive/mobilemoney`,
        {
          body: JSON.stringify({
            Amount: Number(input.amountMinor) / 100,
            Channel: CHANNEL[input.network],
            ClientReference: toWire(input.reference),
            CustomerEmail: "",
            CustomerMsisdn: input.msisdn.replace(/^\+/, ""),
            CustomerName: "Customer",
            Description: input.description,
            PrimaryCallbackUrl: input.notifyUrl,
          }),
          headers: { ...headers, "Content-Type": "application/json" },
          method: "POST",
        },
      );
      const read = zAnswer.safeParse(answer.body);
      const providerReference = read.data?.Data?.TransactionId ?? null;
      // The prompt is on its way (0001), or it was paid at once (0000),
      // which its status service is asked to confirm like any other.
      if (["0000", "0001"].includes(read.data?.ResponseCode ?? ""))
        return { providerReference, status: "pending" };
      // Keys or details it would not take: nothing was sent to anybody.
      if (
        [400, 401, 403].includes(answer.status) ||
        /^[24]\d{3}$/.test(read.data?.ResponseCode ?? "")
      )
        return { providerReference, status: "refused" };
      return { providerReference, status: "unknown" };
    },

    async checkCredential() {
      const answer = await statusOf(randomUUID().replaceAll("-", "")).catch(
        () => null,
      );
      if (answer?.status === 401) throw new AppError("PAYMENT_KEYS_REFUSED");
      // It must answer this server, or no payment could ever be confirmed.
      if (!answer || answer.status === 403 || answer.body === null)
        throw new AppError("PAYMENT_SERVER_NOT_ALLOWED");
    },

    createPayee: never,

    async fetchStatus(reference): Promise<StatusResult> {
      const answer = await statusOf(toWire(reference));
      const read = zStatus.safeParse(lower(answer.body));
      if (answer.status === 404) return { status: "not_found" };
      if (answer.status !== 200 || !read.success)
        throw new Error(`hubtel status answered ${String(answer.status)}`);
      const { data } = read.data;
      if (!data?.status) return { status: "not_found" };
      const state = data.status.toLowerCase();
      if (state === "paid") {
        const amountMinor = minor(data.amount);
        if (amountMinor === null || (data.currencycode ?? "GHS") !== "GHS")
          throw new Error("hubtel confirmed no amount in cedis");
        return {
          amountMinor,
          feeMinor: minor(data.charges),
          providerReference: data.transactionid ?? null,
          status: "succeeded",
        };
      }
      if (state === "refunded") return { code: "REFUNDED", status: "failed" };
      const since = Date.parse(data.date ?? "");
      return Number.isFinite(since) && Date.now() - since > UNPAID_AFTER_MS
        ? { code: "NOT_APPROVED", status: "failed" }
        : { status: "pending" };
    },

    key: "hubtel",
    // eslint-disable-next-line require-yield, @typescript-eslint/require-await -- it offers no such list
    async *listSettlements() {
      return;
    },
    // eslint-disable-next-line require-yield, @typescript-eslint/require-await -- it offers no such list
    async *listTransactions() {
      return;
    },

    parseEvent(rawBody) {
      let body: unknown;
      try {
        body = JSON.parse(rawBody.toString("utf8"));
      } catch {
        return null;
      }
      const read = zAnswer.safeParse(body);
      const data = read.data?.Data;
      if (!read.success || !data?.ClientReference) return null;
      const { ResponseCode } = read.data;
      if (ResponseCode === "0001") return null;
      return {
        amountMinor: minor(data.Amount) ?? 0n,
        currency: "GHS",
        eventId: `${data.TransactionId ?? data.ClientReference}:${ResponseCode}`,
        feeMinor: minor(data.Charges),
        kind: ResponseCode === "0000" ? "charge.success" : "charge.failed",
        providerReference: data.TransactionId ?? null,
        reference: fromWire(data.ClientReference),
      };
    },

    unsigned: true,
    // The address it was given is the only thing it proves.
    verifyEvent: () => true,
  };
}

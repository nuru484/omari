import { newId, type PayerNetwork, zMoney } from "@omari/core";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { env } from "../../../platform/config";
import { logger } from "../../../platform/logging";

/*
 * The provider for local work and tests (design 8.1): it moves no money. It
 * answers a charge the way a real one does, then confirms by posting a
 * signed event to the webhook route, so everything after the provider call
 * runs exactly as it will against a real provider.
 *
 * ponytail: one provider, used directly. The CollectionProvider port, and a
 * script for every section 9 scenario, arrive with the real adapter (4.2).
 */
export const PROVIDER = "memory";

export interface Charge {
  /** Pesewas. */
  amount: bigint;
  msisdn: string;
  network: PayerNetwork;
  reference: string;
}

export const zMemoryEvent = z.object({
  amount: zMoney,
  currency: z.literal("GHS"),
  id: z.string().min(1).max(120),
  kind: z.enum(["charge.success", "charge.failed"]),
  reference: z.string().min(1).max(60),
});
export type MemoryEvent = z.output<typeof zMemoryEvent>;

const hmac = (secret: string, body: Buffer | string) =>
  createHmac("sha512", secret).update(body).digest();

/** The signature header for a body: HMAC-SHA512 in hex. */
export const sign = (secret: string, body: string): string =>
  hmac(secret, body).toString("hex");

/** An event as the provider sends it: the exact body, and its signature. */
export function signedEvent(
  secret: string,
  event: {
    amount: bigint;
    id?: string;
    kind: MemoryEvent["kind"];
    reference: string;
  },
): { body: string; signature: string } {
  const body = JSON.stringify({
    amount: event.amount.toString(),
    currency: "GHS",
    id: event.id ?? newId(),
    kind: event.kind,
    reference: event.reference,
  });
  return { body, signature: sign(secret, body) };
}

/** Whether the provider signed these bytes. Compared in constant time. */
export function isSigned(
  secret: string,
  rawBody: Buffer,
  signature: string | undefined,
): boolean {
  const given = Buffer.from(signature ?? "", "hex");
  const expected = hmac(secret, rawBody);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Makes the payee a wallet's payouts go to (design 7.12): one a wallet,
 * never edited. This provider keeps nothing, so the code is all there is.
 * A wallet ending 03 scripts a provider that does not answer.
 */
export function createPayee(input: {
  businessName: string;
  msisdn: string;
  network: PayerNetwork;
}): Promise<{ payeeCode: string }> {
  if (input.msisdn.endsWith("03"))
    return Promise.reject(new Error("memory provider timed out"));
  return Promise.resolve({
    payeeCode: `mem_payee_${newId().replaceAll("-", "")}`,
  });
}

/**
 * The name a network holds for a wallet, where it gives one. Scripted by
 * the number: ending 03 the provider does not answer, 04 the network gives
 * no name.
 */
export function resolveWallet(input: {
  msisdn: string;
  network: PayerNetwork;
}): Promise<{ accountName: null | string }> {
  if (input.msisdn.endsWith("03"))
    return Promise.reject(new Error("memory provider timed out"));
  return Promise.resolve({
    accountName: input.msisdn.endsWith("04")
      ? null
      : `MEMORY WALLET ${input.msisdn.slice(-4)}`,
  });
}

/**
 * Asks the customer's wallet for the money. ACCEPTED means the prompt went
 * out, not that anyone paid. Throws when the provider does not answer.
 *
 * The payer's number scripts the outcome: ending 00 the customer declines,
 * 01 the provider refuses the charge, 02 the provider never answers.
 */
export function charge(
  secret: string,
  input: Charge,
): Promise<"ACCEPTED" | "REFUSED"> {
  const script = input.msisdn.slice(-2);
  if (script === "01") return Promise.resolve("REFUSED");
  if (script === "02")
    return Promise.reject(new Error("memory provider timed out"));
  if (env.MEMORY_PROVIDER_CONFIRM_MS !== undefined)
    setTimeout(() => {
      void send(
        signedEvent(secret, {
          amount: input.amount,
          kind: script === "00" ? "charge.failed" : "charge.success",
          reference: input.reference,
        }),
      );
    }, env.MEMORY_PROVIDER_CONFIRM_MS).unref();
  return Promise.resolve("ACCEPTED");
}

/** Posts an event to this API's own webhook route, as a provider would. */
async function send(event: { body: string; signature: string }) {
  try {
    const response = await fetch(
      `http://127.0.0.1:${String(env.PORT)}/v1/webhooks/${PROVIDER}`,
      {
        body: event.body,
        headers: {
          "Content-Type": "application/json",
          "X-Omari-Signature": event.signature,
        },
        method: "POST",
      },
    );
    if (!response.ok)
      logger.warn({ status: response.status }, "memory provider event refused");
  } catch (error) {
    logger.warn({ err: error }, "memory provider could not send its event");
  }
}

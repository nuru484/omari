import { newId, type PayerNetwork, zMoney } from "@omari/core";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type {
  ChargeInput,
  ChargeResult,
  CollectionProvider,
  DateRange,
  InboundEvent,
  ProviderSettlement,
  ProviderTransaction,
  StatusResult,
} from "../domain/provider";

import { env } from "../../../platform/config";
import { logger } from "../../../platform/logging";

/*
 * The provider for local work and tests (design 8.1): it moves no money. It
 * answers a charge the way a real one does, then confirms by posting a
 * signed event to the webhook route, so everything after the provider call
 * runs exactly as it will against a real provider.
 *
 * The last two digits of the payer's number script what happens, so every
 * payment scenario of design section 9 can be played:
 *
 *   00  the customer declines: a failed event follows
 *   01  the provider refuses the charge at once
 *   02  the charge call gets no answer, and the provider never had it
 *       (S4: asked later, it says not found)
 *   05  the charge call gets no answer, but the provider did take it
 *       (S4: asked later, it says pending; the payment can still succeed)
 *   06  it confirms the wrong amount, GHS 10.00 short (S6)
 *   07  the customer does not approve in time: nothing follows by itself,
 *       and a test delivers the success late (S5)
 *   08  the network texts the customer a code first, which is 123456
 *   any other: the customer approves, and a success event follows
 *
 * A wallet ending 03 scripts a provider that does not answer about payees
 * and names; one ending 04 a network that gives no name.
 *
 * It remembers the charges it was sent in this process only, which is what
 * `fetchStatus` and the lists read: asked about one it never saw, it throws,
 * as a provider that cannot be reached would.
 */
export const PROVIDER = "memory";

/** What this provider takes of a payment, as a real one would: 1.95%. */
const FEE_BASIS_POINTS = 195n;
const feeOf = (amountMinor: bigint) =>
  (amountMinor * FEE_BASIS_POINTS + 5000n) / 10_000n;

export const zMemoryEvent = z.object({
  amount: zMoney,
  currency: z.literal("GHS"),
  /** Left out by events stored before fees were sent. */
  fee: zMoney.optional(),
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
    fee: feeOf(event.amount).toString(),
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

interface Held {
  amountMinor: bigint;
  at: Date;
  payeeCode: string;
  platformFeeMinor: bigint;
  reference: string;
  /** lost: the charge call got no answer and the provider never had it. */
  state: "failed" | "lost" | "pending" | "succeeded";
}

// What this process was asked to charge, and what it "paid out".
const charges = new Map<string, Held>();
const settlements: ProviderSettlement[] = [];
const refunds = new Set<string>();
/** What happens once a charge's code comes back right. */
const codes = new Map<string, () => void>();

/** Whether this provider was asked for a refund under a reference, for tests. */
export const refundSent = (reference: string): boolean =>
  refunds.has(reference);

/** The charge this provider holds under a reference, for tests that play its part. */
export const heldCharge = (reference: string): Held | undefined =>
  charges.get(reference);

/**
 * Plays the provider confirming or failing a charge it holds: its own
 * record changes, and the signed event a real provider would send is
 * returned for the test to deliver, late, twice or not at all.
 */
export function settleCharge(
  secret: string,
  reference: string,
  outcome: "failed" | "succeeded",
  amountMinor?: bigint,
): { body: string; signature: string } {
  const held = charges.get(reference);
  if (!held) throw new Error(`memory provider holds no charge ${reference}`);
  held.state = outcome;
  return signedEvent(secret, {
    amount: amountMinor ?? held.amountMinor,
    kind: outcome === "succeeded" ? "charge.success" : "charge.failed",
    reference,
  });
}

/**
 * Plays the provider paying a payee out for some of its charges: what
 * `listSettlements` then reports. `amountMinor` lets a test pay out less
 * than was due (S14).
 */
export function recordSettlement(input: {
  amountMinor: bigint;
  payeeCode: string;
  references: string[];
}): ProviderSettlement {
  const settlement = { ...input, at: new Date(), id: `mem_set_${newId()}` };
  settlements.push(settlement);
  return settlement;
}

/** Posts an event to this API's own webhook route, as a provider would. */
async function send(url: string, event: { body: string; signature: string }) {
  try {
    const response = await fetch(url, {
      body: event.body,
      headers: {
        "Content-Type": "application/json",
        "X-Omari-Signature": event.signature,
      },
      method: "POST",
    });
    if (!response.ok)
      logger.warn({ status: response.status }, "memory provider event refused");
  } catch (error) {
    logger.warn({ err: error }, "memory provider could not send its event");
  }
}

const within = (at: Date, range: DateRange) =>
  at >= range.from && at <= range.to;

/** The memory provider, signing its events with `secret`. */
export function memoryProvider(secret: string): CollectionProvider {
  return {
    charge(input: ChargeInput): Promise<ChargeResult> {
      const script = input.msisdn.slice(-2);
      if (script === "01")
        return Promise.resolve({ providerReference: null, status: "refused" });
      const held: Held = {
        amountMinor: input.amountMinor,
        at: new Date(),
        payeeCode: input.payeeCode,
        platformFeeMinor: input.platformFeeMinor,
        reference: input.reference,
        state: script === "02" ? "lost" : "pending",
      };
      charges.set(input.reference, held);
      if (script === "02" || script === "05")
        return Promise.resolve({ providerReference: null, status: "unknown" });
      // Locally the customer "decides" after a moment; a test plays the
      // customer itself with `settleCharge`.
      const decide = () => {
        if (env.MEMORY_PROVIDER_CONFIRM_MS === undefined || script === "07")
          return;
        setTimeout(() => {
          void send(
            input.notifyUrl,
            settleCharge(
              secret,
              input.reference,
              script === "00" ? "failed" : "succeeded",
              script === "06" ? input.amountMinor - 1000n : undefined,
            ),
          );
        }, env.MEMORY_PROVIDER_CONFIRM_MS).unref();
      };
      if (script === "08") {
        codes.set(input.reference, decide);
        return Promise.resolve({
          providerReference: `mem_${input.reference}`,
          status: "code",
        });
      }
      decide();
      return Promise.resolve({
        nextStep: "Approve the payment on your phone.",
        providerReference: `mem_${input.reference}`,
        status: "pending",
      });
    },

    createPayee(input) {
      if (input.msisdn.endsWith("03"))
        return Promise.reject(new Error("memory provider timed out"));
      return Promise.resolve({
        payeeCode: `mem_payee_${newId().replaceAll("-", "")}`,
      });
    },

    fetchStatus(reference): Promise<StatusResult> {
      const held = charges.get(reference);
      if (!held)
        return Promise.reject(
          new Error("memory provider was not sent that charge in this process"),
        );
      if (held.state === "lost")
        return Promise.resolve({ status: "not_found" });
      if (held.state === "pending")
        return Promise.resolve({ status: "pending" });
      if (held.state === "failed")
        return Promise.resolve({ code: "DECLINED", status: "failed" });
      return Promise.resolve({
        amountMinor: held.amountMinor,
        feeMinor: feeOf(held.amountMinor),
        providerReference: `mem_${reference}`,
        status: "succeeded",
      });
    },

    ephemeral: true,

    key: PROVIDER,

    // eslint-disable-next-line @typescript-eslint/require-await -- nothing to wait for in memory
    async *listSettlements(range) {
      for (const settlement of settlements)
        if (within(settlement.at, range)) yield settlement;
    },

    // eslint-disable-next-line @typescript-eslint/require-await -- nothing to wait for in memory
    async *listTransactions(range) {
      for (const held of charges.values())
        if (held.state !== "lost" && within(held.at, range)) {
          const transaction: ProviderTransaction = {
            amountMinor: held.amountMinor,
            at: held.at,
            feeMinor:
              held.state === "succeeded" ? feeOf(held.amountMinor) : null,
            payeeCode: held.payeeCode,
            providerReference: `mem_${held.reference}`,
            reference: held.reference,
            status: held.state,
          };
          yield transaction;
        }
    },

    parseEvent(rawBody): InboundEvent | null {
      let body: unknown;
      try {
        body = JSON.parse(rawBody.toString("utf8"));
      } catch {
        return null;
      }
      const event = zMemoryEvent.safeParse(body);
      if (!event.success) return null;
      return {
        amountMinor: event.data.amount,
        currency: event.data.currency,
        eventId: event.data.id,
        feeMinor: event.data.fee ?? null,
        kind: event.data.kind,
        providerReference: `mem_${event.data.reference}`,
        reference: event.data.reference,
      };
    },

    refund(input) {
      const held = charges.get(input.chargeReference);
      // Only money it took can go back, and no more than it took.
      if (held?.state !== "succeeded" || input.amountMinor > held.amountMinor)
        return Promise.resolve({ providerReference: null, status: "refused" });
      refunds.add(input.reference);
      return Promise.resolve({
        providerReference: `mem_${input.reference}`,
        status: "accepted",
      });
    },

    resolveWallet(input: { msisdn: string; network: PayerNetwork }) {
      if (input.msisdn.endsWith("03"))
        return Promise.reject(new Error("memory provider timed out"));
      return Promise.resolve({
        accountName: input.msisdn.endsWith("04")
          ? null
          : `MEMORY WALLET ${input.msisdn.slice(-4)}`,
      });
    },

    submitCode(reference, code) {
      const decide = codes.get(reference);
      if (!decide)
        return Promise.resolve({ providerReference: null, status: "refused" });
      if (code !== "123456")
        return Promise.resolve({ providerReference: null, status: "code" });
      codes.delete(reference);
      decide();
      return Promise.resolve({
        providerReference: `mem_${reference}`,
        status: "pending",
      });
    },

    verifyEvent: (rawBody, headers) =>
      isSigned(secret, rawBody, headers["x-omari-signature"]),
  };
}

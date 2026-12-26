import { SMS_MAX_SEGMENTS, type SmsBalance, smsStats } from "@omari/core";

/*
 * The SMS gateways (design 7.20), carried over from Docavra, which the
 * owner also owns: one port, an adapter each for Frog (Wigal), Arkesel and Hubtel,
 * a failover over two of them, and gateways that send nothing for
 * development and tests. A caller sees one of two failures: the message
 * itself is wrong and no provider would take it, or the provider failed
 * and another might not.
 *
 * VERIFY on the client's accounts: the Hubtel adapter follows its published
 * send call and has not sent from this codebase.
 */

export type GatewayErrorCode = "INVALID_MESSAGE" | "PROVIDER_FAILED";
export class GatewayError extends Error {
  readonly code: GatewayErrorCode;
  readonly provider: string;

  constructor(
    provider: string,
    code: GatewayErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "GatewayError";
    this.code = code;
    this.provider = provider;
  }
}

export interface ArkeselSmsGatewayOptions {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly fetch?: FetchLike;
  readonly senderId: string;
}

export interface FailoverSmsGatewayOptions {
  readonly onFailover?: (failure: GatewayError) => void;
  readonly primary: SmsGateway;
  readonly secondary: SmsGateway;
}

export interface FrogSmsGatewayOptions {
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly fetch?: FetchLike;
  readonly senderId: string;
  readonly username: string;
}

export interface NoopSmsGateway extends SmsGateway {
  /** Forgets what has been sent, as a test starts a fresh case. */
  clear(): void;
  readonly sent: readonly SmsMessage[];
}

export interface HubtelSmsGatewayOptions {
  readonly baseUrl?: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly fetch?: FetchLike;
  readonly senderId: string;
}

export interface SmsGateway {
  /**
   * Verifies the provider credential without sending anything. Absent on
   * gateways that have nothing to verify.
   */
  checkCredential?(): Promise<string>;
  /** Reads a sent message's state back by its id, where the provider offers it. */
  fetchStatus?(providerMessageId: string): Promise<SmsStatusReport>;
  readonly name: string;
  /** What the account holds now, where the provider answers it . */
  readBalance?(): Promise<SmsBalance>;
  send(message: SmsMessage): Promise<SmsResult>;
}

export interface SmsMessage {
  readonly body: string;
  /** Where the provider reports this message's delivery, where it takes one per message. */
  readonly callbackUrl?: string;
  /** The sender ID this message goes under, over the gateway's own. */
  readonly senderId?: string;
  readonly to: string;
  /** The body carries letters outside GSM-7 and goes as UCS-2. */
  readonly unicode?: boolean;
}

export interface SmsResult {
  /** Which gateway actually delivered, which matters behind a failover. */
  readonly provider: string;
  readonly providerMessageId: string;
}

/** A provider's word on one message, read back by its id. */
export interface SmsStatusReport {
  readonly outcome: SmsDeliveryOutcome;
  readonly raw: string;
}

type FetchLike = typeof fetch;

// Ghanaian mobile numbers in E.164: the country code and nine digits.
const GHANA_E164 = /^\+233\d{9}$/;
const E164 = /^\+[1-9]\d{6,14}$/;

// Long enough for a slow gateway to answer: one given up on may still have
// sent, and the provider behind it would then send again.
const REQUEST_TIMEOUT_MS = 15_000;
// Both providers register alphanumeric sender ids of 3 to 11 characters.
const SENDER_ID = /^[A-Za-z0-9 ]{3,11}$/;

/** Delivery states Frog posts to the callback URL, mapped to a delivery status. */
export type SmsDeliveryOutcome = "delivered" | "failed" | "pending";

export function assertSenderId(provider: string, senderId: string): void {
  if (!SENDER_ID.test(senderId)) {
    throw new GatewayError(
      provider,
      "INVALID_MESSAGE",
      "Sender id must be 3 to 11 letters, digits or spaces",
    );
  }
}

export const frogDeliveryOutcome = (status: string): SmsDeliveryOutcome => {
  switch (status.toUpperCase()) {
    case "ACCEPTD":
    case "BUSY":
    case "UNKNOWN":
    case "WAITING":
      return "pending";
    case "ANSWERED":
    case "DELIVRD":
      return "delivered";
    default:
      return "failed";
  }
};

/**
 * What an Arkesel delivery report's status means. Its reports name the
 * outcome in words (delivered, submitted, sent, undelivered, failed,
 * rejected, expired), in any case; anything not settled reads as pending.
 */
export const arkeselDeliveryOutcome = (status: string): SmsDeliveryOutcome => {
  switch (status.trim().toLowerCase()) {
    case "delivered":
    case "delivrd":
      return "delivered";
    case "expired":
    case "failed":
    case "rejected":
    case "undelivered":
      return "failed";
    default:
      return "pending";
  }
};

export function assertSmsMessage(
  provider: string,
  message: SmsMessage,
  options: { ghanaOnly?: boolean } = {},
): void {
  if (options.ghanaOnly && !GHANA_E164.test(message.to)) {
    throw new GatewayError(
      provider,
      "INVALID_MESSAGE",
      "Recipient must be a Ghanaian number in E.164 form (+233XXXXXXXXX)",
    );
  }
  if (!E164.test(message.to)) {
    throw new GatewayError(
      provider,
      "INVALID_MESSAGE",
      "Recipient must be a number in E.164 form",
    );
  }
  if (message.body.trim() === "") {
    throw new GatewayError(
      provider,
      "INVALID_MESSAGE",
      "Message body is empty",
    );
  }
  if (smsStats(message.body).segments > SMS_MAX_SEGMENTS) {
    throw new GatewayError(
      provider,
      "INVALID_MESSAGE",
      `Message body must fit ${String(SMS_MAX_SEGMENTS)} text messages`,
    );
  }
}

// A developer's machine: every message is written to the log instead of
// sent, as the mail log provider does, so a build never spends the
// provider's credit; setting a real provider turns sending on. It refuses
// the messages a real provider would.
export function createLogSmsGateway(options: {
  readonly log: (entry: { body: string; to: string }) => void;
}): SmsGateway {
  let counter = 0;
  return {
    name: "log",
    async send(message: SmsMessage): Promise<SmsResult> {
      assertSmsMessage("log", message);
      counter += 1;
      options.log({ body: message.body, to: message.to });
      await Promise.resolve();
      return { provider: "log", providerMessageId: `log-${String(counter)}` };
    },
  };
}

// Placeholder for deployments with no provider. Records what would have
// been sent so callers and tests can still assert on it, and refuses the
// same messages a real provider would, so a deployment with no provider
// does not quietly accept what a provider would have thrown out.
export function createNoopSmsGateway(): NoopSmsGateway {
  const sent: SmsMessage[] = [];
  let counter = 0;
  return {
    clear(): void {
      sent.length = 0;
    },
    name: "noop",
    async send(message: SmsMessage): Promise<SmsResult> {
      assertSmsMessage("noop", message);
      sent.push(message);
      counter += 1;
      await Promise.resolve();
      return { provider: "noop", providerMessageId: `noop-${String(counter)}` };
    },
    sent,
  };
}

const readJson = async (response: Response): Promise<unknown> =>
  response.json().catch(() => null);

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};

const asString = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/** A figure a provider gives as a number or as text; undefined when it gives none. */
const asNumber = (value: unknown): number | undefined => {
  const read =
    typeof value === "number" || (typeof value === "string" && value.trim())
      ? Number(value)
      : NaN;
  return Number.isFinite(read) ? read : undefined;
};

const providerRequest = async (
  provider: string,
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
): Promise<{ body: Record<string, unknown>; response: Response }> => {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new GatewayError(
      provider,
      "PROVIDER_FAILED",
      `${provider} request failed`,
      { cause: error },
    );
  }
  return { body: asRecord(await readJson(response)), response };
};

// Arkesel v2: POST /sms/send with the api-key header and
// { sender, message, recipients }. A 200 carries { status: "success", data }
// where data is an object with an id or an array of { id, recipient }; 400 is
// a malformed body, 401 a bad key, 403 an unregistered sender, 422 an invalid
// number or empty message, 429 a rate limit. The balance path
// /clients/balance-details is taken from the published reference; the
// documentation site renders client-side and could not be fetched to
// confirm it, and no live account has exercised it from this codebase.
export function createArkeselSmsGateway(
  options: ArkeselSmsGatewayOptions,
): SmsGateway {
  const name = "arkesel";
  assertSenderId(name, options.senderId);
  const baseUrl = options.baseUrl ?? "https://sms.arkesel.com/api/v2";
  const fetchImpl = options.fetch ?? fetch;
  const headers = {
    "api-key": options.apiKey,
    "Content-Type": "application/json",
  };
  return {
    async checkCredential(): Promise<string> {
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/clients/balance-details`,
        { headers, method: "GET" },
      );
      if (!response.ok || body.status !== "success") {
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Arkesel refused the credential (${asString(body.message) ?? String(response.status)})`,
        );
      }
      const data = asRecord(body.data);
      const balance = data.sms_balance ?? data.balance;
      return typeof balance === "number" || typeof balance === "string"
        ? `Arkesel credential accepted, balance ${String(balance)}`
        : "Arkesel credential accepted";
    },
    async fetchStatus(providerMessageId: string): Promise<SmsStatusReport> {
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/sms/${encodeURIComponent(providerMessageId)}`,
        { headers, method: "GET" },
      );
      if (!response.ok || body.status !== "success")
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Arkesel could not read the message (${asString(body.message) ?? String(response.status)})`,
        );
      const raw = asString(asRecord(body.data).status) ?? "unknown";
      return { outcome: arkeselDeliveryOutcome(raw), raw };
    },
    name,
    async readBalance(): Promise<SmsBalance> {
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/clients/balance-details`,
        { headers, method: "GET" },
      );
      const data = asRecord(body.data);
      const texts = asNumber(data.sms_balance ?? data.balance);
      if (!response.ok || body.status !== "success" || texts === undefined)
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Arkesel did not give its balance (${asString(body.message) ?? String(response.status)})`,
        );
      return { cash: asString(data.main_balance) ?? null, texts };
    },
    async send(message: SmsMessage): Promise<SmsResult> {
      assertSmsMessage(name, message, { ghanaOnly: true });
      const senderId = message.senderId ?? options.senderId;
      assertSenderId(name, senderId);
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/sms/send`,
        {
          body: JSON.stringify({
            ...(message.callbackUrl
              ? { callback_url: message.callbackUrl }
              : {}),
            message: message.body,
            // Arkesel takes the country code without the plus.
            recipients: [message.to.replace(/^\+/, "")],
            sender: senderId,
          }),
          headers,
          method: "POST",
        },
      );
      if (response.status === 422) {
        throw new GatewayError(
          name,
          "INVALID_MESSAGE",
          `Arkesel rejected the message (${asString(body.message) ?? String(response.status)})`,
        );
      }
      if (!response.ok || body.status !== "success") {
        const reason =
          response.status === 401
            ? "invalid API key"
            : response.status === 403
              ? "sender id not registered"
              : response.status === 429
                ? "rate limited"
                : (asString(body.message) ?? String(response.status));
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Arkesel did not accept the message (${reason})`,
        );
      }
      const data = Array.isArray(body.data)
        ? asRecord(body.data[0])
        : asRecord(body.data);
      // It answers "success" even when it drops the number as invalid: the
      // message went only when the recipient came back with an id.
      const providerMessageId = asString(data.id);
      if (!providerMessageId)
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          "Arkesel did not accept the number",
        );
      return { provider: name, providerMessageId };
    },
  };
}

// Tries the primary and falls back on a provider failure. A message the
// primary rejected as invalid is invalid for the secondary too, so that
// error surfaces as is.
export function createFailoverSmsGateway(
  options: FailoverSmsGatewayOptions,
): SmsGateway {
  const name = "failover";
  const { primary, secondary } = options;
  return {
    async checkCredential(): Promise<string> {
      const parts: string[] = [];
      for (const gateway of [primary, secondary]) {
        const detail = gateway.checkCredential
          ? await gateway.checkCredential()
          : "nothing to verify";
        parts.push(`${gateway.name}: ${detail}`);
      }
      return parts.join("; ");
    },
    name,
    async send(message: SmsMessage): Promise<SmsResult> {
      try {
        return await primary.send(message);
      } catch (error) {
        if (
          !(error instanceof GatewayError) ||
          error.code !== "PROVIDER_FAILED"
        ) {
          throw error;
        }
        options.onFailover?.(error);
        try {
          return await secondary.send(message);
        } catch (secondaryError) {
          const detail =
            secondaryError instanceof Error
              ? secondaryError.message
              : String(secondaryError);
          throw new GatewayError(
            name,
            "PROVIDER_FAILED",
            `${primary.name} failed (${error.message}) and ${secondary.name} failed (${detail})`,
            { cause: secondaryError },
          );
        }
      }
    },
  };
}

// Frog (Wigal) v3: POST /sms/send with the API-KEY and USERNAME headers and
// { senderid, destinations: [{ destination, msgid }], message, smstype }.
// A send is accepted when the status reads ACCEPTD; INVALID_REQUEST (400)
// is a bad message, UNAUTHORIZED (401), FORBIDDEN (403) and
// SENDER_ID_NOT_FOUND (404) are account problems, ERROR (500) a provider
// fault. Delivery reports arrive at the callback URL configured in the Frog
// account; the balance endpoint proves the credential without sending.
export function createFrogSmsGateway(
  options: FrogSmsGatewayOptions,
): SmsGateway {
  const name = "frog";
  assertSenderId(name, options.senderId);
  const baseUrl = options.baseUrl ?? "https://frogapi.wigal.com.gh/api/v3";
  const fetchImpl = options.fetch ?? fetch;
  const headers = {
    "API-KEY": options.apiKey,
    "Content-Type": "application/json",
    USERNAME: options.username,
  };
  return {
    async checkCredential(): Promise<string> {
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/balance`,
        { headers, method: "GET" },
      );
      if (!response.ok || body.status !== "SUCCESS") {
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Frog refused the credential (${asString(body.status) ?? String(response.status)})`,
        );
      }
      const bundles = asRecord(asRecord(body.data).bundles);
      const sms = bundles.SMS;
      return typeof sms === "number"
        ? `Frog credential accepted, ${String(sms)} SMS in bundle`
        : "Frog credential accepted";
    },
    // The status read follows Frog's v3 reference (GET /sms/status/{msgid},
    // answering { status: "SUCCESS", data: { status } } with the same words
    // its delivery callback carries); no live account has exercised it from
    // this codebase.
    async fetchStatus(providerMessageId: string): Promise<SmsStatusReport> {
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/sms/status/${encodeURIComponent(providerMessageId)}`,
        { headers, method: "GET" },
      );
      if (!response.ok || body.status !== "SUCCESS")
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Frog could not read the message (${asString(body.message) ?? String(response.status)})`,
        );
      const data = Array.isArray(body.data)
        ? asRecord(body.data[0])
        : asRecord(body.data);
      const raw = asString(data.status) ?? "UNKNOWN";
      return { outcome: frogDeliveryOutcome(raw), raw };
    },
    name,
    async readBalance(): Promise<SmsBalance> {
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/balance`,
        { headers, method: "GET" },
      );
      const data = asRecord(body.data);
      const texts = asNumber(asRecord(data.bundles).SMS);
      const cash = asNumber(data.paidcashbalance) ?? asNumber(data.cashbalance);
      if (
        !response.ok ||
        body.status !== "SUCCESS" ||
        (texts === undefined && cash === undefined)
      )
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Frog did not give its balance (${asString(body.status) ?? String(response.status)})`,
        );
      return {
        cash: cash === undefined ? null : `GHS ${cash.toFixed(2)}`,
        texts: texts ?? null,
      };
    },
    async send(message: SmsMessage): Promise<SmsResult> {
      assertSmsMessage(name, message, { ghanaOnly: true });
      const senderId = message.senderId ?? options.senderId;
      assertSenderId(name, senderId);
      const providerMessageId = `MSG_${String(Date.now())}_${Math.random().toString(36).slice(2, 8)}`;
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/sms/send`,
        {
          body: JSON.stringify({
            destinations: [
              { destination: message.to, msgid: providerMessageId },
            ],
            message: message.body,
            senderid: senderId,
            smstype: "text",
          }),
          headers,
          method: "POST",
        },
      );
      const status = asString(body.status) ?? String(response.status);
      if (response.status === 400 || status === "INVALID_REQUEST") {
        throw new GatewayError(
          name,
          "INVALID_MESSAGE",
          `Frog rejected the message (${asString(body.message) ?? status})`,
        );
      }
      if (!response.ok || status !== "ACCEPTD") {
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Frog did not accept the message (${status}${asString(body.message) ? `: ${asString(body.message) ?? ""}` : ""})`,
        );
      }
      return { provider: name, providerMessageId };
    },
  };
}

// Hubtel: POST /v1/messages/send with the client id and secret as Basic
// auth and { From, To, Content, RegisteredDelivery }. It answers with a
// MessageId and a Status, 0 when it took the message, in either letter
// case. Hubtel publishes no call for the account's balance, so none is
// offered here: its own dashboard shows it.
export function createHubtelSmsGateway(
  options: HubtelSmsGatewayOptions,
): SmsGateway {
  const name = "hubtel";
  assertSenderId(name, options.senderId);
  const baseUrl = options.baseUrl ?? "https://smsc.hubtel.com/v1";
  const fetchImpl = options.fetch ?? fetch;
  const headers = {
    Authorization: `Basic ${Buffer.from(`${options.clientId}:${options.clientSecret}`).toString("base64")}`,
    "Content-Type": "application/json",
  };
  return {
    name,
    async send(message: SmsMessage): Promise<SmsResult> {
      assertSmsMessage(name, message, { ghanaOnly: true });
      const senderId = message.senderId ?? options.senderId;
      assertSenderId(name, senderId);
      const { body, response } = await providerRequest(
        name,
        fetchImpl,
        `${baseUrl}/messages/send`,
        {
          body: JSON.stringify({
            Content: message.body,
            From: senderId,
            RegisteredDelivery: true,
            To: message.to.replace(/^\+/, ""),
          }),
          headers,
          method: "POST",
        },
      );
      const status = asNumber(body.status ?? body.Status);
      const providerMessageId = asString(body.messageId ?? body.MessageId);
      if (!response.ok || status !== 0 || !providerMessageId) {
        const reason =
          response.status === 401 || response.status === 403
            ? "the client id or secret is wrong"
            : (asString(body.statusDescription) ??
              asString(body.message ?? body.Message) ??
              `status ${String(status ?? response.status)}`);
        throw new GatewayError(
          name,
          "PROVIDER_FAILED",
          `Hubtel did not accept the message (${reason})`,
        );
      }
      return { provider: name, providerMessageId };
    },
  };
}

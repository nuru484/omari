import {
  type SmsCredentials,
  type SmsProviderName,
  type SmsRoute,
  zSmsRoute,
} from "@omari/core";

import { env } from "./config";
import { alert } from "./logging";
import { storedValue } from "./settings";
import {
  createArkeselSmsGateway,
  createFailoverSmsGateway,
  createFrogSmsGateway,
  createHubtelSmsGateway,
  createLogSmsGateway,
  type SmsGateway,
  type SmsResult,
} from "./sms-gateway";

export interface Sms {
  /** Where the provider reports this message's delivery, where it takes one a message. */
  callbackUrl?: string;
  /** The sender name it goes under, where a business has its own approved. */
  senderId?: string;
  text: string;
  to: string;
}

/** What the test suite "sent", newest last. Empty everywhere else. */
export const sentSms: Sms[] = [];

/** The gateway a set of keys opens: Omari's own, or a business's. */
export function gatewayFor(keys: SmsCredentials, senderId: string): SmsGateway {
  switch (keys.provider) {
    case "arkesel":
      return createArkeselSmsGateway({ apiKey: keys.apiKey, senderId });
    case "frog":
      return createFrogSmsGateway({
        apiKey: keys.apiKey,
        senderId,
        username: keys.username,
      });
    case "hubtel":
      return createHubtelSmsGateway({
        clientId: keys.clientId,
        clientSecret: keys.clientSecret,
        senderId,
      });
  }
}

/** Omari's own keys at a provider; null while they are not set. */
function platformKeys(provider: SmsProviderName): null | SmsCredentials {
  const {
    ARKESEL_API_KEY,
    FROG_API_KEY,
    FROG_USERNAME,
    HUBTEL_SMS_CLIENT_ID,
    HUBTEL_SMS_CLIENT_SECRET,
  } = env;
  switch (provider) {
    case "arkesel":
      return ARKESEL_API_KEY ? { apiKey: ARKESEL_API_KEY, provider } : null;
    case "frog":
      return FROG_API_KEY && FROG_USERNAME
        ? { apiKey: FROG_API_KEY, provider, username: FROG_USERNAME }
        : null;
    case "hubtel":
      return HUBTEL_SMS_CLIENT_ID && HUBTEL_SMS_CLIENT_SECRET
        ? {
            clientId: HUBTEL_SMS_CLIENT_ID,
            clientSecret: HUBTEL_SMS_CLIENT_SECRET,
            provider,
          }
        : null;
  }
}

/** Omari's own account at a provider, or null where its keys are not set. */
export function platformGateway(provider: SmsProviderName): null | SmsGateway {
  const keys = platformKeys(provider);
  return keys && gatewayFor(keys, env.SMS_SENDER_ID);
}

/** Where the console's choice of provider is kept, among the settings. */
export const SMS_ROUTE_KEY = "sms.route";

/**
 * Which provider Omari sends through, and which stands behind it: what the
 * console chose while its keys are set, or else what the environment names.
 * Null where messages are only written to the log.
 */
export async function smsRoute(): Promise<null | SmsRoute> {
  if (env.SMS_PROVIDER === "log") return null;
  const chosen = zSmsRoute.safeParse(await storedValue(SMS_ROUTE_KEY));
  if (chosen.success && platformKeys(chosen.data.primary)) {
    const { backup, primary } = chosen.data;
    return { backup: backup && platformKeys(backup) ? backup : null, primary };
  }
  return env.SMS_PROVIDER === "failover"
    ? { backup: "arkesel", primary: "frog" }
    : { backup: null, primary: env.SMS_PROVIDER };
}

// A developer's machine: the message is written to the terminal and nothing
// is sent, so a build never spends a provider's credit.
const logGateway = createLogSmsGateway({
  log: ({ body, to }) => {
    process.stdout.write(`[sms to ${to}] ${body}\n`);
  },
});

async function platformSender(): Promise<SmsGateway> {
  const route = await smsRoute();
  const primary = route && platformGateway(route.primary);
  if (!primary) return logGateway;
  const secondary = route.backup && platformGateway(route.backup);
  return secondary
    ? createFailoverSmsGateway({
        onFailover: (failure) => {
          alert("sms provider failed over", { reason: failure.message });
        },
        primary,
        secondary,
      })
    : primary;
}

let replaced: SmsGateway | undefined;
/** Tests put their own gateway in place of every provider. */
export function useSmsGateway(next: SmsGateway | undefined): void {
  replaced = next;
}

/** The gateway a business's own keys open. */
export const ownGateway = (keys: SmsCredentials, senderId: string) =>
  replaced ?? gatewayFor(keys, senderId);

const asMessage = (message: Sms) => ({
  body: message.text,
  ...(message.callbackUrl ? { callbackUrl: message.callbackUrl } : {}),
  ...(message.senderId ? { senderId: message.senderId } : {}),
  to: message.to,
});

/**
 * Sends one text message, through the gateway given or Omari's own, and
 * says which provider took it and under what id. Never called inside a
 * database transaction. Under test nothing leaves: messages are collected
 * for the suite to read.
 */
export async function deliverSms(
  message: Sms,
  through?: SmsGateway,
): Promise<SmsResult> {
  if (env.NODE_ENV === "test" && replaced === undefined) {
    sentSms.push(message);
    return {
      provider: "test",
      providerMessageId: `test-${String(sentSms.length)}`,
    };
  }
  const gateway = through ?? replaced ?? (await platformSender());
  return gateway.send(asMessage(message));
}

/** Sends one of Omari's own messages: a sign-in code, an invitation, a notice. */
export async function sendSms(message: Sms): Promise<void> {
  await deliverSms(message);
}

import { env } from "./config";
import { alert } from "./logging";
import {
  createArkeselSmsGateway,
  createFailoverSmsGateway,
  createFrogSmsGateway,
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

/** The provider the environment names (design 7.20). */
function configured(): SmsGateway {
  const frog = () =>
    createFrogSmsGateway({
      apiKey: env.FROG_API_KEY ?? "",
      senderId: env.SMS_SENDER_ID,
      username: env.FROG_USERNAME ?? "",
    });
  const arkesel = () =>
    createArkeselSmsGateway({
      apiKey: env.ARKESEL_API_KEY ?? "",
      senderId: env.SMS_SENDER_ID,
    });
  switch (env.SMS_PROVIDER) {
    case "arkesel":
      return arkesel();
    case "failover":
      return createFailoverSmsGateway({
        onFailover: (failure) => {
          alert("sms provider failed over", { reason: failure.message });
        },
        primary: frog(),
        secondary: arkesel(),
      });
    case "frog":
      return frog();
    case "log":
      // A developer's machine: the message is written to the terminal and
      // nothing is sent, so a build never spends a provider's credit.
      return createLogSmsGateway({
        log: ({ body, to }) => {
          process.stdout.write(`[sms to ${to}] ${body}\n`);
        },
      });
  }
}

let gateway: SmsGateway | undefined;
/** The gateway in use, made once. Tests put their own in its place. */
export const smsGateway = (): SmsGateway => (gateway ??= configured());
export function useSmsGateway(next: SmsGateway | undefined): void {
  gateway = next;
}

/**
 * Sends one text message through the gateway and says which provider took
 * it and under what id. Never called inside a database transaction. Under
 * test nothing leaves: messages are collected for the suite to read.
 */
export async function deliverSms(message: Sms): Promise<SmsResult> {
  if (env.NODE_ENV === "test" && gateway === undefined) {
    sentSms.push(message);
    return {
      provider: "test",
      providerMessageId: `test-${String(sentSms.length)}`,
    };
  }
  return smsGateway().send({
    body: message.text,
    ...(message.callbackUrl ? { callbackUrl: message.callbackUrl } : {}),
    ...(message.senderId ? { senderId: message.senderId } : {}),
    to: message.to,
  });
}

/** Sends one of Omari's own messages: a sign-in code, an invitation, a notice. */
export async function sendSms(message: Sms): Promise<void> {
  await deliverSms(message);
}

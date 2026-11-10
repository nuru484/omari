import { env } from "./config";

export interface Sms {
  text: string;
  to: string;
}

/** What the test suite "sent", newest last. Empty everywhere else. */
export const sentSms: Sms[] = [];

/**
 * Sends one text message. Never called inside a database transaction.
 *
 * ponytail: there is no SMS provider yet. Tests collect messages, local
 * development prints them to the terminal, production refuses. Providers,
 * failover and delivery reports arrive with the SMS foundation (build plan 6.4).
 */
export function sendSms(message: Sms): Promise<void> {
  if (env.NODE_ENV === "test") sentSms.push(message);
  else if (env.NODE_ENV === "development")
    process.stdout.write(`[sms to ${message.to}] ${message.text}\n`);
  else throw new Error("No SMS provider is configured");
  return Promise.resolve();
}

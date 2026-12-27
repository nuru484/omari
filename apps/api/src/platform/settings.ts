import { z } from "zod";

import { appDb } from "./db";

/**
 * What the client may change without a release (design 6.1), each with the
 * default that holds until someone does, the bounds a value must stay in,
 * and the sentence the console shows beside it. A setting is added here
 * with the first code that reads it.
 */
export const SETTINGS = {
  "credit.link_days": {
    default: 7,
    description:
      "Days a link for paying what a customer owes can start a payment.",
    max: 60,
    min: 1,
  },
  "invitation.days_open": {
    default: 7,
    description: "How many days a staff invitation stays open.",
    max: 30,
    min: 1,
  },
  "limits.open_writes_per_minute.address": {
    default: 120,
    description:
      "Requests one internet address may send in a minute to sign-in, its codes and the payment pages. Many phones can share one address on a mobile network: raise it if honest people are being stopped.",
    max: 100_000,
    min: 20,
  },
  "limits.requests_per_minute.session": {
    default: 600,
    description:
      "Requests one signed-in phone or browser may send in a minute. A phone at a busy counter sends a few dozen.",
    max: 100_000,
    min: 60,
  },
  "otp.sends_per_hour.address": {
    default: 30,
    description:
      "Text-message codes one internet address may ask for in an hour.",
    max: 500,
    min: 5,
  },
  "otp.sends_per_hour.client": {
    default: 10,
    description:
      "Text-message codes one phone or browser may ask for in an hour.",
    max: 100,
    min: 3,
  },
  "otp.sends_per_hour.number": {
    default: 5,
    description: "Text-message codes sent to one phone number in an hour.",
    max: 20,
    min: 3,
  },
  "sms.cost_per_part_pesewas": {
    default: 0,
    description:
      "What one part of a text message costs Omari at the SMS provider, in pesewas, for the margin on the Revenue page. 0 until it is known.",
    max: 1000,
    min: 0,
  },
  "sms.sender_name_fee_ghs": {
    default: 0,
    description:
      "What a business pays, once, to ask for its own sender name, in cedis. A name that is refused can be asked for again without paying. 0 makes it free.",
    max: 100_000,
    min: 0,
  },
  "sms.own_account_fee_ghs": {
    default: 0,
    description:
      "What a business pays, once, to send through its own account at an SMS provider, in cedis. 0 makes it free.",
    max: 100_000,
    min: 0,
  },
  "sms.campaign_daily": {
    default: 10_000,
    description:
      "Customers one business may send messages to in a day, across all its messages.",
    max: 1_000_000,
    min: 10,
  },
  "sms.campaign_recipients": {
    default: 5_000,
    description: "Customers one message to customers may go to.",
    max: 100_000,
    min: 10,
  },
  "pay.provider_paused": {
    default: 0,
    description:
      "1 pauses every new mobile money payment, for a provider outage; cash and credit keep working. 0 lets them through.",
    max: 1,
    min: 0,
  },
  "pay.new_business_own_account": {
    default: 0,
    description:
      "1 has new businesses take mobile money only through their own Paystack or Hubtel account; 0 starts them on Omari's.",
    max: 1,
    min: 0,
  },
  "pay.prompts_per_10_minutes.address": {
    default: 10,
    description:
      "Payment prompts one internet address may start in 10 minutes, across every shop.",
    max: 5000,
    min: 3,
  },
  "pay.prompts_per_10_minutes.number": {
    default: 3,
    description:
      "Payment prompts sent to one mobile money number in 10 minutes, across every shop.",
    max: 1000,
    min: 1,
  },
  "pay.prompts_per_10_minutes.sale": {
    default: 5,
    description: "Payment tries on one sale in 10 minutes.",
    max: 100,
    min: 2,
  },
  "pay.prompts_per_10_minutes.shop_code": {
    default: 30,
    description:
      "Payments customers may start from one branch's own QR in 10 minutes.",
    max: 5000,
    min: 5,
  },
  "pay.shop_code_max_cedis": {
    default: 2000,
    description:
      "The most, in cedis, a customer may pay in one go from a shop's own QR.",
    max: 100_000,
    min: 10,
  },
  "ussd.charge_delay_seconds": {
    default: 5,
    description:
      "Seconds between a USSD session ending and its payment prompt being sent.",
    max: 60,
    min: 0,
  },
  "ussd.wrong_codes_per_hour": {
    default: 10,
    description:
      "Wrong shop or sale codes one number may type on USSD in an hour.",
    max: 1000,
    min: 3,
  },
  "recon.settlement_due_days": {
    default: 2,
    description:
      "Days after a payment is confirmed by which its payout should have arrived.",
    max: 30,
    min: 1,
  },
  "recon.unresolved_hours": {
    default: 24,
    description:
      "Hours a payment may stay unanswered before a person is asked to look.",
    max: 720,
    min: 1,
  },
  "recon.window_days": {
    default: 7,
    description:
      "Days of the provider's records each reconciliation run reads again.",
    max: 60,
    min: 1,
  },
  "retention.message_text_months": {
    default: 12,
    description:
      "Months the words of a text message are kept. After that Omari still shows who it went to, when and what it cost, but not what it said.",
    max: 84,
    min: 3,
  },
  "retention.provider_event_years": {
    default: 7,
    description:
      "Years what a payment provider sent Omari is kept as the proof of a payment. Never less than six, for tax.",
    max: 20,
    min: 6,
  },
  "retention.ussd_days": {
    default: 90,
    description:
      "Days a USSD session is kept. The sale and the payment it led to are kept with the rest.",
    max: 730,
    min: 30,
  },
  "sale.digital_expiry_minutes": {
    default: 15,
    description:
      "Minutes a sale waits for the customer to start paying by mobile money.",
    max: 60,
    min: 5,
  },
  "sale.digital_hard_cap_minutes": {
    default: 30,
    description:
      "Minutes a sale waits at most, however long a payment has been in progress.",
    max: 120,
    min: 10,
  },
  "sign_in.wrong_passwords.address": {
    default: 30,
    description:
      "Wrong passwords from one internet address in 15 minutes before sign-in pauses for it.",
    max: 500,
    min: 5,
  },
  "sign_in.wrong_passwords.number": {
    default: 5,
    description:
      "Wrong passwords for one phone number in 15 minutes before sign-in pauses for it.",
    max: 20,
    min: 3,
  },
  "subscription.grace_days": {
    default: 7,
    description:
      "Days a business keeps everything after its paid time ends, before mobile money and messages to customers stop.",
    max: 60,
    min: 0,
  },
  "subscription.invoice_days": {
    default: 7,
    description:
      "Days before a business's paid time ends that its next month's invoice is raised and texted to the owner.",
    max: 28,
    min: 1,
  },
  "subscription.trial_days": {
    default: 14,
    description:
      "Days a new business uses Omari free, from the day it signs up, before its first invoice is due.",
    max: 365,
    min: 0,
  },
  "verification.grace_days": {
    default: 3,
    description:
      "Days a new business may trade before it must have sent its verification details. A business that has sent none by then reads its records and changes nothing until it does.",
    max: 90,
    min: 0,
  },
  "verification.unverified_limit_ghs": {
    default: 2000,
    description:
      "The most mobile money, in cedis, a business may take in all before Omari has verified it. Cash and credit sales are not counted.",
    max: 1_000_000,
    min: 0,
  },
  "wallet.cooling_hours": {
    default: 24,
    description:
      "Hours an approved change of payout wallet waits before payments go to the new wallet.",
    max: 168,
    min: 1,
  },
} as const satisfies Record<
  string,
  { default: number; description: string; max: number; min: number }
>;

export type SettingKey = keyof typeof SETTINGS;

export const isSettingKey = (text: string): text is SettingKey =>
  Object.hasOwn(SETTINGS, text);

/** A whole number inside the setting's bounds: a console cannot switch a limit off. */
export const settingSchema = (key: SettingKey) =>
  z.number().int().min(SETTINGS[key].min).max(SETTINGS[key].max);

// One read of the table serves every request for a short while. A change
// made in this process is seen at once; another process sees it within this.
const FRESH_MS = 30_000;
let cached: { at: number; values: Promise<Map<string, unknown>> } | null = null;

/** Forgets what was read, so the next read sees a change just made. */
export function forgetSettings(): void {
  cached = null;
}

// The read itself is what is kept, so requests that arrive together as it
// goes stale wait for one read and do not each make their own.
function stored(): Promise<Map<string, unknown>> {
  if (!cached || Date.now() - cached.at > FRESH_MS) {
    const values = appDb.platformSetting
      .findMany({ take: 500 })
      .then((rows) => new Map(rows.map((row) => [row.key, row.value])));
    const mine = { at: Date.now(), values };
    cached = mine;
    values.catch(() => {
      // A read that failed is not kept.
      if (cached === mine) cached = null;
    });
  }
  return cached.values;
}

/** A stored value that is not a number of `SETTINGS`, as it was written. */
export const storedValue = async (key: string): Promise<unknown> =>
  (await stored()).get(key);

/**
 * A setting's value now: what an operator set, or its default. A stored
 * value that no longer fits its bounds is ignored rather than trusted.
 */
export async function setting(key: SettingKey): Promise<number> {
  const parsed = settingSchema(key).safeParse((await stored()).get(key));
  return parsed.success ? parsed.data : SETTINGS[key].default;
}

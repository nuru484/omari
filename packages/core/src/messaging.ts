import { z } from "zod";

import { zId, zMoney } from "./schemas";

/*
 * Messages a business sends its customers (design 7.20): the name they
 * come from, and later what is sent and to whom.
 */

/**
 * A sender name as the networks allow it: 3 to 11 letters, digits or
 * spaces, and not only digits, which would read as a phone number.
 */
export const zSenderName = z
  .string()
  .transform((text) => text.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .regex(/^[A-Za-z0-9 ]{3,11}$/, "3 to 11 letters, digits or spaces")
      .refine((name) => !/^[0-9 ]+$/.test(name), "Not only digits"),
  );

export const zSenderIdRequest = z.strictObject({ name: zSenderName });

export const SENDER_ID_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "REJECTED",
  "RETIRED",
] as const;
export type SenderIdStatus = (typeof SENDER_ID_STATUSES)[number];

/** Something bought from Omari that is waiting to be paid. */
export interface OpenCharge {
  /** Pesewas. */
  amount: string;
  /** Where it is paid: Omari's payment page. */
  payPath: string;
}

/** The name a business's messages come from, and what it has asked for. */
export interface SenderIdView {
  /** What asking costs now, in pesewas; "0" when it is free. */
  fee: string;
  /** The business's own approved name; null while it uses the shared one. */
  inUse: null | string;
  /** The latest name it asked for that is not the one in use: waiting, or refused. */
  request: null | {
    at: string;
    name: string;
    /** Why it was refused. */
    reason: null | string;
    status: "REJECTED" | "REQUESTED";
  };
  /** Omari's shared name, which messages carry until the business has its own. */
  shared: string;
  /** A name asked for that is waiting to be paid for. */
  unpaid: null | ({ name: string } & OpenCharge);
}

/** The SMS providers Omari can send through, for itself or for a business. */
export const SMS_PROVIDERS = ["arkesel", "frog", "hubtel"] as const;
export type SmsProviderName = (typeof SMS_PROVIDERS)[number];
export const SMS_PROVIDER_WORDS: Record<SmsProviderName, string> = {
  arkesel: "Arkesel",
  frog: "Frog (Wigal)",
  hubtel: "Hubtel",
};

const zKey = z.string().trim().min(4).max(200);

/** A provider's keys, as its own dashboard gives them. */
export const zSmsCredentials = z.discriminatedUnion("provider", [
  z.strictObject({ apiKey: zKey, provider: z.literal("arkesel") }),
  z.strictObject({
    apiKey: zKey,
    provider: z.literal("frog"),
    username: z.string().trim().min(1).max(100),
  }),
  z.strictObject({
    clientId: zKey,
    clientSecret: zKey,
    provider: z.literal("hubtel"),
  }),
]);
export type SmsCredentials = z.output<typeof zSmsCredentials>;

/** A business's own account at a provider, as it is entered. */
export const zOwnSmsInput = z.strictObject({
  credentials: zSmsCredentials,
  /** The sender name registered with that provider. */
  senderName: zSenderName,
});
export type OwnSmsInput = z.output<typeof zOwnSmsInput>;

export const zOwnSmsSwitch = z.strictObject({ enabled: z.boolean() });

/** What an SMS account holds, as its provider says it. */
export interface SmsBalance {
  /** Messages left; null where the provider answers only in money, or not at all. */
  texts: null | number;
  /** Money left, in the provider's own words. */
  cash: null | string;
}

/** Sending through the business's own account at a provider. */
export interface OwnSmsView {
  account: null | {
    /** Null when the provider does not answer it. */
    balance: null | SmsBalance;
    enabled: boolean;
    /** The key's last characters. */
    keyHint: string;
    /** Why the balance could not be read. */
    problem: null | string;
    provider: SmsProviderName;
    senderName: string;
  };
  /** What opening it costs now, in pesewas; "0" when it is free. */
  fee: string;
  /** Whether the business may add an account: paid for, or free. */
  open: boolean;
  unpaid: null | OpenCharge;
}

/** Which provider Omari's messages go through first, and which stands behind it. */
export const zSmsRoute = z
  .strictObject({
    backup: z.enum(SMS_PROVIDERS).nullable(),
    primary: z.enum(SMS_PROVIDERS),
  })
  .refine((route) => route.backup !== route.primary, {
    message: "Choose a different one to stand behind it",
    path: ["backup"],
  });
export type SmsRoute = z.output<typeof zSmsRoute>;

/** One of Omari's own accounts at a provider, for the console. */
export interface SmsAccountRow {
  balance: null | SmsBalance;
  /** Whether its keys are set on the server. */
  configured: boolean;
  problem: null | string;
  provider: SmsProviderName;
  role: "BACKUP" | "PRIMARY" | null;
  /** Texts it carried for Omari this month. */
  sent: number;
}

/** What one business did with texts in a month. */
export interface SmsUsageRow {
  /** Texts its plan gave it this month, and what is left of them. */
  allowance: number;
  allowanceLeft: number;
  /** All it can still send: the plan's and what it bought. */
  balance: number;
  bought: number;
  businessId: string;
  businessName: string;
  /** Pesewas it paid for texts, sender names and its own account. */
  paid: string;
  plan: null | string;
  /** The provider of its own account, while that is on. */
  own: null | SmsProviderName;
  /** Texts sent through its own account: none of Omari's credits. */
  ownSent: number;
  senderName: null | string;
  /** Texts it used of Omari's. */
  used: number;
}

export interface SmsOverview {
  accounts: SmsAccountRow[];
  /** The first of the month the figures are for, "2026-12". */
  month: string;
  /** Messages are only written to the log on this server. */
  logOnly: boolean;
  totals: {
    bought: number;
    /** What every business together can still send. */
    outstanding: number;
    paid: string;
    ownSent: number;
    used: number;
  };
}

export interface SmsUsagePage {
  page: number;
  rows: SmsUsageRow[];
  total: number;
}

/** A sender name waiting for a person at Omari. */
export interface SenderIdQueueRow {
  businessId: string;
  businessName: string;
  id: string;
  /** The name the business uses now, if it has its own. */
  inUse: null | string;
  name: string;
  requestedAt: string;
}

/** Approve, once the name is registered with the providers; or refuse, saying why. */
export const zSenderIdDecision = z
  .strictObject({
    approve: z.boolean(),
    reason: z.string().trim().max(300).nullable().default(null),
  })
  .refine(
    (decision) => decision.approve || (decision.reason ?? "").length >= 3,
    {
      message: "Say why it is refused",
      path: ["reason"],
    },
  );
export type SenderIdDecision = z.infer<typeof zSenderIdDecision>;

/*
 * SMS credits (design 7.21). One credit sends one part of one message.
 * They are bought on the web, by mobile money, or given by Omari; a
 * campaign sets its estimate aside when it starts. Credits are not money:
 * they are never paid out, and never moved to another business.
 */

export const SMS_CREDIT_ENTRY_TYPES = [
  "PURCHASE",
  "GRANT",
  "HOLD",
  "RELEASE",
  "CONSUME",
  "REFUND",
  "EXPIRE",
] as const;
export type SmsCreditEntryType = (typeof SMS_CREDIT_ENTRY_TYPES)[number];

const CREDIT_WORDS: Record<SmsCreditEntryType, string> = {
  CONSUME: "Used by a message",
  EXPIRE: "Not used in its month",
  GRANT: "Given by Omari",
  HOLD: "Set aside for a message to customers",
  PURCHASE: "Bought",
  REFUND: "Given back: the message was not sent",
  RELEASE: "No longer set aside",
};
export const smsCreditWord = (type: SmsCreditEntryType): string =>
  CREDIT_WORDS[type];

/** What an entry did with its credits, after the count: "50 used". */
export const smsCreditMoved = (type: SmsCreditEntryType): string =>
  type === "CONSUME"
    ? "used"
    : type === "EXPIRE"
      ? "ended"
      : type === "HOLD"
        ? "set aside"
        : type === "RELEASE"
          ? "freed"
          : "added";

/** One line of a business's SMS credit ledger. */
export interface SmsCreditEntryView {
  at: string;
  /** What the business could still use once this was written: owned, less set aside. */
  availableAfter: string;
  credits: string;
  id: string;
  note: null | string;
  type: SmsCreditEntryType;
}

/** A bundle of credits Omari sells. Price in pesewas. */
export interface SmsPackView {
  credits: number;
  id: string;
  name: string;
  price: string;
}

/** The texts a business's plan gives it each month, and what is left of this month's. */
export interface SmsMonthView {
  allowance: number;
  left: number;
  /** The day the next month's arrive and what is left of these ends. */
  renewsOn: string;
}

/** "312 of 500 texts left this month". */
export const smsMonthWord = (month: SmsMonthView): string =>
  `${month.left.toLocaleString("en-GH")} of ${month.allowance.toLocaleString("en-GH")} ${month.allowance === 1 ? "text" : "texts"} left this month`;

/** A business's SMS credits: what it can use, what is set aside, and the latest entries. */
export interface SmsCreditsView {
  /** What can be used now: owned, less what is set aside. */
  available: string;
  /** Newest first, 50 at a time. */
  entries: SmsCreditEntryView[];
  /** Set aside for messages to customers that are under way. */
  held: string;
  /** What its plan gives each month; null when the plan includes none. */
  month: null | SmsMonthView;
  next: null | string;
  /** What can be bought. */
  packs: SmsPackView[];
}

/** Buying a pack. `id` is made by the browser, so pressing twice buys once. */
export const zSmsCreditPurchase = z.strictObject({ id: zId, packId: zId });

/** A purchase, from the moment it is asked for to the moment it is paid. */
export interface SmsPurchaseView {
  /** Pesewas. */
  amount: string;
  credits: number;
  id: string;
  number: string;
  /** Where it is paid: Omari's payment page. */
  payPath: string;
  state: "CANCELLED" | "EXPIRED" | "OPEN" | "PAID";
}

/** A pack as the console sets it. */
export const zSmsPackInput = z.strictObject({
  active: z.boolean(),
  credits: z.number().int().min(1).max(1_000_000),
  name: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(2).max(60)),
  position: z.number().int().min(0).max(1000),
  price: zMoney.refine((n) => n > 0n, "Must be more than nothing"),
});
export type SmsPackInput = z.infer<typeof zSmsPackInput>;

/** A pack as the console lists it: the ones no longer sold too. */
export interface SmsPackRow extends SmsPackView {
  active: boolean;
  position: number;
}

/**
 * How many texts a month one business has, whatever its plan says; null
 * goes back to the plan's number. It counts at once.
 */
export const zSmsAllowanceChange = z.strictObject({
  allowance: z.number().int().min(0).max(1_000_000).nullable(),
  reason: z.string().trim().min(3).max(300),
});

/** A person at Omari gives a business credits, saying why. */
export const zSmsCreditGrant = z.strictObject({
  credits: z.number().int().min(1).max(1_000_000),
  reason: z.string().trim().min(3).max(300),
});

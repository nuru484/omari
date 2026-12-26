import { z } from "zod";

/*
 * Whose account at a payment provider takes a business's mobile money
 * (owner, 26 December 2026). Omari chooses for each business: its own
 * account, which pays the shop's wallet, or the shop's own account at
 * Paystack or Hubtel, whose keys the shop adds itself.
 */

export const PAYMENT_PROVIDERS = ["paystack", "hubtel"] as const;
export type PaymentProviderName = (typeof PAYMENT_PROVIDERS)[number];
export const PAYMENT_PROVIDER_WORDS: Record<PaymentProviderName, string> = {
  hubtel: "Hubtel",
  paystack: "Paystack",
};

/**
 * OMARI: through Omari's account. ASKED: the same, until the shop has added
 * its own, which it has been asked for. OWN: only the shop's own; with none
 * yet, it takes no mobile money.
 */
export const COLLECTION_MODES = ["OMARI", "ASKED", "OWN"] as const;
export type CollectionMode = (typeof COLLECTION_MODES)[number];
export const COLLECTION_WORDS: Record<CollectionMode, string> = {
  ASKED: "Asked to add their own",
  OMARI: "Omari's account",
  OWN: "Their own only",
};

const zKey = (least: number) =>
  z
    .string()
    .trim()
    .min(least)
    .max(200)
    .regex(/^[\x21-\x7e]+$/, "Copy the key again: it has a space in it");

export const zPaymentCredentials = z.discriminatedUnion("provider", [
  z.strictObject({
    provider: z.literal("paystack"),
    secretKey: zKey(20).regex(
      /^sk_(test|live)_/,
      "It starts with sk_live_ or sk_test_",
    ),
  }),
  z.strictObject({
    clientId: zKey(4),
    clientSecret: zKey(8),
    /** The number Hubtel calls the merchant account, or POS Sales ID. */
    merchantAccount: z
      .string()
      .trim()
      .regex(/^\d{4,12}$/, "It is digits only, such as 2017254"),
    provider: z.literal("hubtel"),
  }),
]);
export type PaymentCredentials = z.output<typeof zPaymentCredentials>;

export const zPaymentProvider = z.enum(PAYMENT_PROVIDERS);

/** One account of a business's own, as its owner sees it. The keys are never shown again. */
export interface OwnPaymentAccountView {
  addedAt: string;
  inUse: boolean;
  /** The last four characters of its secret. */
  keyHint: string;
  /** False for a provider's test keys, which move no money. */
  live: boolean;
  provider: PaymentProviderName;
  /** Where the provider can tell Omari of a payment at once; Hubtel is told with each payment. */
  webhookUrl: null | string;
}

export interface CollectionView {
  accounts: OwnPaymentAccountView[];
  mode: CollectionMode;
  /** This server's address, for a provider that must be told which to answer. */
  serverAddress: null | string;
}

/** A business's place on the console's list. */
export interface CollectionRow {
  accounts: { inUse: boolean; live: boolean; provider: PaymentProviderName }[];
  businessId: string;
  businessName: string;
  mode: CollectionMode;
}

export const zCollectionFilter = z.strictObject({
  after: z.uuid().optional(),
  mode: z.enum(COLLECTION_MODES).optional(),
  search: z.string().trim().max(120).optional(),
});
export const zSetCollection = z.strictObject({
  mode: z.enum(COLLECTION_MODES),
  reason: z.string().trim().min(5).max(500),
});

/** The code a network texted a customer, to let a payment go on. */
export const zPayCode = z.strictObject({
  code: z
    .string()
    .transform((text) => text.replace(/\s/g, ""))
    .pipe(z.string().regex(/^[0-9A-Za-z]{4,10}$/)),
});

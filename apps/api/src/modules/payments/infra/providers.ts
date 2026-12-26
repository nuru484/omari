import {
  AppError,
  type PaymentCredentials,
  zPaymentCredentials,
} from "@omari/core";

import type { CollectionProvider, ProviderKey } from "../domain/provider";

import { env } from "../../../platform/config";
import { type Tx, withTenant } from "../../../platform/db";
import { openField } from "../../../platform/field-crypto";
import { hubtelProvider } from "./hubtel-provider";
import { memoryProvider } from "./memory-provider";
import { paystackProvider } from "./paystack-provider";

/*
 * The providers this build can speak to. Use cases ask here for the port
 * and never import an adapter, so a provider is added in this file alone.
 *
 * There are two ways to one. Omari's own account takes payments for shops
 * and pays their wallets: Paystack where its key is set, else the memory
 * provider for local work. A shop's own account, at Paystack or Hubtel,
 * is opened with the shop's own keys.
 */

/** The provider Omari's new accounts and attempts are made with. */
export const defaultProvider = (): ProviderKey =>
  env.PAYSTACK_SECRET_KEY ? "paystack" : "memory";

/** Omari's own account at a provider, by its key, as a webhook route or an attempt names it. */
export function providerByKey(key: string): CollectionProvider | null {
  if (key === "paystack" && env.PAYSTACK_SECRET_KEY)
    return paystackProvider(env.PAYSTACK_SECRET_KEY);
  if (key === "memory" && env.MEMORY_PROVIDER_SECRET)
    return memoryProvider(env.MEMORY_PROVIDER_SECRET);
  return null;
}

/** Omari's provider for new charges and payees. Throws when none is set up. */
export function collectionProvider(): CollectionProvider {
  const provider = providerByKey(defaultProvider());
  if (!provider) throw new AppError("PROVIDER_UNAVAILABLE", "no provider set");
  return provider;
}

/** A provider spoken to with a shop's own keys. */
export const ownProvider = (keys: PaymentCredentials): CollectionProvider =>
  keys.provider === "paystack"
    ? paystackProvider(keys.secretKey, { own: true })
    : hubtelProvider(keys);

/** A shop's own account, opened; null when it has none in use, or none at `provider`. */
export async function ownAccountOf(
  tx: Tx,
  businessId: string,
  provider?: string,
): Promise<{ provider: CollectionProvider; webhookToken: string } | null> {
  const row = await tx.ownPaymentAccount.findFirst({
    select: { credentialsEnc: true, webhookToken: true },
    where: { businessId, ...(provider ? { provider } : { inUse: true }) },
  });
  return (
    row && {
      provider: ownProvider(
        zPaymentCredentials.parse(
          JSON.parse(openField(row.credentialsEnc, businessId)),
        ),
      ),
      webhookToken: row.webhookToken,
    }
  );
}

/** Whoever took a payment, to ask about it: the account is the one it was made with. */
export const providerOf = async (attempt: {
  businessId: string;
  ownAccount: boolean;
  provider: string;
}): Promise<CollectionProvider | null> =>
  attempt.ownAccount
    ? withTenant(
        attempt.businessId,
        async (tx) =>
          (await ownAccountOf(tx, attempt.businessId, attempt.provider))
            ?.provider ?? null,
      )
    : providerByKey(attempt.provider);

const hooks = () =>
  `${env.PUBLIC_API_URL ?? `http://127.0.0.1:${String(env.PORT)}`}/v1/webhooks`;

/** Where a provider sends the events of Omari's own account. */
export const notifyUrl = (provider: ProviderKey): string =>
  `${hooks()}/${provider}`;

/** Where one sends those of a shop's own. */
export const ownNotifyUrl = (webhookToken: string): string =>
  `${hooks()}/pay/${webhookToken}`;

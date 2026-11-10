import { AppError } from "@omari/core";

import type { CollectionProvider, ProviderKey } from "../domain/provider";

import { env } from "../../../platform/config";
import { memoryProvider } from "./memory-provider";

/*
 * The providers this build can speak to. Use cases ask here for the port
 * and never import an adapter, so a provider is added in this file alone.
 *
 * ponytail: one provider. The real adapter joins once the client's
 * sandbox answers the questions of design 8.2 (build plan 0.2, 4.2).
 */

/**
 * The provider new accounts and attempts are made with. Naming it needs no
 * provider to be reachable: an account can wait for its payee.
 */
export const DEFAULT_PROVIDER: ProviderKey = "memory";

/** The provider known by a key, as a webhook route names it, or null. */
export function providerByKey(key: string): CollectionProvider | null {
  if (key !== DEFAULT_PROVIDER || !env.MEMORY_PROVIDER_SECRET) return null;
  return memoryProvider(env.MEMORY_PROVIDER_SECRET);
}

/** The provider new charges and payees go to. Throws when none is set up. */
export function collectionProvider(): CollectionProvider {
  const provider = providerByKey(DEFAULT_PROVIDER);
  if (!provider) throw new AppError("PROVIDER_UNAVAILABLE", "no provider set");
  return provider;
}

/** Where a provider sends its events for this API. */
export const notifyUrl = (provider: ProviderKey): string =>
  `${env.PUBLIC_API_URL ?? `http://127.0.0.1:${String(env.PORT)}`}/v1/webhooks/${provider}`;

import type { UssdGateway } from "../domain/gateway";

import { env } from "../../../platform/config";
import { memoryGateway } from "./memory-gateway";

/*
 * The gateways this build can speak to.
 *
 * ponytail: the memory gateway alone, and only where no real money moves.
 * The real adapter joins once the gateway is chosen and its callback
 * format is known (design 8.2 items 19 to 21, build plan 4.7).
 */
export function gatewayByKey(key: string): null | UssdGateway {
  if (key !== "memory" || !env.MEMORY_PROVIDER_SECRET) return null;
  return memoryGateway(env.MEMORY_PROVIDER_SECRET);
}

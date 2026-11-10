import type { SaleReceiptView } from "@omari/core";

import { isPayToken } from "./pay-api";

const API = (process.env.API_INTERNAL_URL ?? "http://localhost:4000").replace(
  /\/+$/,
  "",
);

/** The receipt a token opens, or null when it opens nothing. */
export async function readReceipt(
  token: string,
): Promise<null | SaleReceiptView> {
  if (!isPayToken(token)) return null;
  const response = await fetch(`${API}/v1/receipts/${token}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`receipt failed: ${String(response.status)}`);
  return (await response.json()) as SaleReceiptView;
}

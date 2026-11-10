import { type ErrorCode, isErrorCode, type PayView } from "@omari/core";

const API = (process.env.API_INTERNAL_URL ?? "http://localhost:4000").replace(
  /\/+$/,
  "",
);

// 128 bits in base62. Anything else never reaches the API.
export const isPayToken = (token: string) => /^[0-9A-Za-z]{22}$/.test(token);

/** What the page shows for a token, or null when the token opens nothing. */
export async function readPay(token: string): Promise<PayView | null> {
  if (!isPayToken(token)) return null;
  const response = await fetch(`${API}/v1/pay/${token}`, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`pay view failed: ${String(response.status)}`);
  return (await response.json()) as PayView;
}

/** Starts a payment. Returns the API's refusal code, or null when it began. */
export async function startPay(
  token: string,
  payer: { msisdn: string; network: string },
): Promise<ErrorCode | null> {
  const response = await fetch(`${API}/v1/pay/${token}/attempts`, {
    body: JSON.stringify(payer),
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  if (response.ok) return null;
  const { code } = (await response.json().catch(() => ({}))) as {
    code?: unknown;
  };
  return isErrorCode(code) ? code : "INTERNAL";
}

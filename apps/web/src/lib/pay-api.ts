import {
  type ErrorCode,
  isErrorCode,
  type PayView,
  type PublicInvoice,
  type PublicStatement,
  type SaleReceiptView,
  type ShopBasketLine,
  type ShopBasketView,
  type ShopPayView,
  type StatementDocument,
  type StopView,
  zShopBasket,
} from "@omari/core";

import { humanHeaders } from "./human";
import { API, vouch } from "./upstream";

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

/** The invoice or quote a token opens, or null when it opens nothing. */
export async function readInvoice(
  token: string,
): Promise<null | PublicInvoice> {
  if (!isPayToken(token)) return null;
  const response = await fetch(`${API}/v1/invoices/${token}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`invoice failed: ${String(response.status)}`);
  return (await response.json()) as PublicInvoice;
}

/** Where what is left on it is paid, or null when it cannot be paid now. */
export async function payInvoicePath(
  request: Request,
  token: string,
): Promise<null | string> {
  if (!isPayToken(token)) return null;
  const response = await fetch(`${API}/v1/invoices/${token}/pay`, {
    cache: "no-store",
    headers: vouch(request.headers),
    method: "POST",
  });
  if (!response.ok) return null;
  return ((await response.json()) as { payPath: string }).payPath;
}

/** What a statement's number confirms, or null when it is nobody's. */
export async function checkStatement(
  request: Request,
  number: string,
): Promise<null | PublicStatement> {
  const response = await fetch(`${API}/v1/statements/${number}`, {
    cache: "no-store",
    headers: vouch(request.headers),
  });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`statement check failed: ${String(response.status)}`);
  return (await response.json()) as PublicStatement;
}

/**
 * What a statement is drawn from, for whoever holds the link to it: "ended"
 * once the link has, "changed" when its records have been altered since.
 */
export async function readStatement(
  token: string,
): Promise<"changed" | "ended" | StatementDocument> {
  if (!/^[\w.-]{1,600}$/.test(token)) return "ended";
  const response = await fetch(`${API}/v1/statement-files/${token}`, {
    cache: "no-store",
  });
  if (response.status === 409) return "changed";
  if (response.status === 404) return "ended";
  if (!response.ok)
    throw new Error(`statement failed: ${String(response.status)}`);
  return (await response.json()) as StatementDocument;
}

/** A picture the API keeps, or nothing when there is none or it does not come. */
export async function readPicture(
  path: null | string,
): Promise<Uint8Array | undefined> {
  if (!path) return undefined;
  const response = await fetch(`${API}/v1${path}`).catch(() => null);
  return response?.ok
    ? new Uint8Array(await response.arrayBuffer())
    : undefined;
}

/** Starts a payment. Returns the API's refusal code, or null when it began. */
export async function startPay(
  request: Request,
  token: string,
  /** Cloudflare's word that a person is there; empty when none was asked for. */
  human: string,
  payer: { msisdn: string; network?: string; optIn: boolean },
): Promise<ErrorCode | null> {
  const response = await fetch(`${API}/v1/pay/${token}/attempts`, {
    body: JSON.stringify(payer),
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...vouch(request.headers),
      ...humanHeaders(human),
    },
    method: "POST",
  });
  if (response.ok) return null;
  const { code } = (await response.json().catch(() => ({}))) as {
    code?: unknown;
  };
  return isErrorCode(code) ? code : "INTERNAL";
}

/** Sends the code a customer was texted. Returns the API's refusal code, or null when it was taken. */
export async function sendPayCode(
  request: Request,
  token: string,
  code: string,
): Promise<ErrorCode | null> {
  const response = await fetch(`${API}/v1/pay/${token}/code`, {
    body: JSON.stringify({ code }),
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...vouch(request.headers) },
    method: "POST",
  });
  if (response.ok) return null;
  const { code: why } = (await response.json().catch(() => ({}))) as {
    code?: unknown;
  };
  return isErrorCode(why) ? why : "INTERNAL";
}

/** What a shop's own QR page shows, or null when the code opens nothing. */
export async function readShop(token: string): Promise<null | ShopPayView> {
  if (!isPayToken(token)) return null;
  const response = await fetch(`${API}/v1/shop/${token}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`shop view failed: ${String(response.status)}`);
  return (await response.json()) as ShopPayView;
}

/** What was picked, as the form carries it: "unit id:how many", once for each. */
export function readPicked(values: readonly string[]): null | ShopBasketLine[] {
  const read = zShopBasket.safeParse(
    values.map((value) => {
      const [unitId, count] = value.split(":");
      return { count: Number(count), unitId };
    }),
  );
  return read.success ? read.data : null;
}

/** What the things picked come to now, or the API's refusal code. */
export async function priceBasket(
  request: Request,
  token: string,
  items: readonly ShopBasketLine[],
): Promise<{ refused: ErrorCode } | ShopBasketView> {
  const response = await fetch(`${API}/v1/shop/${token}/basket`, {
    body: JSON.stringify({ items }),
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...vouch(request.headers) },
    method: "POST",
  });
  if (response.ok) return (await response.json()) as ShopBasketView;
  const { code } = (await response.json().catch(() => ({}))) as {
    code?: unknown;
  };
  return { refused: isErrorCode(code) ? code : "INTERNAL" };
}

/**
 * Starts a payment of a typed amount, in pesewas, to a shop. Returns the
 * pay token of the sale it made, or the API's refusal code.
 */
export async function payShop(
  request: Request,
  token: string,
  human: string,
  body: {
    amount: string;
    items?: readonly ShopBasketLine[];
    msisdn: string;
    optIn: boolean;
  },
): Promise<{ payToken: string } | { refused: ErrorCode }> {
  const response = await fetch(`${API}/v1/shop/${token}/payments`, {
    body: JSON.stringify(body),
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...vouch(request.headers),
      ...humanHeaders(human),
    },
    method: "POST",
  });
  const answer = (await response.json().catch(() => ({}))) as {
    code?: unknown;
    payToken?: unknown;
  };
  if (response.ok && typeof answer.payToken === "string")
    return { payToken: answer.payToken };
  return { refused: isErrorCode(answer.code) ? answer.code : "INTERNAL" };
}

/** What a customer's stop link opens, or null when the token is nobody's. */
export async function readStop(token: string): Promise<null | StopView> {
  if (!isPayToken(token)) return null;
  const response = await fetch(`${API}/v1/stop/${token}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok)
    throw new Error(`stop view failed: ${String(response.status)}`);
  return (await response.json()) as StopView;
}

/** Stops a business's messages by the customer's link, or undoes that a moment later. */
export async function pressStop(
  request: Request,
  token: string,
  action: "STOP" | "UNDO",
): Promise<boolean> {
  const response = await fetch(`${API}/v1/stop/${token}`, {
    body: JSON.stringify({ action }),
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...vouch(request.headers) },
    method: "POST",
  });
  return response.ok;
}

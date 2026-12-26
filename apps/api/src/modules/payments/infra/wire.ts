/*
 * Omari's reference for a payment as a provider may carry it. Ours is
 * "omr_" and a uuid; Paystack takes no underscore, and Hubtel no more than
 * 36 characters, so the uuid's 32 hex digits travel alone.
 */

export const toWire = (reference: string): string =>
  reference.replace(/^omr_/, "").replaceAll("-", "");

/** Ours again; one that was never ours stays as it came. */
export const fromWire = (reference: string): string =>
  /^[0-9a-f]{32}$/.test(reference)
    ? `omr_${reference.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5")}`
    : reference;

/** "+233244123456" as "0244123456". */
export const localNumber = (msisdn: string): string =>
  msisdn.replace(/^\+?233/, "0");

export type Fetcher = (
  url: string,
  init: RequestInit,
) => Promise<Pick<Response, "ok" | "status" | "text">>;

/** A provider's answer: its HTTP status, and its body when that was JSON. */
export async function ask(
  fetcher: Fetcher,
  url: string,
  init: RequestInit,
): Promise<{ body: unknown; status: number }> {
  const answer = await fetcher(url, {
    ...init,
    signal: AbortSignal.timeout(30_000),
  });
  const text = await answer.text();
  try {
    return { body: JSON.parse(text) as unknown, status: answer.status };
  } catch {
    return { body: null, status: answer.status };
  }
}

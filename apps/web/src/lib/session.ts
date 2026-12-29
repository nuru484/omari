import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { API, vouch } from "./upstream";

/** Each side's session cookie, and what says whether it still stands. */
const SIDES = {
  console: { cookie: "omari_console", me: "/console/auth/me" },
  owner: { cookie: "omari_session", me: "/auth/me" },
} as const;

/**
 * Reads from the API as the business owner or member signed in, by the
 * cookie they came with. Null when they are not, or it is not theirs.
 */
export async function readAsOwner<T>(path: string): Promise<null | T> {
  const { cookie } = SIDES.owner;
  const held = (await cookies()).get(cookie);
  if (!held) return null;
  const answer = await fetch(`${API}/v1${path}`, {
    cache: "no-store",
    headers: {
      Cookie: `${cookie}=${held.value}`,
      ...vouch(await headers()),
    },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  return answer?.ok ? ((await answer.json()) as T) : null;
}

/**
 * Sends someone already signed in on before a sign-in page is drawn, so the
 * form never shows and vanishes. The API says whether the session stands: an
 * old cookie, or an API that does not answer, leaves the form to be shown.
 */
export async function sendOnSignedIn(
  side: keyof typeof SIDES,
  to: string,
): Promise<void> {
  const { cookie, me } = SIDES[side];
  const held = (await cookies()).get(cookie);
  if (!held) return;
  const signedIn = await fetch(`${API}/v1${me}`, {
    cache: "no-store",
    headers: {
      Cookie: `${cookie}=${held.value}`,
      ...vouch(await headers()),
    },
    signal: AbortSignal.timeout(3000),
  }).then(
    (answer) => answer.ok,
    () => false,
  );
  if (signedIn) redirect(to);
}

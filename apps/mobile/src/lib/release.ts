import { isVersionBelow, zAppVersion, zPhone } from "@omari/core";

import type { Api } from "./api";
import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";

export interface Release {
  /** The oldest version the API said it serves, or null if it was never reached. */
  minimumAppVersion: string | null;
  /** The number Help says to call, as the API last gave it; null when it gave none. */
  supportPhone: string | null;
  updateRequired: boolean;
}

const KEY = "minimum_app_version";
const SUPPORT = "support_phone";

/**
 * Asks the API for its minimum app version and remembers the answer, so the
 * gate holds offline. A phone that cannot reach the API keeps its last
 * answer; an update is never demanded on a guess (design 3.8).
 */
export async function checkRelease(
  db: Db,
  api: Api,
  appVersion: string,
): Promise<Release> {
  try {
    const { minimumAppVersion, supportPhone } = (await api.request(
      "GET",
      "/app-config",
    )) as { minimumAppVersion?: unknown; supportPhone?: unknown };
    await setMeta(db, KEY, zAppVersion.parse(minimumAppVersion));
    // Kept, so Help says whom to call with no internet. Empty is "none".
    const phone = zPhone.safeParse(supportPhone);
    await setMeta(db, SUPPORT, phone.success ? phone.data : "");
  } catch {
    // Offline, an API fault or a malformed answer: the last good one stands.
  }
  const minimumAppVersion = await getMeta(db, KEY);
  const supportPhone = await getMeta(db, SUPPORT);
  return {
    minimumAppVersion,
    supportPhone: supportPhone === "" ? null : supportPhone,
    updateRequired:
      minimumAppVersion !== null &&
      isVersionBelow(appVersion, minimumAppVersion),
  };
}

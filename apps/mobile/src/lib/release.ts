import { isVersionBelow, zAppVersion } from "@omari/core";

import type { Api } from "./api";
import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";

export interface Release {
  /** The oldest version the API said it serves, or null if it was never reached. */
  minimumAppVersion: string | null;
  updateRequired: boolean;
}

const KEY = "minimum_app_version";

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
    const { minimumAppVersion } = (await api.request("GET", "/app-config")) as {
      minimumAppVersion?: unknown;
    };
    await setMeta(db, KEY, zAppVersion.parse(minimumAppVersion));
  } catch {
    // Offline, an API fault or a malformed answer: the last good one stands.
  }
  const minimumAppVersion = await getMeta(db, KEY);
  return {
    minimumAppVersion,
    updateRequired:
      minimumAppVersion !== null &&
      isVersionBelow(appVersion, minimumAppVersion),
  };
}

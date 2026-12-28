import { requireOptionalNativeModule } from "expo";
import { useEffect } from "react";
import { AppState, DevSettings } from "react-native";

import { Banner } from "./kit";

// A build made before updates were added has no native half for them; asked
// for by name there, the library would stop the app from opening.
const Updates = requireOptionalNativeModule("ExpoUpdates")
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("expo-updates") as typeof import("expo-updates"))
  : null;

/** Starts the app again on what is on the phone, for a change that is read as it opens. */
export async function restart(): Promise<void> {
  if (__DEV__ || !Updates?.isEnabled) DevSettings.reload();
  else await Updates.reloadAsync();
}

/** Looked for at most this often, so opening the app all day costs little data. */
const EVERY_MS = 15 * 60_000;
let last = 0;

/** Asks for a newer version of the app and brings it down, quietly. */
async function look() {
  if (__DEV__ || !Updates?.isEnabled || Date.now() - last < EVERY_MS) return;
  last = Date.now();
  try {
    const found = await Updates.checkForUpdateAsync();
    if (found.isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // Offline, or the update service is down: the next opening asks again.
  }
}

/** Looks for an update when the app opens and each time it is come back to. */
export function useUpdateCheck() {
  useEffect(() => {
    void look();
    const heard = AppState.addEventListener("change", (state) => {
      if (state === "active") void look();
    });
    return () => {
      heard.remove();
    };
  }, []);
}

function Pending({ updates }: { updates: NonNullable<typeof Updates> }) {
  const { isUpdatePending } = updates.useUpdates();
  return isUpdatePending ? (
    <Banner
      tone="info"
      text="A new version of Omari is ready."
      actionLabel="Update now"
      onAction={() => {
        void updates.reloadAsync();
      }}
    />
  ) : null;
}

/**
 * An update is on the phone and waits: it starts at the next opening, or
 * now if the person chooses. Never by itself, since a sale may be open.
 */
export const UpdateBanner = () =>
  Updates ? <Pending updates={Updates} /> : null;

import * as Application from "expo-application";
import Constants from "expo-constants";
import { useSyncExternalStore } from "react";

import { createApi } from "./api";
import { openDb } from "./db/expo";
import { checkRelease, type Release } from "./release";

/** The installed build's version, which is what the stores and the API's minimum speak of. */
export const APP_VERSION =
  Application.nativeApplicationVersion ??
  Constants.expoConfig?.version ??
  "0.0.0";

// A development build loads its JavaScript from the laptop's bundler, so the
// API is on that machine unless EXPO_PUBLIC_API_URL names another.
const bundlerHost = Constants.expoConfig?.hostUri?.split(":")[0];
export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (bundlerHost ? `http://${bundlerHost}:4000` : "");

export const api = createApi({ appVersion: APP_VERSION, baseUrl: API_URL });

let release: Release = { minimumAppVersion: null, updateRequired: false };
const listeners = new Set<() => void>();

/** Opens the local store, then asks the API what it still serves. */
export async function boot(): Promise<void> {
  await openDb();
  await refreshRelease();
}

export async function refreshRelease(): Promise<Release> {
  release = await checkRelease(await openDb(), api, APP_VERSION);
  for (const listener of listeners) listener();
  return release;
}

export function useRelease(): Release {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => release,
  );
}

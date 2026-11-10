import type { PersonView } from "@omari/core";
import NetInfo from "@react-native-community/netinfo";
import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { createApi } from "./api";
import type { Db } from "./db/db";
import { openDb } from "./db/expo";
import { checkRelease, type Release } from "./release";
import { createSession } from "./session";
import { readShop, type Shop, syncNow, type SyncState } from "./sync";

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

/** The payment page a sale's QR opens: the web app, on the same machine in development. */
export const PAY_URL =
  process.env.EXPO_PUBLIC_PAY_URL ??
  (bundlerHost ? `http://${bundlerHost}:3000/pay` : "");
// ponytail: the local seed hands the phone its token through .env. Signing
// in and activating a phone replace this (build plan 1.1, 1.3).
const DEVICE_TOKEN = process.env.EXPO_PUBLIC_DEV_DEVICE_TOKEN ?? "";
export const HAS_DEVICE = DEVICE_TOKEN !== "";

export const api = createApi({
  appVersion: APP_VERSION,
  baseUrl: API_URL,
  ...(HAS_DEVICE ? { token: DEVICE_TOKEN } : {}),
});

interface State {
  /** Who is signed in on this phone. */
  person: null | PersonView;
  release: Release;
  shop: Shop | null;
  sync: SyncState & { running: boolean };
  /** Bumped whenever the local store changed, so screens read it again. */
  version: number;
}

let state: State = {
  person: null,
  release: { minimumAppVersion: null, updateRequired: false },
  shop: null,
  sync: { error: null, running: false, waiting: 0 },
  version: 0,
};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
function set(change: Partial<State>) {
  state = { ...state, ...change, version: state.version + 1 };
  for (const listener of listeners) listener();
}

const INSTALLATION_ITEM = "omari_installation_id";
const SESSION_ITEM = "omari_session";

/** Names this install to the server: a phone it has seen before skips the sign-in code. */
async function installationId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(INSTALLATION_ITEM);
  if (existing) return existing;
  const id = Crypto.randomUUID();
  await SecureStore.setItemAsync(INSTALLATION_ITEM, id);
  return id;
}

/** The person's sign-in, kept in the Android Keystore or iOS Keychain. */
export const session = createSession({
  api: createApi({ appVersion: APP_VERSION, baseUrl: API_URL }),
  installationId,
  onChange: (person) => {
    set({ person });
  },
  vault: {
    get: () => SecureStore.getItemAsync(SESSION_ITEM),
    set: (value) =>
      value === null
        ? SecureStore.deleteItemAsync(SESSION_ITEM)
        : SecureStore.setItemAsync(SESSION_ITEM, value),
  },
});

/** Opens the local store, then starts a first sync without waiting for it. */
export async function boot(): Promise<void> {
  await session.load();
  const db = await openDb();
  set({ shop: await readShop(db) });
  void sync();
}

export async function refreshRelease(): Promise<Release> {
  const release = await checkRelease(await openDb(), api, APP_VERSION);
  set({ release });
  return release;
}

let running: Promise<void> | null = null;
let again = false;
/** Whether a caller asked for another round while this one ran. Reading it clears it. */
function takeAgain(): boolean {
  const asked = again;
  again = false;
  return asked;
}

/**
 * Pushes this phone's sales and pulls the catalogue. One round runs at a
 * time; a call during a round asks for one more after it, so a sale made
 * mid-sync is not left waiting for the next trigger.
 */
export function sync(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      set({ sync: { ...state.sync, running: true } });
      const db = await openDb();
      const result = HAS_DEVICE
        ? await syncNow(db, api)
        : { error: "UNAUTHENTICATED", waiting: 0 };
      await checkRelease(db, api, APP_VERSION).then((release) => {
        set({ release });
      });
      set({ shop: await readShop(db), sync: { ...result, running: false } });
    } while (takeAgain());
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Tells screens the local store changed, after a sale. */
export function localChanged() {
  set({});
}

const useStore = <T>(pick: (state: State) => T): T =>
  useSyncExternalStore(subscribe, () => pick(state));

export const usePerson = () => useStore((s) => s.person);
export const useRelease = () => useStore((s) => s.release);
export const useShop = () => useStore((s) => s.shop);
export const useSync = () => useStore((s) => s.sync);

/** Reads from the local store, again whenever it changes. */
export function useLocal<T>(read: (db: Db) => Promise<T>): T | null {
  const version = useStore((s) => s.version);
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let current = true;
    void openDb()
      .then(read)
      .then((result) => {
        if (current) setValue(result);
      });
    return () => {
      current = false;
    };
    // `read` is a new function each render; the store's version says when to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  return value;
}

/**
 * Sync never depends on background work, which phone makers kill: it runs
 * when the app comes to the front, when the network returns, and every five
 * minutes while the app is open (design 5.6).
 */
export function startSyncTriggers(): () => void {
  const appState = AppState.addEventListener("change", (next) => {
    if (next === "active") void sync();
  });
  let wasOnline: boolean | null = null;
  const net = NetInfo.addEventListener((info) => {
    const online = info.isConnected === true;
    if (online && wasOnline === false) void sync();
    wasOnline = online;
  });
  const timer = setInterval(() => void sync(), 5 * 60_000);
  return () => {
    appState.remove();
    net();
    clearInterval(timer);
  };
}

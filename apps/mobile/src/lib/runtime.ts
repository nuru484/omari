import type {
  CurrentDevice,
  MembershipView,
  Permission,
  OnboardingView,
  PersonView,
} from "@omari/core";
import { usualAccess } from "@omari/core";
import NetInfo from "@react-native-community/netinfo";
import { requireOptionalNativeModule } from "expo";
import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { type Api, createApi, ApiError } from "./api";
import type { Db } from "./db/db";
import { openDb } from "./db/expo";
import { getMeta, setMeta } from "./db/schema";
import { createCatalogue } from "./catalogue";
import { type SaleDraft, updateDraft } from "./counter";
import { createStock, STOCK_TOOLS } from "./stock";
import { forgetAnswers, openAnswers } from "./kept";
import { createInvoices } from "./invoices";
import { createManage } from "./manage";
import { createOnboarding, placeFor } from "./onboarding";
import { checkRelease, type Release } from "./release";
import { createSession } from "./session";
import {
  hasLock,
  type PinVerdict,
  setBiometrics,
  tryPin,
  usesBiometrics,
} from "./staff";
import { countQueued } from "./sales";
import {
  readShop,
  type Shop,
  syncNow,
  type SyncState,
  forgetBranch,
} from "./sync";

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
/** Where a sale's receipt opens for the customer: the web app's /r/<token>. */
export const RECEIPT_URL =
  process.env.EXPO_PUBLIC_RECEIPT_URL ?? PAY_URL.replace(/\/pay$/, "/r");
/** Calls that need nobody signed in: signing in itself, and the version check. */
const publicApi = createApi({ appVersion: APP_VERSION, baseUrl: API_URL });

interface State {
  /** The application being filled in or waited on; null until read. */
  application: null | OnboardingView;
  /**
   * The businesses the signed-in person belongs to: null until the server,
   * or what this phone last heard from it, has answered.
   */
  memberships: MembershipView[] | null;
  /** The server could not be asked and this phone remembers no answer. */
  membershipsUnknown: boolean;
  /**
   * What this phone is registered as: undefined until the server, or this
   * phone's memory, has answered; null when it is not registered.
   */
  device: CurrentDevice | null | undefined;
  /** The phone is locked until its person gives their PIN. */
  locked: boolean;
  /** Who is signed in on this phone. */
  person: null | PersonView;
  release: Release;
  shop: Shop | null;
  sync: SyncState & { running: boolean };
  /** Bumped whenever the local store changed, so screens read it again. */
  version: number;
}

let state: State = {
  application: null,
  device: undefined,
  locked: false,
  memberships: null,
  membershipsUnknown: false,
  person: null,
  release: {
    minimumAppVersion: null,
    supportPhone: null,
    updateRequired: false,
  },
  shop: null,
  sync: { error: null, ready: false, running: false, waiting: 0 },
  version: 0,
};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** `stored` is false for what only the server said: the local store is as it was. */
function set(change: Partial<State>, stored = true) {
  state = { ...state, ...change, version: state.version + (stored ? 1 : 0) };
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
  api: publicApi,
  installationId,
  onChange: (person) => {
    set({ person });
    personChanged(person);
  },
  vault: {
    get: () => SecureStore.getItemAsync(SESSION_ITEM),
    set: (value) =>
      value === null
        ? SecureStore.deleteItemAsync(SESSION_ITEM)
        : SecureStore.setItemAsync(SESSION_ITEM, value),
  },
});

/**
 * Calls as the person signed in on this phone, which is also how the phone
 * itself is known: it is registered by its install, and whichever member is
 * signed in acts through it.
 */
export const api: Api = {
  request: (method, path, body) => session.request(method, path, body),
};

export const onboarding = createOnboarding(session);
export const manage = createManage(session);
export const catalogue = createCatalogue(session);
export const stock = createStock(session);
export const invoices = createInvoices(session);

const DEVICE_ITEM = "device";

/**
 * Asks the server what this phone is registered as. With no network the
 * last answer stands, so a registered phone keeps opening the counter.
 */
export async function refreshDevice(): Promise<void> {
  const person = session.person();
  if (!person) return;
  const db = await openDb();
  try {
    const device = await manage.device();
    await setMeta(
      db,
      DEVICE_ITEM,
      JSON.stringify({ device, personId: person.id }),
    );
    if (session.person()?.id === person.id) set({ device }, false);
  } catch {
    await recallDevice(person.id);
  }
}

/** What this phone last heard it is registered as, until the server says. */
async function recallDevice(personId: string): Promise<void> {
  try {
    const stored = JSON.parse(
      (await getMeta(await openDb(), DEVICE_ITEM)) ?? "null",
    ) as { device: CurrentDevice | null; personId: string } | null;
    // The server may have answered already: its word stands.
    if (stored?.personId === personId && state.device === undefined)
      set({ device: stored.device }, false);
  } catch {
    // Nothing remembered: the phone stays unknown until the server answers.
  }
}

const sha256 = (text: string) =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);

/** Opens the phone with its person's PIN, with no network. */
export async function unlock(pin: string): Promise<PinVerdict> {
  const verdict = await tryPin(await openDb(), pin, sha256);
  set(verdict === "OK" ? { locked: false } : {});
  return verdict;
}

/**
 * Sells at another branch from now on. What was sold at the old one is sent
 * first, since a sale belongs to the branch it was made at; with any of it
 * still waiting, nothing changes.
 */
export async function changeBranch(
  businessId: string,
  branchId: string,
): Promise<void> {
  const db = await openDb();
  await sync();
  if ((await countQueued(db)) > 0)
    throw new ApiError(
      0,
      "CONFLICT",
      "Some sales are not sent yet. Connect to the internet, then change branch.",
    );
  await manage.registerDevice(businessId, {
    branchId,
    name: state.device?.name ?? "Phone",
  });
  await forgetBranch(db);
  await refreshDevice();
  await sync();
}

/** Whether this phone can recognise a fingerprint or face, and has one enrolled. */
export const canUseBiometrics = async (): Promise<boolean> =>
  (await LocalAuthentication.hasHardwareAsync()) &&
  (await LocalAuthentication.isEnrolledAsync());

export const prefersBiometrics = async (): Promise<boolean> =>
  (await canUseBiometrics()) && (await usesBiometrics(await openDb()));

export const chooseBiometrics = async (on: boolean): Promise<void> =>
  setBiometrics(await openDb(), on);

/** Turns it on once the finger or face has just been recognised; says whether it was. */
export async function setUpBiometrics(): Promise<boolean> {
  const { success } = await LocalAuthentication.authenticateAsync({
    cancelLabel: "Cancel",
    promptMessage: "Unlock Omari with this",
  });
  if (success) await chooseBiometrics(true);
  return success;
}

/** Opens the phone by fingerprint or face, for someone who chose that on it. */
export async function unlockByBiometrics(): Promise<void> {
  if (!(await usesBiometrics(await openDb()))) return;
  const { success } = await LocalAuthentication.authenticateAsync({
    cancelLabel: "Use PIN",
    promptMessage: "Unlock Omari",
  });
  if (success) set({ locked: false });
}

const MEMBERSHIPS_ITEM = "memberships";

/** What this phone last heard of a person's businesses, so the gate holds offline. */
async function rememberedMemberships(
  personId: string,
): Promise<MembershipView[] | null> {
  try {
    const stored = JSON.parse(
      (await getMeta(await openDb(), MEMBERSHIPS_ITEM)) ?? "null",
    ) as { list: MembershipView[]; personId: string } | null;
    return stored?.personId === personId
      ? stored.list.map((one) => ({
          ...one,
          // Absent from what an older app kept: the role's usual, until asked again.
          permissions:
            (one.permissions as Permission[] | undefined) ??
            usualAccess(one.role),
        }))
      : null;
  } catch {
    return null;
  }
}

/**
 * Asks the server which businesses the person belongs to, which decides
 * between the application and the counter. With no network the last answer
 * stands: an approved shop keeps selling, and nothing is assumed approved
 * that the server never said was.
 */
export async function refreshMemberships(): Promise<void> {
  const person = session.person();
  if (!person) return;
  try {
    const list = await onboarding.memberships();
    await setMeta(
      await openDb(),
      MEMBERSHIPS_ITEM,
      JSON.stringify({ list, personId: person.id }),
    );
    if (session.person()?.id === person.id)
      set({ memberships: list, membershipsUnknown: false }, false);
    if (placeFor(list).place === "HOME") await refreshDevice();
  } catch {
    if (state.memberships !== null || session.person()?.id !== person.id)
      return;
    const remembered = await rememberedMemberships(person.id);
    set(
      remembered
        ? { memberships: remembered, membershipsUnknown: false }
        : { membershipsUnknown: true },
    );
  }
}

/**
 * Reads the verification details of the business the person owns, if there
 * is one. Only an owner has any, and nobody else is shown the way to them.
 */
export async function refreshApplication(): Promise<void> {
  const list = state.memberships ?? [];
  const { businessId } = placeFor(list);
  const mine = list.find((m) => m.businessId === businessId);
  if (mine?.role !== "OWNER") {
    set({ application: null });
    return;
  }
  setApplication(await onboarding.view(mine.businessId));
}

/**
 * Takes the application as the server just returned it. A change of status
 * is also a change of where the app opens, so the memberships are read again.
 */
export function setApplication(application: OnboardingView): void {
  const before = state.application?.business.status;
  set({ application });
  if (before !== application.business.status) void refreshMemberships();
}

/** The JavaScript running: an update may read answers in another shape. */
const BUNDLE =
  requireOptionalNativeModule<{ updateId?: null | string }>("ExpoUpdates")
    ?.updateId ?? APP_VERSION;
/** Brings back the pages this person last read. Never fails its caller. */
const recallAnswers = (personId: string): Promise<void> =>
  openDb()
    .then((db) => openAnswers(db, `${personId}|${BUNDLE}`))
    .catch(() => undefined);

let servedPerson: null | string = null;
/** Signing in reads the person's businesses; signing out forgets them. */
function personChanged(person: null | PersonView): void {
  if ((person?.id ?? null) === servedPerson) return;
  servedPerson = person?.id ?? null;
  forgetAnswers();
  set({
    application: null,
    device: undefined,
    locked: false,
    memberships: null,
    membershipsUnknown: false,
  });
  if (person) {
    void recallAnswers(person.id);
    void refreshMemberships();
  }
}

/** Opens the local store, then starts a first sync without waiting for it. */
export async function boot(): Promise<void> {
  await session.load();
  const db = await openDb();
  const person = session.person();
  if (person) {
    await recallAnswers(person.id);
    // What the phone last heard first, so opening the app never waits on the network.
    const remembered = await rememberedMemberships(person.id);
    if (remembered && state.memberships === null)
      set({ memberships: remembered, membershipsUnknown: false });
    // Only a phone that remembers nothing waits: the memberships being asked
    // for bring the registration up to date behind the open app.
    await recallDevice(person.id);
    if (state.device === undefined) await refreshDevice();
    if (await hasLock(db)) set({ locked: true });
  }
  set({ shop: await readShop(db) });
  void sync();
}

export async function refreshRelease(): Promise<Release> {
  const release = await checkRelease(await openDb(), publicApi, APP_VERSION);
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
      set({ sync: { ...state.sync, running: true } }, false);
      const db = await openDb();
      // Only a phone registered and approved has anything to sync, unless
      // it still holds sales: a phone revoked since hands those over to be
      // held for a manager, whatever its standing (design 7.10).
      const result =
        state.device?.status === "ACTIVE" || (await countQueued(db)) > 0
          ? await syncNow(db, api)
          : { error: null, ready: state.sync.ready, waiting: 0 };
      // The server refused the phone or the member: ask again where it stands.
      if (result.error?.startsWith("DEVICE_") || result.error === "FORBIDDEN")
        await refreshMemberships();
      await checkRelease(db, publicApi, APP_VERSION).then((release) => {
        set({ release }, false);
      });
      set({ shop: await readShop(db), sync: { ...result, running: false } });
    } while (takeAgain());
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Reads the phone's own store once, outside a screen's render. */
export const local = async <T>(read: (db: Db) => Promise<T>): Promise<T> =>
  read(await openDb());

/** Tells screens the local store changed, after a sale. */
/** Changes the sale being made at the counter, and tells every screen showing it. */
export const changeDraft = (
  change: (draft: SaleDraft) => SaleDraft,
): Promise<void> => local((db) => updateDraft(db, change)).then(localChanged);

export function localChanged() {
  set({});
}

const useStore = <T>(pick: (state: State) => T): T =>
  useSyncExternalStore(subscribe, () => pick(state));

export const useApplication = () => useStore((s) => s.application);
export const useDevice = () => useStore((s) => s.device);
export const useLocked = () => useStore((s) => s.locked);
export const useMemberships = () => useStore((s) => s.memberships);
export const useMembershipsUnknown = () =>
  useStore((s) => s.membershipsUnknown);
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

const HIDDEN = "amounts_hidden";
/** Whether this phone keeps the day's money covered, for a busy counter. */
export const useAmountsHidden = (): boolean =>
  useLocal((db) => getMeta(db, HIDDEN)) === "1";
export const hideAmounts = (on: boolean): Promise<void> =>
  local((db) => setMeta(db, HIDDEN, on ? "1" : "")).then(localChanged);

/** Whether the owner shows receiving, counting and moving stock in the app. */
export const useStockTools = (): boolean =>
  useLocal((db) => getMeta(db, STOCK_TOOLS)) === "1";

/** How long the app may be out of sight before it asks for the PIN again. */
const LOCK_AFTER_MS = 2 * 60_000;

/**
 * Sync never depends on background work, which phone makers kill: it runs
 * when the app comes to the front, when the network returns, and every five
 * minutes while the app is open (design 5.6).
 */
export function startSyncTriggers(): () => void {
  let leftAt: null | number = null;
  const appState = AppState.addEventListener("change", (next) => {
    if (next !== "active") {
      leftAt ??= Date.now();
      return;
    }
    const away = leftAt === null ? 0 : Date.now() - leftAt;
    leftAt = null;
    if (away > LOCK_AFTER_MS)
      void local(hasLock).then((has) => {
        if (has) set({ locked: true });
      });
    void sync();
    // A decision on the application may have come while the app was away.
    void refreshMemberships()
      .then(refreshApplication)
      .catch(() => undefined);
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

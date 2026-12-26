import type {
  AppSession,
  OtpPurpose,
  OtpSent,
  PersonView,
  SignInResult,
} from "@omari/core";

import { type Api, ApiError, type Method } from "./api";

/** Where the session is kept: SecureStore on the phone, memory in tests. */
export interface Vault {
  get(): Promise<null | string>;
  set(value: null | string): Promise<void>;
}

export interface Session {
  /** Whether a typed code is right, before the step that uses it. */
  checkCode(phone: string, purpose: OtpPurpose, code: string): Promise<void>;
  /** Reads what the phone kept from its last run. */
  load(): Promise<void>;
  /** The person signed in on this phone, or null. */
  person(): null | PersonView;
  /** A call as the signed-in person, with a fresh access token. */
  request(method: Method, path: string, body?: unknown): Promise<unknown>;
  resetPassword(input: {
    code: string;
    password: string;
    phone: string;
  }): Promise<void>;
  sendCode(phone: string, purpose: OtpPurpose): Promise<OtpSent>;
  /** Signs in. Answers with the code's timing when this phone must first return one. */
  signIn(input: {
    code?: string;
    password: string;
    phone: string;
  }): Promise<null | OtpSent>;
  signOut(): Promise<void>;
  signUp(input: {
    code: string;
    password: string;
    phone: string;
  }): Promise<void>;
}

// Refresh this long before the access token runs out, so a call in flight
// does not expire on a slow network.
const REFRESH_EARLY_MS = 60_000;

const signedOut = () =>
  new ApiError(401, "UNAUTHENTICATED", "Please sign in again.");

const isRefused = (error: unknown) =>
  error instanceof ApiError && error.code === "UNAUTHENTICATED";

/**
 * The phone's sign-in state. Only the server's own refusal signs the phone
 * out: no network, a timeout or a server fault leaves the session in place
 * to try again.
 */
export function createSession(options: {
  api: Api;
  /** Made once per install, kept in the phone's secure store. */
  installationId: () => Promise<string>;
  now?: () => number;
  onChange?: (person: null | PersonView) => void;
  vault: Vault;
}): Session {
  const { api, vault } = options;
  const now = options.now ?? Date.now;
  let held: AppSession | null = null;
  let refreshing: null | Promise<AppSession> = null;

  async function keep(next: AppSession | null): Promise<void> {
    held = next;
    await vault.set(next === null ? null : JSON.stringify(next));
    options.onChange?.(next?.person ?? null);
  }

  /** One refresh at a time: the server ends a session that sends an old token. */
  function refresh(): Promise<AppSession> {
    const current = held;
    if (!current) return Promise.reject(signedOut());
    refreshing ??= (async () => {
      try {
        const next = (await api.request("POST", "/auth/refresh", {
          refreshToken: current.refreshToken,
        })) as AppSession;
        // Someone signed out, or in, while this was away: theirs stands.
        if (held !== current) throw signedOut();
        await keep(next);
        return next;
      } catch (error) {
        // Only the sign-in that was refused is forgotten, never a newer one.
        if (isRefused(error) && held === current) {
          const stored = await vault.get().catch(() => null);
          if (stored === JSON.stringify(current)) await keep(null);
          else {
            held = null;
            options.onChange?.(null);
          }
        }
        throw error;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  async function accessToken(): Promise<string> {
    if (!held) throw signedOut();
    if (Date.parse(held.expiresAt) - now() > REFRESH_EARLY_MS)
      return held.accessToken;
    return (await refresh()).accessToken;
  }

  return {
    async checkCode(phone, purpose, code) {
      await api.request("POST", "/auth/otp/check", { code, phone, purpose });
    },

    async load() {
      try {
        const stored = await vault.get();
        held = stored === null ? null : (JSON.parse(stored) as AppSession);
      } catch {
        held = null;
      }
      options.onChange?.(held?.person ?? null);
    },

    person: () => held?.person ?? null,

    async request(method, path, body) {
      const token = await accessToken();
      try {
        return await api.request(method, path, body, token);
      } catch (error) {
        // The server's clock, or a revocation, can outrun the phone's view.
        if (!isRefused(error)) throw error;
        const again = (await refresh()).accessToken;
        return api.request(method, path, body, again);
      }
    },

    async resetPassword(input) {
      await api.request("POST", "/auth/password-reset", input);
    },

    async sendCode(phone, purpose) {
      return (await api.request("POST", "/auth/otp", {
        installationId: await options.installationId(),
        phone,
        purpose,
      })) as OtpSent;
    },

    async signIn(input) {
      const result = (await api.request("POST", "/auth/sign-in", {
        ...input,
        installationId: await options.installationId(),
      })) as SignInResult<AppSession>;
      if (result.step === "CODE")
        return { expiresAt: result.expiresAt, resendAt: result.resendAt };
      const { step: _step, ...session } = result;
      await keep(session);
      return null;
    },

    async signOut() {
      const current = held;
      // The phone forgets first: signing out works with no network.
      // ponytail: the local store is kept, because it still holds the seeded
      // shop's unsynced sales. It is wiped on sign-out once a phone is
      // activated for a business (build plan 1.3, design 6.13).
      await keep(null);
      if (current)
        await api
          .request("POST", "/auth/sign-out", {
            refreshToken: current.refreshToken,
          })
          .catch(() => undefined);
    },

    async signUp(input) {
      await keep(
        (await api.request("POST", "/auth/sign-up", {
          ...input,
          installationId: await options.installationId(),
        })) as AppSession,
      );
    },
  };
}

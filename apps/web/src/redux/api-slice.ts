import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

/**
 * The CSRF token of the signed-in session, read from where the `me` query
 * keeps it: one source, gone when the cache is reset at sign-out. The
 * console keeps its own under `consoleMe` and the banks' pages under
 * `bankMe`; a page belongs to one realm, so only one of them is ever there.
 */
export function csrfTokenIn(state: unknown): string | undefined {
  const queries = (
    state as { api?: { queries?: Record<string, { data?: unknown }> } }
  ).api?.queries;
  for (const key of [
    "me(undefined)",
    "consoleMe(undefined)",
    "bankMe(undefined)",
  ]) {
    const session = queries?.[key]?.data as { csrfToken?: unknown } | undefined;
    if (typeof session?.csrfToken === "string") return session.csrfToken;
  }
  return undefined;
}

/** Every call carries the token; the API demands it on calls that change something. */
export function withCsrf(headers: Headers, api: { getState: () => unknown }) {
  const token = csrfTokenIn(api.getState());
  if (token) headers.set("X-CSRF-Token", token);
  return headers;
}

// The one createApi. Features attach with injectEndpoints. Calls go to this
// host's /api, which next.config.ts forwards to the API, so the session
// cookie is first-party to this host.
export const apiSlice = createApi({
  reducerPath: "api",
  baseQuery: fetchBaseQuery({
    baseUrl: "/api/v1",
    credentials: "same-origin",
    prepareHeaders: withCsrf,
  }),
  refetchOnReconnect: true,
  endpoints: () => ({}),
});

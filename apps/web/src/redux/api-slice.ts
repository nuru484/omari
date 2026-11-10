import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

/**
 * The CSRF token of the signed-in session, read from where the `me` query
 * keeps it: one source, gone when the cache is reset at sign-out.
 */
export function csrfTokenIn(state: unknown): string | undefined {
  const queries = (
    state as { api?: { queries?: Record<string, { data?: unknown }> } }
  ).api?.queries;
  const me = queries?.["me(undefined)"]?.data as
    { csrfToken?: unknown } | undefined;
  return typeof me?.csrfToken === "string" ? me.csrfToken : undefined;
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

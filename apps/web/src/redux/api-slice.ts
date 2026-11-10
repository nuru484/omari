import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

// The one createApi. Features attach with injectEndpoints. Calls go to this
// host's /api, which next.config.ts forwards to the API.
export const apiSlice = createApi({
  reducerPath: "api",
  baseQuery: fetchBaseQuery({ baseUrl: "/api/v1", credentials: "same-origin" }),
  refetchOnReconnect: true,
  endpoints: () => ({}),
});

import type { NotificationPage } from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({ addTagTypes: ["Notifications"] });

/** `base` is the side being read: "/businesses/<id>" or "/console". */
export const notificationsApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    markNotificationsRead: build.mutation<
      null,
      { base: string; ids?: string[] }
    >({
      invalidatesTags: ["Notifications"],
      query: ({ base, ...body }) => ({
        body,
        method: "POST",
        url: `${base}/notifications/read`,
      }),
    }),
    notifications: build.query<
      NotificationPage,
      { after?: string; base: string }
    >({
      providesTags: ["Notifications"],
      query: ({ after, base }) =>
        `${base}/notifications${after ? `?after=${after}` : ""}`,
    }),
  }),
});

export const { useMarkNotificationsReadMutation, useNotificationsQuery } =
  notificationsApi;

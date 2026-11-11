import type {
  SenderIdView,
  SmsCreditsView,
  SmsPurchaseView,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["SmsCredits", "SenderId"],
});

export const messagesApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    buySmsCredits: build.mutation<
      SmsPurchaseView,
      { businessId: string; id: string; packId: string }
    >({
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/sms-credits/purchases`,
      }),
    }),
    requestSenderId: build.mutation<
      SenderIdView,
      { businessId: string; name: string }
    >({
      invalidatesTags: ["SenderId"],
      query: ({ businessId, name }) => ({
        body: { name },
        method: "POST",
        url: `/businesses/${businessId}/sender-id`,
      }),
    }),
    senderId: build.query<SenderIdView, string>({
      providesTags: ["SenderId"],
      query: (businessId) => `/businesses/${businessId}/sender-id`,
    }),
    smsCredits: build.query<
      SmsCreditsView,
      { after?: string; businessId: string }
    >({
      providesTags: ["SmsCredits"],
      query: ({ after, businessId }) =>
        `/businesses/${businessId}/sms-credits${after ? `?after=${after}` : ""}`,
    }),
  }),
});

export const {
  useBuySmsCreditsMutation,
  useRequestSenderIdMutation,
  useSenderIdQuery,
  useSmsCreditsQuery,
} = messagesApi;

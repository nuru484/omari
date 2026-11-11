import type {
  ReceiptSettings,
  SenderIdView,
  SmsCreditsView,
  SmsPurchaseView,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["SmsCredits", "SenderId", "ReceiptSettings"],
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
    receiptSettings: build.query<ReceiptSettings, string>({
      providesTags: ["ReceiptSettings"],
      query: (businessId) => `/businesses/${businessId}/receipt-settings`,
    }),
    saveReceiptSettings: build.mutation<
      ReceiptSettings,
      ReceiptSettings & { businessId: string }
    >({
      invalidatesTags: ["ReceiptSettings"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "PUT",
        url: `/businesses/${businessId}/receipt-settings`,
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
  useReceiptSettingsQuery,
  useSaveReceiptSettingsMutation,
  useRequestSenderIdMutation,
  useSenderIdQuery,
  useSmsCreditsQuery,
} = messagesApi;

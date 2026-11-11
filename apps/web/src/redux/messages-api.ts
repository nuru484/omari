import type {
  Audience,
  CampaignPreview,
  CampaignRow,
  CampaignStart,
  CampaignView,
  ReceiptSettings,
  SenderIdView,
  SmsCreditsView,
  SmsPurchaseView,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["SmsCredits", "SenderId", "ReceiptSettings", "Campaigns"],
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
    campaign: build.query<
      CampaignView,
      { businessId: string; campaignId: string }
    >({
      providesTags: ["Campaigns"],
      query: ({ businessId, campaignId }) =>
        `/businesses/${businessId}/campaigns/${campaignId}`,
    }),
    campaignPreview: build.query<
      CampaignPreview,
      { audience: Audience; businessId: string; text: string }
    >({
      // Credits move under it, so a count is never shown from memory.
      keepUnusedDataFor: 0,
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/campaigns/preview`,
      }),
    }),
    campaigns: build.query<
      { campaigns: CampaignRow[]; next: null | string },
      { after?: string; businessId: string }
    >({
      providesTags: ["Campaigns"],
      query: ({ after, businessId }) =>
        `/businesses/${businessId}/campaigns${after ? `?after=${after}` : ""}`,
    }),
    changeCampaign: build.mutation<
      CampaignView,
      {
        action: "cancel" | "pause" | "resume";
        businessId: string;
        campaignId: string;
      }
    >({
      invalidatesTags: ["Campaigns", "SmsCredits"],
      query: ({ action, businessId, campaignId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/campaigns/${campaignId}/${action}`,
      }),
    }),
    startCampaign: build.mutation<
      CampaignView,
      CampaignStart & { businessId: string }
    >({
      invalidatesTags: ["Campaigns", "SmsCredits"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/campaigns`,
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
  useCampaignPreviewQuery,
  useCampaignQuery,
  useCampaignsQuery,
  useChangeCampaignMutation,
  useStartCampaignMutation,
  useReceiptSettingsQuery,
  useSaveReceiptSettingsMutation,
  useRequestSenderIdMutation,
  useSenderIdQuery,
  useSmsCreditsQuery,
} = messagesApi;

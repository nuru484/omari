import type {
  Audience,
  CampaignPreview,
  CampaignRow,
  CampaignStart,
  CampaignView,
  OwnSmsInput,
  OwnSmsView,
  ReceiptSettings,
  SenderIdView,
  SmsCreditsView,
  SmsPurchaseView,
} from "@omari/core";

import { apiSlice, paged } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: [
    "OwnSms",
    "SmsCredits",
    "SenderId",
    "ReceiptSettings",
    "Campaigns",
  ],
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
      { after?: string; limit?: number; businessId: string }
    >({
      providesTags: ["Campaigns"],
      query: ({ after, limit, businessId }) =>
        `/businesses/${businessId}/campaigns${paged(after, limit)}`,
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
    /** Sending through the business's own account at a provider. */
    ownSms: build.query<OwnSmsView, string>({
      providesTags: ["OwnSms"],
      query: (businessId) => `/businesses/${businessId}/own-sms`,
    }),
    buyOwnSms: build.mutation<OwnSmsView, string>({
      invalidatesTags: ["OwnSms"],
      query: (businessId) => ({
        method: "POST",
        url: `/businesses/${businessId}/own-sms/purchase`,
      }),
    }),
    saveOwnSms: build.mutation<
      OwnSmsView,
      { businessId: string; input: OwnSmsInput }
    >({
      invalidatesTags: ["OwnSms"],
      query: ({ businessId, input }) => ({
        body: input,
        method: "PUT",
        url: `/businesses/${businessId}/own-sms`,
      }),
    }),
    switchOwnSms: build.mutation<
      OwnSmsView,
      { businessId: string; enabled: boolean }
    >({
      invalidatesTags: ["OwnSms"],
      query: ({ businessId, enabled }) => ({
        body: { enabled },
        method: "PUT",
        url: `/businesses/${businessId}/own-sms/enabled`,
      }),
    }),
    removeOwnSms: build.mutation<OwnSmsView, string>({
      invalidatesTags: ["OwnSms"],
      query: (businessId) => ({
        method: "POST",
        url: `/businesses/${businessId}/own-sms/remove`,
      }),
    }),
    senderId: build.query<SenderIdView, string>({
      providesTags: ["SenderId"],
      query: (businessId) => `/businesses/${businessId}/sender-id`,
    }),
    smsCredits: build.query<
      SmsCreditsView,
      { after?: string; limit?: number; businessId: string }
    >({
      providesTags: ["SmsCredits"],
      query: ({ after, limit, businessId }) =>
        `/businesses/${businessId}/sms-credits${paged(after, limit)}`,
    }),
  }),
});

export const {
  useBuyOwnSmsMutation,
  useBuySmsCreditsMutation,
  useOwnSmsQuery,
  useRemoveOwnSmsMutation,
  useSaveOwnSmsMutation,
  useSwitchOwnSmsMutation,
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

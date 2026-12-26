import type {
  BulkReminderPreview,
  ConsentView,
  CreditAccount,
  CreditBook,
  CustomerImportPlan,
  CustomerRecord,
  CustomerRow,
  CustomerSaved,
  ReminderPreview,
  RemindersSent,
} from "@omari/core";

import { apiSlice, paged, queryText } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({ addTagTypes: ["Customers"] });

const at = (businessId: string, rest = "") =>
  `/businesses/${businessId}/customers${rest}`;

export const customersApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    addCustomer: build.mutation<
      CustomerSaved,
      { businessId: string; id: string; name: string; phone: string }
    >({
      invalidatesTags: ["Customers"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: at(businessId),
      }),
    }),
    creditAccount: build.query<
      CreditAccount,
      { after?: string; limit?: number; businessId: string; customerId: string }
    >({
      providesTags: ["Customers"],
      query: ({ after, limit, businessId, customerId }) =>
        at(businessId, `/${customerId}/credit${paged(after, limit)}`),
    }),
    creditBook: build.query<
      CreditBook,
      { businessId: string; show: "OWED" | "OWING" }
    >({
      providesTags: ["Customers"],
      query: ({ businessId, show }) =>
        at(businessId, `/credit-book?show=${show}`),
    }),
    customer: build.query<
      CustomerRecord,
      { businessId: string; customerId: string }
    >({
      providesTags: ["Customers"],
      query: ({ businessId, customerId }) => at(businessId, `/${customerId}`),
    }),
    customers: build.query<
      { customers: CustomerRow[]; next: null | string },
      {
        after?: string;
        limit?: number;
        businessId: string;
        messages?: "1";
        owing?: "1";
        search?: string;
      }
    >({
      providesTags: ["Customers"],
      query: ({ businessId, ...filter }) => {
        const params = queryText(filter);
        return at(businessId, params ? `?${params}` : "");
      },
    }),
    editCustomer: build.mutation<
      CustomerRecord,
      { businessId: string; customerId: string; name: string; phone: string }
    >({
      invalidatesTags: ["Customers"],
      query: ({ businessId, customerId, ...body }) => ({
        body,
        method: "PUT",
        url: at(businessId, `/${customerId}`),
      }),
    }),
    /** The whole list as a sheet. Asks for a fresh code first. */
    exportCustomers: build.mutation<string, string>({
      query: (businessId) => ({
        method: "POST",
        // The sheet is text; a refusal is the API's usual JSON, with its code.
        responseHandler: (response) =>
          response.ok ? response.text() : response.json(),
        url: at(businessId, "/export"),
      }),
    }),
    forgetCustomer: build.mutation<
      CustomerRecord,
      { businessId: string; customerId: string; reason: string }
    >({
      invalidatesTags: ["Customers"],
      query: ({ businessId, customerId, reason }) => ({
        body: { reason },
        method: "POST",
        url: at(businessId, `/${customerId}/forget`),
      }),
    }),
    importCustomers: build.mutation<
      CustomerImportPlan,
      { attested: boolean; businessId: string; commit: boolean; csv: string }
    >({
      invalidatesTags: (_plan, _error, { commit }) =>
        commit ? ["Customers"] : [],
      query: ({ attested, businessId, commit, csv }) => ({
        body: csv,
        headers: { "Content-Type": "text/csv" },
        method: "POST",
        url: at(
          businessId,
          commit
            ? `/import${attested ? "?attested=1" : ""}`
            : "/import/preview",
        ),
      }),
    }),
    payCredit: build.mutation<
      CreditAccount,
      {
        amount: string;
        businessId: string;
        customerId: string;
        id: string;
        note: null | string;
      }
    >({
      invalidatesTags: ["Customers"],
      query: ({ businessId, customerId, ...body }) => ({
        body,
        method: "POST",
        url: at(businessId, `/${customerId}/payments`),
      }),
    }),
    setConsent: build.mutation<
      ConsentView,
      {
        agreed: boolean;
        businessId: string;
        customerId: string;
        id: string;
        wordingVersion: null | number;
      }
    >({
      invalidatesTags: ["Customers"],
      query: ({ businessId, customerId, ...body }) => ({
        body,
        method: "POST",
        url: at(businessId, `/${customerId}/consent`),
      }),
    }),
    setCreditTerms: build.mutation<
      CreditAccount,
      {
        businessId: string;
        customerId: string;
        dueOn: null | string;
        limit: null | string;
      }
    >({
      invalidatesTags: ["Customers"],
      query: ({ businessId, customerId, ...body }) => ({
        body,
        method: "PUT",
        url: at(businessId, `/${customerId}/credit-terms`),
      }),
    }),
    reminderPreview: build.query<
      ReminderPreview,
      { businessId: string; customerId: string }
    >({
      // Credits and what is owed move under it: never shown from memory.
      keepUnusedDataFor: 0,
      query: ({ businessId, customerId }) =>
        at(businessId, `/${customerId}/reminder`),
    }),
    remindersPreview: build.query<BulkReminderPreview, string>({
      keepUnusedDataFor: 0,
      query: (businessId) => `/businesses/${businessId}/credit-reminders`,
    }),
    sendReminder: build.mutation<
      RemindersSent,
      { businessId: string; customerId: string }
    >({
      query: ({ businessId, customerId }) => ({
        method: "POST",
        url: at(businessId, `/${customerId}/reminder`),
      }),
    }),
    sendReminders: build.mutation<RemindersSent, string>({
      query: (businessId) => ({
        method: "POST",
        url: `/businesses/${businessId}/credit-reminders`,
      }),
    }),
    writeOffCredit: build.mutation<
      CreditAccount,
      {
        amount: string;
        businessId: string;
        customerId: string;
        id: string;
        reason: string;
      }
    >({
      invalidatesTags: ["Customers"],
      query: ({ businessId, customerId, ...body }) => ({
        body,
        method: "POST",
        url: at(businessId, `/${customerId}/write-off`),
      }),
    }),
    noteCustomer: build.mutation<
      CustomerRecord,
      { businessId: string; customerId: string; id: string; text: string }
    >({
      invalidatesTags: ["Customers"],
      query: ({ businessId, customerId, ...body }) => ({
        body,
        method: "POST",
        url: at(businessId, `/${customerId}/notes`),
      }),
    }),
  }),
});

export const {
  useAddCustomerMutation,
  useCreditAccountQuery,
  useCreditBookQuery,
  useCustomerQuery,
  useCustomersQuery,
  useEditCustomerMutation,
  useExportCustomersMutation,
  useForgetCustomerMutation,
  useImportCustomersMutation,
  useNoteCustomerMutation,
  usePayCreditMutation,
  useReminderPreviewQuery,
  useRemindersPreviewQuery,
  useSendReminderMutation,
  useSendRemindersMutation,
  useSetConsentMutation,
  useSetCreditTermsMutation,
  useWriteOffCreditMutation,
} = customersApi;

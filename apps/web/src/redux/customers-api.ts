import type {
  CustomerImportPlan,
  CustomerRecord,
  CustomerRow,
  CustomerSaved,
} from "@omari/core";

import { apiSlice } from "./api-slice";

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
    customer: build.query<
      CustomerRecord,
      { businessId: string; customerId: string }
    >({
      providesTags: ["Customers"],
      query: ({ businessId, customerId }) => at(businessId, `/${customerId}`),
    }),
    customers: build.query<
      { customers: CustomerRow[]; next: null | string },
      { after?: string; businessId: string; owing?: "1"; search?: string }
    >({
      providesTags: ["Customers"],
      query: ({ businessId, ...filter }) => {
        const params = new URLSearchParams(filter).toString();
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
  useCustomerQuery,
  useCustomersQuery,
  useEditCustomerMutation,
  useExportCustomersMutation,
  useForgetCustomerMutation,
  useImportCustomersMutation,
  useNoteCustomerMutation,
} = customersApi;

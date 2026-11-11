import type { TaxSettingsView } from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["Tax", "ProductTax"],
});

const at = (businessId: string, rest = "") =>
  `/businesses/${businessId}/tax${rest}`;
const productAt = (businessId: string, productId: string) =>
  `/businesses/${businessId}/products/${productId}/tax-category`;

export const taxApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    addTaxRule: build.mutation<
      null,
      {
        businessId: string;
        categoryId: string;
        effectiveFrom: string;
        id: string;
        name: string;
        rateBp: number;
      }
    >({
      invalidatesTags: ["Tax"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: at(businessId, "/rules"),
      }),
    }),
    endTaxRule: build.mutation<
      null,
      { businessId: string; effectiveTo: null | string; id: string }
    >({
      invalidatesTags: ["Tax"],
      query: ({ businessId, effectiveTo, id }) => ({
        body: { effectiveTo },
        method: "POST",
        url: at(businessId, `/rules/${id}/end`),
      }),
    }),
    productTax: build.query<
      { categoryId: null | string },
      { businessId: string; productId: string }
    >({
      providesTags: ["ProductTax"],
      query: ({ businessId, productId }) => productAt(businessId, productId),
    }),
    removeTaxRule: build.mutation<null, { businessId: string; id: string }>({
      invalidatesTags: ["Tax"],
      query: ({ businessId, id }) => ({
        method: "POST",
        url: at(businessId, `/rules/${id}/remove`),
      }),
    }),
    saveTaxCategory: build.mutation<
      null,
      { adding: boolean; businessId: string; id: string; name: string }
    >({
      invalidatesTags: ["Tax"],
      query: ({ adding, businessId, id, name }) =>
        adding
          ? {
              body: { id, name },
              method: "POST",
              url: at(businessId, "/categories"),
            }
          : {
              body: { name },
              method: "PUT",
              url: at(businessId, `/categories/${id}`),
            },
    }),
    saveTaxSettings: build.mutation<
      TaxSettingsView,
      {
        businessId: string;
        enabled: boolean;
        inclusive: boolean;
        tin: null | string;
      }
    >({
      invalidatesTags: ["Tax"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "PUT",
        url: at(businessId),
      }),
    }),
    setProductTax: build.mutation<
      null,
      { businessId: string; categoryId: null | string; productId: string }
    >({
      invalidatesTags: ["Tax", "ProductTax"],
      query: ({ businessId, categoryId, productId }) => ({
        body: { categoryId },
        method: "PUT",
        url: productAt(businessId, productId),
      }),
    }),
    taxSettings: build.query<TaxSettingsView, string>({
      providesTags: ["Tax"],
      query: (businessId) => at(businessId),
    }),
  }),
});

export const {
  useAddTaxRuleMutation,
  useEndTaxRuleMutation,
  useProductTaxQuery,
  useRemoveTaxRuleMutation,
  useSaveTaxCategoryMutation,
  useSaveTaxSettingsMutation,
  useSetProductTaxMutation,
  useTaxSettingsQuery,
} = taxApi;

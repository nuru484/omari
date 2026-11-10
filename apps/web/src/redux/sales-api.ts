import type { DaySummary, SaleRow, SaleView, TenderMethod } from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({ addTagTypes: ["Sales"] });

const at = (businessId: string, rest: string) =>
  `/businesses/${businessId}/sales${rest}`;
const query = (values: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
};

export const salesApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    sale: build.query<SaleView, { businessId: string; saleId: string }>({
      providesTags: ["Sales"],
      query: ({ businessId, saleId }) => at(businessId, `/${saleId}`),
    }),
    sales: build.query<
      { next: null | string; sales: SaleRow[] },
      {
        after?: string;
        branchId?: string;
        businessId: string;
        date?: string;
        flagged?: "1";
        method?: TenderMethod;
      }
    >({
      providesTags: ["Sales"],
      query: ({ businessId, ...filter }) => at(businessId, query(filter)),
    }),
    saleSummary: build.query<
      DaySummary,
      { branchId?: string; businessId: string; date?: string }
    >({
      providesTags: ["Sales"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/summary${query(filter)}`),
    }),
  }),
});

export const { useSaleQuery, useSalesQuery, useSaleSummaryQuery } = salesApi;

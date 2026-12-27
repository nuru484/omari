import type {
  AttentionRow,
  DaySummary,
  ReturnInputWire,
  ReturnView,
  SalePaymentView,
  SaleRow,
  SaleView,
  SellableRow,
  TenderMethod,
  WebQuoteView,
  WebSaleDone,
  WebSaleWire,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["Sales", "Attention", "Stock", "Movements"],
});

const at = (businessId: string, rest: string) =>
  `/businesses/${businessId}/sales${rest}`;
const query = (values: Record<string, number | string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
};

export const salesApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    attention: build.query<
      { next: null | string; ops: AttentionRow[] },
      {
        after?: string;
        businessId: string;
        limit?: number;
        status?: AttentionRow["status"];
      }
    >({
      providesTags: ["Attention"],
      query: ({ businessId, ...filter }) =>
        `/businesses/${businessId}/sync/attention${query(filter)}`,
    }),
    reviewOp: build.mutation<
      { status: "APPLIED" | "DUPLICATE" | "REJECTED" },
      {
        action: "ACCEPT" | "DISMISS" | "REJECT";
        businessId: string;
        note: null | string;
        opId: string;
      }
    >({
      // An accepted sale joins the register, and stock moves with it.
      invalidatesTags: ["Attention", "Sales"],
      query: ({ businessId, opId, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/sync/attention/${opId}`,
      }),
    }),
    /** What can be sold at a branch, with its price there. */
    sellable: build.query<
      { exact: boolean; items: SellableRow[] },
      { branchId: string; businessId: string; search?: string }
    >({
      providesTags: ["Stock"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/sellable${query(filter)}`),
    }),
    /** What a basket comes to: asked, not changed, though it is sent as a body. */
    quoteSale: build.query<
      WebQuoteView,
      {
        basket: Pick<WebSaleWire, "amount" | "branchId" | "lines">;
        businessId: string;
      }
    >({
      keepUnusedDataFor: 0,
      query: ({ basket, businessId }) => ({
        body: basket,
        method: "POST",
        url: at(businessId, "/quote"),
      }),
    }),
    sell: build.mutation<
      WebSaleDone,
      { businessId: string; sale: WebSaleWire }
    >({
      invalidatesTags: ["Sales", "Stock", "Movements"],
      query: ({ businessId, sale }) => ({
        body: sale,
        method: "POST",
        url: at(businessId, ""),
      }),
    }),
    salePayment: build.query<
      SalePaymentView,
      { businessId: string; saleId: string }
    >({
      keepUnusedDataFor: 0,
      query: ({ businessId, saleId }) => at(businessId, `/${saleId}/payment`),
    }),
    cancelWaitingSale: build.mutation<
      null,
      { businessId: string; saleId: string }
    >({
      invalidatesTags: ["Sales", "Stock"],
      query: ({ businessId, saleId }) => ({
        method: "POST",
        url: at(businessId, `/${saleId}/cancel`),
      }),
    }),
    returnSale: build.mutation<
      ReturnView,
      { body: ReturnInputWire; businessId: string; saleId: string }
    >({
      // What is restocked moves stock too.
      invalidatesTags: ["Sales", "Stock", "Movements"],
      query: ({ body, businessId, saleId }) => ({
        body,
        method: "POST",
        url: at(businessId, `/${saleId}/returns`),
      }),
    }),
    sale: build.query<SaleView, { businessId: string; saleId: string }>({
      providesTags: ["Sales"],
      query: ({ businessId, saleId }) => at(businessId, `/${saleId}`),
    }),
    sales: build.query<
      { next: null | string; sales: SaleRow[] },
      {
        after?: string;
        limit?: number;
        branchId?: string;
        businessId: string;
        date?: string;
        flagged?: "1";
        method?: TenderMethod;
        needsDetails?: "1";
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

export const {
  useAttentionQuery,
  useReturnSaleMutation,
  useReviewOpMutation,
  useCancelWaitingSaleMutation,
  useLazySellableQuery,
  useQuoteSaleQuery,
  useSalePaymentQuery,
  useSaleQuery,
  useSellableQuery,
  useSellMutation,
  useSalesQuery,
  useSaleSummaryQuery,
} = salesApi;

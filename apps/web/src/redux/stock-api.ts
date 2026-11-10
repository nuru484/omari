import type {
  AdjustmentReason,
  MovementType,
  MovementView,
  ReceiptRow,
  ReceiptView,
  StockRow,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["Stock", "Movements", "Receipts"],
});

const at = (businessId: string, rest: string) =>
  `/businesses/${businessId}/stock${rest}`;
const query = (values: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
};

/** A receipt as its form sends it: counts in thousandths, costs in pesewas. */
export interface ReceiptBody {
  branchId: string;
  id: string;
  lines: { cost: null | string; count: string; id: string; unitId: string }[];
  note: null | string;
  supplier: null | string;
}

export const stockApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    adjustStock: build.mutation<
      { onHand: string },
      {
        body: {
          branchId: string;
          id: string;
          note: null | string;
          quantity: string;
          reason: AdjustmentReason;
          variantId: string;
        };
        businessId: string;
      }
    >({
      invalidatesTags: ["Stock", "Movements"],
      query: ({ body, businessId }) => ({
        body,
        method: "POST",
        url: at(businessId, "/adjustments"),
      }),
    }),
    movements: build.query<
      { movements: MovementView[]; next: null | string },
      {
        after?: string;
        branchId?: string;
        businessId: string;
        type?: MovementType;
        variantId?: string;
      }
    >({
      providesTags: ["Movements"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/movements${query(filter)}`),
    }),
    receipt: build.query<
      ReceiptView,
      { businessId: string; receiptId: string }
    >({
      providesTags: ["Receipts"],
      query: ({ businessId, receiptId }) =>
        at(businessId, `/receipts/${receiptId}`),
    }),
    receipts: build.query<
      { next: null | string; receipts: ReceiptRow[] },
      { after?: string; branchId?: string; businessId: string }
    >({
      providesTags: ["Receipts"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/receipts${query(filter)}`),
    }),
    receiveStock: build.mutation<
      ReceiptView,
      { body: ReceiptBody; businessId: string }
    >({
      invalidatesTags: ["Stock", "Movements", "Receipts"],
      query: ({ body, businessId }) => ({
        body,
        method: "POST",
        url: at(businessId, "/receipts"),
      }),
    }),
    setThreshold: build.mutation<
      { reorderAt: null | string },
      {
        branchId: string;
        businessId: string;
        reorderAt: null | string;
        variantId: string;
      }
    >({
      invalidatesTags: ["Stock"],
      query: ({ branchId, businessId, reorderAt, variantId }) => ({
        body: { branchId, reorderAt },
        method: "PUT",
        url: at(businessId, `/${variantId}/threshold`),
      }),
    }),
    stock: build.query<
      { next: null | string; stock: StockRow[] },
      {
        after?: string;
        branchId: string;
        businessId: string;
        low?: "1";
        search?: string;
      }
    >({
      providesTags: ["Stock"],
      query: ({ businessId, ...filter }) => at(businessId, query(filter)),
    }),
  }),
});

export const {
  useAdjustStockMutation,
  useMovementsQuery,
  useReceiptQuery,
  useReceiptsQuery,
  useReceiveStockMutation,
  useSetThresholdMutation,
  useStockQuery,
} = stockApi;

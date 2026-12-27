import type {
  DeliveryPayment,
  RestockRow,
  SupplierInputWire,
  SupplierRow,
  SupplierView,
  AdjustmentReason,
  BatchBuyerRow,
  BatchRow,
  MovementType,
  MovementView,
  ReceiptRow,
  ReceiptView,
  StockRow,
  StocktakeRow,
  StocktakeView,
  TransferRow,
  TransferView,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: [
    "Stock",
    "Movements",
    "Receipts",
    "Batches",
    "Transfers",
    "Stocktakes",
    "Suppliers",
    "Products",
    "Product",
    "Prices",
  ],
});

const at = (businessId: string, rest: string) =>
  `/businesses/${businessId}/stock${rest}`;
const query = (values: Record<string, number | string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
};

/** A receipt as its form sends it: counts in thousandths, costs in pesewas. */
export interface ReceiptBody {
  branchId: string;
  id: string;
  lines: {
    /** For a product that tracks batches: its number and last day. */
    batch?: null | { expiresOn: null | string; number: string };
    cost: null | string;
    count: string;
    id: string;
    /** What one sells for from now on; null leaves it. */
    price: null | string;
    unitId: string;
  }[];
  note: null | string;
  paid: null | string;
  paidBy: DeliveryPayment | null;
  receivedOn: string;
  reference: null | string;
  supplierId: null | string;
}

export const stockApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    batchBuyers: build.query<
      { buyers: BatchBuyerRow[]; next: null | string },
      { after?: string; limit?: number; batchId: string; businessId: string }
    >({
      providesTags: ["Batches"],
      query: ({ after, limit, batchId, businessId }) =>
        at(businessId, `/batches/${batchId}/buyers${query({ after, limit })}`),
    }),
    batches: build.query<
      { batches: BatchRow[]; more: boolean },
      {
        branchId: string;
        businessId: string;
        expired?: "1";
        variantId?: string;
        within?: string;
      }
    >({
      providesTags: ["Batches"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/batches${query(filter)}`),
    }),
    correctBatch: build.mutation<
      { expiresOn: null | string },
      { batchId: string; businessId: string; expiresOn: null | string }
    >({
      invalidatesTags: ["Batches"],
      query: ({ batchId, businessId, expiresOn }) => ({
        body: { expiresOn },
        method: "PUT",
        url: at(businessId, `/batches/${batchId}`),
      }),
    }),
    cancelTransfer: build.mutation<
      TransferView,
      { businessId: string; reason: string; transferId: string }
    >({
      invalidatesTags: ["Transfers", "Stock", "Movements", "Batches"],
      query: ({ businessId, reason, transferId }) => ({
        body: { reason },
        method: "POST",
        url: at(businessId, `/transfers/${transferId}/cancel`),
      }),
    }),
    receiveTransfer: build.mutation<
      TransferView,
      {
        businessId: string;
        lines: { count: string; id: string; reason: AdjustmentReason }[];
        transferId: string;
      }
    >({
      invalidatesTags: ["Transfers", "Stock", "Movements", "Batches"],
      query: ({ businessId, lines, transferId }) => ({
        body: { lines },
        method: "POST",
        url: at(businessId, `/transfers/${transferId}/receive`),
      }),
    }),
    cancelStocktake: build.mutation<
      StocktakeView,
      { businessId: string; reason: string; stocktakeId: string }
    >({
      invalidatesTags: ["Stocktakes"],
      query: ({ businessId, reason, stocktakeId }) => ({
        body: { reason },
        method: "POST",
        url: at(businessId, `/stocktakes/${stocktakeId}/cancel`),
      }),
    }),
    postStocktake: build.mutation<
      StocktakeView,
      { businessId: string; stocktakeId: string }
    >({
      invalidatesTags: ["Stocktakes", "Stock", "Movements", "Batches"],
      query: ({ businessId, stocktakeId }) => ({
        body: {},
        method: "POST",
        url: at(businessId, `/stocktakes/${stocktakeId}/post`),
      }),
    }),
    stocktake: build.query<
      StocktakeView,
      { businessId: string; stocktakeId: string }
    >({
      providesTags: ["Stocktakes"],
      query: ({ businessId, stocktakeId }) =>
        at(businessId, `/stocktakes/${stocktakeId}`),
    }),
    stocktakes: build.query<
      { next: null | string; stocktakes: StocktakeRow[] },
      {
        after?: string;
        limit?: number;
        branchId?: string;
        businessId: string;
        status?: string;
      }
    >({
      providesTags: ["Stocktakes"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/stocktakes${query(filter)}`),
    }),
    submitStocktake: build.mutation<
      StocktakeView,
      { businessId: string; stocktakeId: string }
    >({
      invalidatesTags: ["Stocktakes"],
      query: ({ businessId, stocktakeId }) => ({
        body: {},
        method: "POST",
        url: at(businessId, `/stocktakes/${stocktakeId}/submit`),
      }),
    }),
    transfer: build.query<
      TransferView,
      { businessId: string; transferId: string }
    >({
      providesTags: ["Transfers"],
      query: ({ businessId, transferId }) =>
        at(businessId, `/transfers/${transferId}`),
    }),
    transfers: build.query<
      { next: null | string; transfers: TransferRow[] },
      {
        after?: string;
        limit?: number;
        branchId?: string;
        businessId: string;
        status?: string;
      }
    >({
      providesTags: ["Transfers"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/transfers${query(filter)}`),
    }),
    writeOff: build.mutation<
      { onHand: string },
      {
        body: {
          batchId: string;
          branchId: string;
          id: string;
          note: null | string;
          quantity: string;
        };
        businessId: string;
      }
    >({
      invalidatesTags: ["Batches", "Stock", "Movements"],
      query: ({ body, businessId }) => ({
        body,
        method: "POST",
        url: at(businessId, "/write-offs"),
      }),
    }),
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
        limit?: number;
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
      {
        after?: string;
        limit?: number;
        branchId?: string;
        businessId: string;
        supplierId?: string;
      }
    >({
      providesTags: ["Receipts"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/receipts${query(filter)}`),
    }),
    receiveStock: build.mutation<
      ReceiptView,
      { body: ReceiptBody; businessId: string }
    >({
      // A selling price may have changed with it.
      invalidatesTags: [
        "Stock",
        "Movements",
        "Receipts",
        "Batches",
        "Suppliers",
        "Products",
        "Product",
        "Prices",
      ],
      query: ({ body, businessId }) => ({
        body,
        method: "POST",
        url: at(businessId, "/receipts"),
      }),
    }),
    restock: build.query<
      { exact: boolean; items: RestockRow[] },
      { branchId: string; businessId: string; search?: string }
    >({
      providesTags: ["Stock"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `/restock${query(filter)}`),
    }),
    suppliers: build.query<
      { suppliers: SupplierRow[] },
      { archived?: "1"; businessId: string; search?: string }
    >({
      providesTags: ["Suppliers"],
      query: ({ businessId, ...filter }) =>
        `/businesses/${businessId}/suppliers${query(filter)}`,
    }),
    supplier: build.query<
      SupplierView,
      { businessId: string; supplierId: string }
    >({
      providesTags: ["Suppliers"],
      query: ({ businessId, supplierId }) =>
        `/businesses/${businessId}/suppliers/${supplierId}`,
    }),
    addSupplier: build.mutation<
      SupplierView,
      { businessId: string; supplier: SupplierInputWire }
    >({
      invalidatesTags: ["Suppliers"],
      query: ({ businessId, supplier }) => ({
        body: supplier,
        method: "POST",
        url: `/businesses/${businessId}/suppliers`,
      }),
    }),
    editSupplier: build.mutation<
      SupplierView,
      {
        businessId: string;
        edit: Omit<SupplierInputWire, "id">;
        supplierId: string;
      }
    >({
      invalidatesTags: ["Suppliers"],
      query: ({ businessId, edit, supplierId }) => ({
        body: edit,
        method: "PUT",
        url: `/businesses/${businessId}/suppliers/${supplierId}`,
      }),
    }),
    archiveSupplier: build.mutation<
      null,
      { archived: boolean; businessId: string; supplierId: string }
    >({
      invalidatesTags: ["Suppliers"],
      query: ({ archived, businessId, supplierId }) => ({
        body: { archived },
        method: "POST",
        url: `/businesses/${businessId}/suppliers/${supplierId}/archive`,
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
        limit?: number;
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
  useCancelStocktakeMutation,
  usePostStocktakeMutation,
  useStocktakeQuery,
  useStocktakesQuery,
  useSubmitStocktakeMutation,
  useCancelTransferMutation,
  useReceiveTransferMutation,
  useTransferQuery,
  useTransfersQuery,
  useBatchBuyersQuery,
  useBatchesQuery,
  useCorrectBatchMutation,
  useWriteOffMutation,
  useMovementsQuery,
  useAddSupplierMutation,
  useArchiveSupplierMutation,
  useEditSupplierMutation,
  useLazyRestockQuery,
  useReceiptQuery,
  useRestockQuery,
  useSupplierQuery,
  useSuppliersQuery,
  useReceiptsQuery,
  useReceiveStockMutation,
  useSetThresholdMutation,
  useStockQuery,
} = stockApi;

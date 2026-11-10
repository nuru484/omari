import type {
  CatalogueStatus,
  CategoryView,
  PriceChangeView,
  ProductRow,
  ProductView,
} from "@omari/core";

import { apiSlice } from "./api-slice";

/** A product as its form sends it: amounts as digits, in pesewas and thousandths. */
export interface ProductBody {
  categoryId: null | string;
  kind: ProductView["kind"];
  name: string;
  tracksBatches: boolean;
  variants: {
    baseUnit: string;
    id?: string;
    name: null | string;
    units: {
      barcode: null | string;
      factor: string;
      id?: string;
      name: string;
      price: string;
    }[];
  }[];
}

export interface ProductFilter {
  after?: string;
  categoryId?: string;
  search?: string;
  status?: CatalogueStatus;
}

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["Products", "Product", "Categories", "Prices"],
});

const at = (businessId: string, rest: string) =>
  `/businesses/${businessId}${rest}`;

export const catalogueApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    archiveProduct: build.mutation<
      ProductView,
      { archived: boolean; businessId: string; productId: string }
    >({
      invalidatesTags: ["Products", "Product", "Categories"],
      query: ({ archived, businessId, productId }) => ({
        method: "POST",
        url: at(
          businessId,
          `/products/${productId}/${archived ? "archive" : "restore"}`,
        ),
      }),
    }),
    categories: build.query<CategoryView[], string>({
      providesTags: ["Categories"],
      query: (businessId) => at(businessId, "/categories"),
      transformResponse: (body: { categories: CategoryView[] }) =>
        body.categories,
    }),
    createCategory: build.mutation<
      CategoryView,
      { businessId: string; name: string }
    >({
      invalidatesTags: ["Categories"],
      query: ({ businessId, name }) => ({
        body: { name },
        method: "POST",
        url: at(businessId, "/categories"),
      }),
    }),
    orderCategories: build.mutation<
      null,
      { businessId: string; ids: string[] }
    >({
      invalidatesTags: ["Categories"],
      query: ({ businessId, ids }) => ({
        body: { ids },
        method: "PUT",
        url: at(businessId, "/categories/order"),
      }),
    }),
    priceHistory: build.query<
      PriceChangeView[],
      { businessId: string; productId: string }
    >({
      providesTags: ["Prices"],
      query: ({ businessId, productId }) =>
        at(businessId, `/products/${productId}/prices`),
      transformResponse: (body: { changes: PriceChangeView[] }) => body.changes,
    }),
    product: build.query<
      ProductView,
      { businessId: string; productId: string }
    >({
      providesTags: ["Product"],
      query: ({ businessId, productId }) =>
        at(businessId, `/products/${productId}`),
    }),
    products: build.query<
      { next: null | string; products: ProductRow[] },
      { businessId: string } & ProductFilter
    >({
      providesTags: ["Products"],
      query: ({ businessId, ...filter }) => {
        const params = new URLSearchParams(filter).toString();
        return at(businessId, `/products${params ? `?${params}` : ""}`);
      },
    }),
    removeCategory: build.mutation<
      null,
      { businessId: string; categoryId: string }
    >({
      invalidatesTags: ["Categories", "Products", "Product"],
      query: ({ businessId, categoryId }) => ({
        method: "POST",
        url: at(businessId, `/categories/${categoryId}/remove`),
      }),
    }),
    removeProductImage: build.mutation<
      ProductView,
      { businessId: string; productId: string }
    >({
      invalidatesTags: ["Products", "Product"],
      query: ({ businessId, productId }) => ({
        method: "POST",
        url: at(businessId, `/products/${productId}/image/remove`),
      }),
    }),
    renameCategory: build.mutation<
      null,
      { businessId: string; categoryId: string; name: string }
    >({
      invalidatesTags: ["Categories"],
      query: ({ businessId, categoryId, name }) => ({
        body: { name },
        method: "PUT",
        url: at(businessId, `/categories/${categoryId}`),
      }),
    }),
    /** Adds a product, or with `productId` and `version` replaces one. */
    saveProduct: build.mutation<
      ProductView,
      {
        businessId: string;
        product: ProductBody;
        productId?: string;
        version?: number;
      }
    >({
      invalidatesTags: ["Products", "Product", "Categories", "Prices"],
      query: ({ businessId, product, productId, version }) =>
        productId
          ? {
              body: { product, version },
              method: "PUT",
              url: at(businessId, `/products/${productId}`),
            }
          : { body: product, method: "POST", url: at(businessId, "/products") },
    }),
    setBranchPrice: build.mutation<
      ProductView,
      {
        branchId: string;
        businessId: string;
        price: null | string;
        unitId: string;
      }
    >({
      invalidatesTags: ["Product", "Prices"],
      query: ({ branchId, businessId, price, unitId }) => ({
        body: { price },
        method: "PUT",
        url: at(
          businessId,
          `/selling-units/${unitId}/branch-prices/${branchId}`,
        ),
      }),
    }),
    /** The body is the picture itself; the API reads what it is from its bytes. */
    setProductImage: build.mutation<
      ProductView,
      { businessId: string; file: File; productId: string }
    >({
      invalidatesTags: ["Products", "Product"],
      query: ({ businessId, file, productId }) => ({
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
        method: "PUT",
        url: at(businessId, `/products/${productId}/image`),
      }),
    }),
  }),
});

export const {
  useArchiveProductMutation,
  useCategoriesQuery,
  useCreateCategoryMutation,
  useOrderCategoriesMutation,
  usePriceHistoryQuery,
  useProductQuery,
  useProductsQuery,
  useRemoveCategoryMutation,
  useRemoveProductImageMutation,
  useRenameCategoryMutation,
  useSaveProductMutation,
  useSetBranchPriceMutation,
  useSetProductImageMutation,
} = catalogueApi;

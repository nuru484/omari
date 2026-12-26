import type {
  CatalogueStatus,
  CategoryView,
  ImportPlan,
  PriceChangeView,
  ProductBody,
  ProductRow,
  ProductView,
  RecipeRow,
  RecipeView,
  StarterChoice,
  StarterResult,
  StarterView,
} from "@omari/core";

import { apiSlice, paged, queryText } from "./api-slice";

export interface ProductFilter {
  after?: string;
  limit?: number;
  categoryId?: string;
  search?: string;
  status?: CatalogueStatus;
}

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: [
    "Products",
    "Product",
    "Categories",
    "Prices",
    "Recipes",
    "Starter",
  ],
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
    /**
     * Reads a products sheet: with `commit`, creates what it promised;
     * without, only says what it would do. The body is the sheet's text.
     */
    addStarterProducts: build.mutation<
      StarterResult,
      { businessId: string; items: StarterChoice["items"] }
    >({
      invalidatesTags: ["Products", "Categories", "Starter"],
      query: ({ businessId, items }) => ({
        body: { items },
        method: "POST",
        url: at(businessId, "/products/starter"),
      }),
    }),
    starter: build.query<StarterView, string>({
      providesTags: ["Starter"],
      query: (businessId) => at(businessId, "/products/starter"),
    }),
    importProducts: build.mutation<
      ImportPlan,
      { branchId?: string; businessId: string; commit: boolean; csv: string }
    >({
      invalidatesTags: (_plan, _error, { commit }) =>
        commit ? ["Products", "Categories"] : [],
      query: ({ branchId, businessId, commit, csv }) => ({
        body: csv,
        headers: { "Content-Type": "text/csv" },
        method: "POST",
        url: at(
          businessId,
          `/imports/products${commit ? "" : "/preview"}${branchId ? `?branchId=${branchId}` : ""}`,
        ),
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
    recipe: build.query<RecipeView, { businessId: string; variantId: string }>({
      providesTags: ["Recipes"],
      query: ({ businessId, variantId }) =>
        at(businessId, `/recipes/${variantId}`),
    }),
    recipes: build.query<
      { next: null | string; recipes: RecipeRow[] },
      { after?: string; limit?: number; businessId: string }
    >({
      providesTags: ["Recipes"],
      query: ({ after, limit, businessId }) =>
        at(businessId, `/recipes${paged(after, limit)}`),
    }),
    saveRecipe: build.mutation<
      RecipeView,
      {
        businessId: string;
        components: { quantity: string; variantId: string }[];
        variantId: string;
      }
    >({
      invalidatesTags: ["Recipes"],
      query: ({ businessId, components, variantId }) => ({
        body: { components },
        method: "PUT",
        url: at(businessId, `/recipes/${variantId}`),
      }),
    }),
    products: build.query<
      { next: null | string; products: ProductRow[] },
      { businessId: string } & ProductFilter
    >({
      providesTags: ["Products"],
      query: ({ businessId, ...filter }) => {
        const params = queryText(filter);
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
  useAddStarterProductsMutation,
  useStarterQuery,
  useArchiveProductMutation,
  useCategoriesQuery,
  useCreateCategoryMutation,
  useImportProductsMutation,
  useOrderCategoriesMutation,
  usePriceHistoryQuery,
  useLazyProductQuery,
  useProductQuery,
  useProductsQuery,
  useRecipeQuery,
  useRecipesQuery,
  useSaveRecipeMutation,
  useRemoveCategoryMutation,
  useRemoveProductImageMutation,
  useRenameCategoryMutation,
  useSaveProductMutation,
  useSetBranchPriceMutation,
  useSetProductImageMutation,
} = catalogueApi;

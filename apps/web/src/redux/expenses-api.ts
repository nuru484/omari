import type {
  ExpenseCategoryView,
  ExpenseList,
  ExpenseView,
} from "@omari/core";

import { apiSlice, queryText } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["Expenses", "ExpenseCategories"],
});

const at = (businessId: string, rest = "") =>
  `/businesses/${businessId}/expenses${rest}`;
const categoriesAt = (businessId: string, rest = "") =>
  `/businesses/${businessId}/expense-categories${rest}`;

/** An expense as the form sends it. Amount in pesewas, the day as YYYY-MM-DD. */
export interface ExpenseFields {
  amount: string;
  branchId: string;
  categoryId: string;
  note: null | string;
  spentOn: string;
}

export interface ExpenseQuery {
  after?: string;
  limit?: number;
  branchId?: string;
  categoryId?: string;
  deleted?: "1";
  from?: string;
  to?: string;
}

export const expensesApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    archiveExpenseCategory: build.mutation<
      ExpenseCategoryView,
      { archived: boolean; businessId: string; id: string }
    >({
      invalidatesTags: ["ExpenseCategories"],
      query: ({ archived, businessId, id }) => ({
        method: "POST",
        url: categoriesAt(
          businessId,
          `/${id}/${archived ? "archive" : "restore"}`,
        ),
      }),
    }),
    deleteExpense: build.mutation<
      ExpenseView,
      { businessId: string; id: string; reason: string }
    >({
      invalidatesTags: ["Expenses"],
      query: ({ businessId, id, reason }) => ({
        body: { reason },
        method: "POST",
        url: at(businessId, `/${id}/delete`),
      }),
    }),
    editExpense: build.mutation<
      ExpenseView,
      ExpenseFields & { businessId: string; id: string }
    >({
      invalidatesTags: ["Expenses"],
      query: ({ businessId, id, ...body }) => ({
        body,
        method: "PUT",
        url: at(businessId, `/${id}`),
      }),
    }),
    expense: build.query<ExpenseView, { businessId: string; id: string }>({
      providesTags: ["Expenses"],
      query: ({ businessId, id }) => at(businessId, `/${id}`),
    }),
    expenseCategories: build.query<ExpenseCategoryView[], string>({
      providesTags: ["ExpenseCategories"],
      query: (businessId) => categoriesAt(businessId),
      transformResponse: (body: { categories: ExpenseCategoryView[] }) =>
        body.categories,
    }),
    expenses: build.query<ExpenseList, ExpenseQuery & { businessId: string }>({
      providesTags: ["Expenses"],
      query: ({ businessId, ...filter }) => {
        const params = queryText(filter);
        return at(businessId, params ? `?${params}` : "");
      },
    }),
    recordExpense: build.mutation<
      ExpenseView,
      ExpenseFields & { businessId: string; id: string }
    >({
      invalidatesTags: ["Expenses"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: at(businessId),
      }),
    }),
    removeExpensePhoto: build.mutation<
      ExpenseView,
      { businessId: string; id: string }
    >({
      invalidatesTags: ["Expenses"],
      query: ({ businessId, id }) => ({
        method: "POST",
        url: at(businessId, `/${id}/photo/remove`),
      }),
    }),
    saveExpenseCategory: build.mutation<
      ExpenseCategoryView,
      { adding: boolean; businessId: string; id: string; name: string }
    >({
      invalidatesTags: ["ExpenseCategories", "Expenses"],
      query: ({ adding, businessId, id, name }) =>
        adding
          ? {
              body: { id, name },
              method: "POST",
              url: categoriesAt(businessId),
            }
          : {
              body: { name },
              method: "PUT",
              url: categoriesAt(businessId, `/${id}`),
            },
    }),
    /** The body is the photo itself; the API reads what it is from its bytes. */
    setExpensePhoto: build.mutation<
      ExpenseView,
      { businessId: string; file: File; id: string }
    >({
      invalidatesTags: ["Expenses"],
      query: ({ businessId, file, id }) => ({
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
        method: "PUT",
        url: at(businessId, `/${id}/photo`),
      }),
    }),
  }),
});

export const {
  useArchiveExpenseCategoryMutation,
  useDeleteExpenseMutation,
  useEditExpenseMutation,
  useExpenseCategoriesQuery,
  useExpenseQuery,
  useExpensesQuery,
  useRecordExpenseMutation,
  useRemoveExpensePhotoMutation,
  useSaveExpenseCategoryMutation,
  useSetExpensePhotoMutation,
} = expensesApi;

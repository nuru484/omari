import type {
  CustomerInvoiceView,
  InvoiceInputWire,
  InvoiceKind,
  InvoicePage,
  InvoicePaymentMethod,
} from "@omari/core";

import { apiSlice, queryText } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["Invoices", "Customers", "Credit", "Sales", "Stock"],
});
const at = (businessId: string, rest = "") =>
  `/businesses/${businessId}/invoices${rest}`;

interface One {
  businessId: string;
  id: string;
}

export const invoicesApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    invoices: build.query<
      InvoicePage,
      {
        after?: string;
        businessId: string;
        customerId?: string;
        kind: InvoiceKind;
        limit?: number;
        search?: string;
        show?: "DRAFT" | "OPEN" | "OVERDUE" | "PAID";
      }
    >({
      providesTags: ["Invoices"],
      query: ({ businessId, ...filter }) =>
        at(businessId, `?${queryText(filter)}`),
    }),
    invoice: build.query<CustomerInvoiceView, One>({
      providesTags: ["Invoices"],
      query: ({ businessId, id }) => at(businessId, `/${id}`),
    }),
    saveInvoice: build.mutation<
      CustomerInvoiceView,
      { businessId: string; invoice: InvoiceInputWire }
    >({
      invalidatesTags: ["Invoices"],
      query: ({ businessId, invoice }) => ({
        body: invoice,
        method: "PUT",
        url: at(businessId),
      }),
    }),
    /** Issues it, turns down a quote, or makes an invoice of one. */
    moveInvoice: build.mutation<
      CustomerInvoiceView,
      One & { to: "decline" | "invoice" | "issue" }
    >({
      invalidatesTags: ["Invoices", "Customers", "Credit", "Sales", "Stock"],
      query: ({ businessId, id, to }) => ({
        method: "POST",
        url: at(businessId, `/${id}/${to}`),
      }),
    }),
    removeInvoice: build.mutation<null, One>({
      invalidatesTags: ["Invoices"],
      query: ({ businessId, id }) => ({
        method: "POST",
        url: at(businessId, `/${id}/remove`),
      }),
    }),
    payInvoice: build.mutation<
      CustomerInvoiceView,
      One & {
        payment: {
          amount: string;
          id: string;
          method: InvoicePaymentMethod;
          reference: null | string;
        };
      }
    >({
      invalidatesTags: ["Invoices", "Customers", "Credit"],
      query: ({ businessId, id, payment }) => ({
        body: payment,
        method: "POST",
        url: at(businessId, `/${id}/payments`),
      }),
    }),
    voidInvoice: build.mutation<
      CustomerInvoiceView,
      One & { reason: string; returnId: string }
    >({
      invalidatesTags: ["Invoices", "Customers", "Credit", "Sales", "Stock"],
      query: ({ businessId, id, ...body }) => ({
        body,
        method: "POST",
        url: at(businessId, `/${id}/void`),
      }),
    }),
  }),
});

export const {
  useInvoiceQuery,
  useInvoicesQuery,
  useMoveInvoiceMutation,
  usePayInvoiceMutation,
  useRemoveInvoiceMutation,
  useSaveInvoiceMutation,
  useVoidInvoiceMutation,
} = invoicesApi;

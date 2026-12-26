import type {
  LateChoice,
  PaymentIssueView,
  PaymentProviderName,
  PayoutRow,
  PayoutsPending,
  PayoutView,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: ["Payouts", "Issues", "Sales"],
});

const query = (values: Record<string, number | string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
};

/** Payouts and payment issues, as the business sees them (design 7.15). */
export const paymentsApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    chooseLate: build.mutation<
      PaymentIssueView,
      { businessId: string; choice: LateChoice; issueId: string }
    >({
      // Taking a late payment completes its sale.
      invalidatesTags: ["Issues", "Sales"],
      query: ({ businessId, choice, issueId }) => ({
        body: choice,
        method: "POST",
        url: `/businesses/${businessId}/payment-issues/${issueId}/late`,
      }),
    }),
    issue: build.query<
      PaymentIssueView,
      { businessId: string; issueId: string }
    >({
      providesTags: ["Issues"],
      query: ({ businessId, issueId }) =>
        `/businesses/${businessId}/payment-issues/${issueId}`,
    }),
    issues: build.query<
      { issues: PaymentIssueView[]; next: null | string },
      {
        after?: string;
        limit?: number;
        businessId: string;
        status: "OPEN" | "RESOLVED";
      }
    >({
      providesTags: ["Issues"],
      query: ({ after, limit, businessId, status }) =>
        `/businesses/${businessId}/payment-issues${query({ after, limit, status })}`,
    }),
    payout: build.query<PayoutView, { businessId: string; payoutId: string }>({
      providesTags: ["Payouts"],
      query: ({ businessId, payoutId }) =>
        `/businesses/${businessId}/payouts/${payoutId}`,
    }),
    payouts: build.query<
      {
        next: null | string;
        /** The provider paying the shop out itself, through its own account. */
        own: null | PaymentProviderName;
        payouts: PayoutRow[];
      } & PayoutsPending,
      { after?: string; limit?: number; businessId: string }
    >({
      providesTags: ["Payouts"],
      query: ({ after, limit, businessId }) =>
        `/businesses/${businessId}/payouts${query({ after, limit })}`,
    }),
  }),
});

export const {
  useChooseLateMutation,
  useIssueQuery,
  useIssuesQuery,
  usePayoutQuery,
  usePayoutsQuery,
} = paymentsApi;

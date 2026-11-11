import type {
  BankBusinessRow,
  BankExport,
  BankReport,
  BankSession,
  ConsoleSignInStep,
} from "@omari/core";

import { apiSlice } from "./api-slice";

const post = (url: string, body?: unknown) => ({
  ...(body === undefined ? {} : { body }),
  method: "POST",
  url,
});

/** What a finished sign-in answers: the session, marked as done. */
export type BankSignedIn = BankSession & { step: "DONE" };

// The bank realm's calls (design 7.28). They go to this host's /api like
// every other, and carry the bank realm's own cookie.
// RTK Query spells "takes no argument" as void.
/* eslint-disable @typescript-eslint/no-invalid-void-type */
export const bankApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    // Reading a business is written down for its owner each time: never
    // kept, so a page opened again is a read again, and an ended
    // authorisation is refused at once.
    bankBusiness: build.query<BankBusinessRow & { since: string }, string>({
      keepUnusedDataFor: 0,
      query: (businessId) => `/bank/businesses/${businessId}`,
    }),
    // Opening the report is a read the owner sees: asked for, never kept.
    bankReport: build.query<
      BankReport,
      { businessId: string; reference?: string }
    >({
      keepUnusedDataFor: 0,
      query: ({ businessId, reference }) => ({
        params: reference ? { reference } : {},
        url: `/bank/businesses/${businessId}/report`,
      }),
    }),
    exportBankReport: build.mutation<
      BankExport,
      { businessId: string; format: "CSV" | "PRINT"; reference?: string }
    >({
      query: ({ businessId, ...body }) =>
        post(`/bank/businesses/${businessId}/report/export`, body),
    }),
    bankBusinesses: build.query<{ businesses: BankBusinessRow[] }, void>({
      query: () => "/bank/businesses",
    }),
    bankMe: build.query<BankSession, void>({
      query: () => "/bank/auth/me",
    }),
    bankSetup: build.mutation<null, { password: string; token: string }>({
      query: (body) => post("/bank/auth/setup", body),
    }),
    bankSignIn: build.mutation<
      BankSignedIn | ConsoleSignInStep,
      { code?: string; email: string; password: string }
    >({
      query: (body) => post("/bank/auth/sign-in", body),
      async onQueryStarted(_credentials, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled.catch(() => ({ data: null }));
        if (data?.step !== "DONE") return;
        const { csrfToken, user } = data;
        // The session starts here: later calls find its CSRF token in `bankMe`.
        void dispatch(
          bankApi.util.upsertQueryData("bankMe", undefined, {
            csrfToken,
            user,
          }),
        );
      },
    }),
    bankSignOut: build.mutation<null, void>({
      query: () => post("/bank/auth/sign-out"),
      async onQueryStarted(_nothing, { dispatch, queryFulfilled }) {
        await queryFulfilled.catch(() => undefined);
        dispatch(apiSlice.util.resetApiState());
      },
    }),
  }),
});
/* eslint-enable @typescript-eslint/no-invalid-void-type */

export const {
  useExportBankReportMutation,
  useLazyBankReportQuery,
  useBankBusinessQuery,
  useBankBusinessesQuery,
  useBankMeQuery,
  useBankSetupMutation,
  useBankSignInMutation,
  useBankSignOutMutation,
} = bankApi;

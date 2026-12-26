import type {
  LegalDocumentView,
  OtpSent,
  SignedInBrowser,
  SignInResult,
  SignInSecurity,
  WebSession,
} from "@omari/core";

import { humanHeaders } from "@/lib/human";

import { apiSlice } from "./api-slice";

export interface WebCredentials {
  code?: string;
  /** What `useHuman` gave, where the form is checked. */
  human?: string | undefined;
  password: string;
  phone: string;
}

// `void` is how RTK Query spells "this endpoint takes no argument".
/* eslint-disable @typescript-eslint/no-invalid-void-type */
export const authApi = apiSlice.injectEndpoints({
  endpoints: (build) => ({
    /** Who is signed in, and the CSRF token their requests carry. 401 when nobody is. */
    me: build.query<WebSession, void>({ query: () => "/auth/me" }),
    signIn: build.mutation<SignInResult<WebSession>, WebCredentials>({
      query: ({ human, ...body }) => ({
        body,
        headers: humanHeaders(human),
        method: "POST",
        url: "/auth/web/sign-in",
      }),
      async onQueryStarted(_credentials, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled.catch(() => ({ data: null }));
        if (data?.step !== "DONE") return;
        const { step: _step, ...session } = data;
        // The session starts here: later calls find its CSRF token in `me`.
        void dispatch(authApi.util.upsertQueryData("me", undefined, session));
      },
    }),
    /** Texts the code that proves a number, to someone signing up. */
    requestSignUpCode: build.mutation<
      OtpSent,
      { human: string | undefined; phone: string }
    >({
      query: ({ human, phone }) => ({
        body: { phone, purpose: "SIGN_UP" },
        headers: humanHeaders(human),
        method: "POST",
        url: "/auth/otp",
      }),
    }),
    /** Creates the account and signs this browser in, with the one code. */
    signUp: build.mutation<WebSession, Required<Omit<WebCredentials, "human">>>(
      {
        query: (body) => ({ body, method: "POST", url: "/auth/web/sign-up" }),
        async onQueryStarted(_credentials, { dispatch, queryFulfilled }) {
          const { data } = await queryFulfilled.catch(() => ({ data: null }));
          // The session starts here: later calls find its CSRF token in `me`.
          if (data)
            void dispatch(authApi.util.upsertQueryData("me", undefined, data));
        },
      },
    ),
    /** What this person is asked for when signing in, which is theirs to choose. */
    signInSecurity: build.query<SignInSecurity, void>({
      query: () => "/auth/security",
    }),
    changeSignInSecurity: build.mutation<null, SignInSecurity>({
      query: (body) => ({ body, method: "PUT", url: "/auth/security" }),
      async onQueryStarted(chosen, { dispatch, queryFulfilled }) {
        const saved = await queryFulfilled.then(
          () => true,
          () => false,
        );
        if (saved)
          void dispatch(
            authApi.util.upsertQueryData("signInSecurity", undefined, chosen),
          );
      },
    }),
    /** The browsers this person is signed in on. */
    browsers: build.query<SignedInBrowser[], void>({
      query: () => "/auth/browsers",
      transformResponse: (body: { browsers: SignedInBrowser[] }) =>
        body.browsers,
    }),
    /** After a fresh code. Signs every other phone and browser out. */
    changePassword: build.mutation<null, string>({
      query: (password) => ({
        body: { password },
        method: "PUT",
        url: "/auth/password",
      }),
    }),
    signOutOtherBrowsers: build.mutation<null, void>({
      query: () => ({ method: "POST", url: "/auth/browsers/sign-out-others" }),
    }),
    /** The terms in force, whose version starting a business accepts. */
    terms: build.query<LegalDocumentView, void>({
      query: () => "/legal/terms",
    }),
    signOut: build.mutation<null, void>({
      query: () => ({ method: "POST", url: "/auth/sign-out" }),
      async onQueryStarted(_nothing, { dispatch, queryFulfilled }) {
        await queryFulfilled.catch(() => undefined);
        // Nothing of the signed-out person stays in this tab.
        dispatch(apiSlice.util.resetApiState());
      },
    }),
  }),
});

/* eslint-enable @typescript-eslint/no-invalid-void-type */

export const {
  useBrowsersQuery,
  useChangePasswordMutation,
  useSignOutOtherBrowsersMutation,
  useChangeSignInSecurityMutation,
  useSignInSecurityQuery,
  useMeQuery,
  useRequestSignUpCodeMutation,
  useSignInMutation,
  useSignOutMutation,
  useSignUpMutation,
  useTermsQuery,
} = authApi;

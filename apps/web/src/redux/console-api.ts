import type {
  AnnouncementInput,
  AnnouncementRow,
  AuthenticatorSecret,
  BusinessCategory,
  BusinessRegistration,
  BusinessStatus,
  ConsoleSession,
  ConsoleSignInStep,
  GeoPoint,
  DeviceStatus,
  DocumentKind,
  LegalKind,
  CollectionMode,
  CollectionRow,
  MemberRole,
  MembershipStatus,
  OnboardingStep,
  OperatorPermission,
  PayerNetwork,
  VerificationCheckKind,
  ConsoleWaiting,
  ExceptionCaseView,
  ExceptionQueueRow,
  ReconciliationItemView,
  ReconciliationRunView,
  WalletCaseView,
  SenderIdQueueRow,
  PilotMeasuresView,
  PlatformReport,
  PlanInput,
  PlanRow,
  RevenueView,
  StalePhoneRow,
  SubscriptionStatus,
  SmsPackRow,
  WalletQueueRow,
  SignedInBrowser,
  SiteContact,
  SupportQueueRow,
  SmsOverview,
  SmsRoute,
  SmsUsagePage,
} from "@omari/core";

import { humanHeaders } from "@/lib/human";

import { apiSlice, paged } from "./api-slice";

export interface QueueRow {
  businessId: string;
  category: BusinessCategory;
  name: string;
  registration: BusinessRegistration;
  status: BusinessStatus;
  submissions: number;
  submittedAt: string;
}

export interface CaseView {
  branch: {
    digitalAddress: null | string;
    location: null | string;
    name: string;
    point: GeoPoint | null;
  } | null;
  business: {
    category: BusinessCategory;
    id: string;
    merchantCode: string;
    name: string;
    registration: BusinessRegistration;
    status: BusinessStatus;
    tin: null | string;
  };
  checks: {
    at: string;
    by: null | string;
    detail: null | string;
    kind: string;
    passed: boolean;
  }[];
  documents: {
    contentType: string;
    current: boolean;
    id: string;
    kind: DocumentKind;
    size: number;
    uploadedAt: string;
  }[];
  ghanaCard: null | string;
  ownerName: null | string;
  ownerPhone: null | string;
  reopenedSteps: string[];
  reviewNote: null | string;
  submissions: number;
  submittedAt: null | string;
  wallet: { confirmed: boolean; msisdn: string; network: PayerNetwork } | null;
}

export interface BusinessRow {
  category: BusinessCategory;
  createdAt: string;
  id: string;
  merchantCode: string;
  name: string;
  status: BusinessStatus;
}

export interface BusinessProfile extends BusinessRow {
  activity: {
    action: string;
    at: string;
    by: null | string;
    id: string;
    reason: null | string;
  }[];
  branches: number;
  messages: {
    complaintNotes: { at: string; id: string; note: string }[];
    complaints: number;
    stopped: null | { at: string; reason: string };
  };
  ownerChangePending: boolean;
  phones: number;
  plan: { id: string; name: string };
  registration: BusinessRegistration;
  sms: { allowance: number; left: number; own: boolean };
  subscription: { paidThrough: null | string; status: SubscriptionStatus };
  staff: number;
}

export interface BusinessRecord {
  branches: { location: null | string; name: string; status: string }[];
  phones: {
    appVersion: null | string;
    code: string;
    lastSeenAt: null | string;
    name: null | string;
    status: DeviceStatus;
  }[];
  staff: {
    locked: boolean;
    name: null | string;
    personId: string;
    phone: string;
    role: MemberRole;
    status: MembershipStatus;
  }[];
  wallet: { confirmed: boolean; msisdn: string; network: PayerNetwork } | null;
}

export interface SettingRow {
  default: number;
  description: string;
  key: string;
  max: number;
  min: number;
  updatedAt: null | string;
  value: number;
}

export interface AuditRow {
  action: string;
  actorId: null | string;
  actorType: "OPERATOR" | "PERSON" | "SYSTEM";
  after: unknown;
  before: unknown;
  businessId: null | string;
  id: string;
  occurredAt: string;
  realm: string;
  reason: null | string;
  resourceId: null | string;
  resourceType: string;
}

export interface OperatorRow {
  email: string;
  id: string;
  name: string;
  photoUrl: null | string;
  roleId: string;
  roleName: string;
  status: "ACTIVE" | "DEACTIVATED" | "INVITED";
  twoFactor: boolean;
}

export interface RoleRow {
  id: string;
  name: string;
  operators: number;
  permissions: OperatorPermission[];
  system: boolean;
}

export interface LegalVersionRow {
  acceptances: number;
  id: string;
  inForce: boolean;
  kind: LegalKind;
  publishedAt: string;
  publishedBy: null | string;
  version: string;
}

export type ConsoleSignedIn = { step: "DONE" } & ConsoleSession;

const query = (values: Record<string, number | string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value) params.set(key, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
};

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: [
    "Announcements",
    "Collection",
    "SenderIds",
    "Sms",
    "SmsPacks",
    "Plans",
    "Revenue",
    "Wallets",
    "Exceptions",
    "Reconciliation",
    "Queue",
    "Case",
    "ConsoleBusinesses",
    "ConsoleBusiness",
    "Settings",
    "Support",
    "Operators",
    "Roles",
    "Audit",
    "Legal",
  ],
});

const post = (url: string, body?: unknown) => ({
  ...(body === undefined ? {} : { body }),
  method: "POST",
  url,
});

// `void` is how RTK Query spells "this endpoint takes no argument".
/* eslint-disable @typescript-eslint/no-invalid-void-type */
export const consoleApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    addCheck: build.mutation<
      null,
      {
        businessId: string;
        check: {
          detail?: string;
          kind: VerificationCheckKind;
          passed: boolean;
        };
      }
    >({
      invalidatesTags: ["Case"],
      query: ({ businessId, check }) =>
        post(`/console/verification/${businessId}/checks`, check),
    }),
    audit: build.query<
      { entries: AuditRow[]; next: null | string },
      {
        action?: string;
        actorId?: string;
        after?: string;
        limit?: number;
        businessId?: string;
      }
    >({
      providesTags: ["Audit"],
      query: (filter) => `/console/audit${query(filter)}`,
    }),
    businessProfile: build.query<BusinessProfile, string>({
      providesTags: ["ConsoleBusiness"],
      query: (businessId) => `/console/businesses/${businessId}`,
    }),
    changeOperator: build.mutation<
      null,
      { active: boolean; id: string; roleId: string }
    >({
      invalidatesTags: ["Operators", "Roles"],
      query: ({ id, ...body }) => ({
        body,
        method: "PUT",
        url: `/console/operators/${id}`,
      }),
    }),
    /** Whose account takes each business's mobile money. */
    collection: build.query<
      { businesses: CollectionRow[]; next: null | string },
      {
        after?: string;
        limit?: number;
        mode?: CollectionMode;
        search?: string;
      }
    >({
      providesTags: ["Collection"],
      query: (filter) => `/console/collection${query(filter)}`,
    }),
    setCollection: build.mutation<
      null,
      { businessId: string; mode: CollectionMode; reason: string }
    >({
      invalidatesTags: ["Collection"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "PUT",
        url: `/console/collection/${businessId}`,
      }),
    }),
    changeSetting: build.mutation<null, { key: string; value: number }>({
      invalidatesTags: ["Settings"],
      query: ({ key, value }) => ({
        body: { value },
        method: "PUT",
        url: `/console/settings/${key}`,
      }),
    }),
    confirmOwnerChange: build.mutation<null, string>({
      invalidatesTags: ["ConsoleBusiness"],
      query: (businessId) =>
        post(`/console/businesses/${businessId}/ownership-transfer/confirm`),
    }),
    consoleBusinesses: build.query<
      { businesses: BusinessRow[]; next: null | string },
      { after?: string; limit?: number; search?: string; status?: string }
    >({
      providesTags: ["ConsoleBusinesses"],
      query: (filter) => `/console/businesses${query(filter)}`,
    }),
    /** An operator's own authenticator: the secret to add, then its first code. */
    startAuthenticator: build.mutation<
      AuthenticatorSecret,
      { password: string }
    >({
      query: (body) => post("/console/auth/authenticator", body),
    }),
    confirmAuthenticator: build.mutation<
      { recoveryCodes: string[] },
      { code: string }
    >({
      invalidatesTags: ["Operators"],
      query: (body) => post("/console/auth/authenticator/confirm", body),
    }),
    removeAuthenticator: build.mutation<
      null,
      { code: string; password: string }
    >({
      invalidatesTags: ["Operators"],
      query: (body) => post("/console/auth/authenticator/remove", body),
    }),
    consoleMe: build.query<ConsoleSession, void>({
      query: () => "/console/auth/me",
    }),
    changeOperatorPassword: build.mutation<
      null,
      { code?: string; newPassword: string; password: string }
    >({
      query: (body) => ({ body, method: "PUT", url: "/console/auth/password" }),
    }),
    changeOperatorEmail: build.mutation<
      null,
      { code?: string; newEmail: string; password: string }
    >({
      invalidatesTags: ["Operators"],
      query: (body) => ({ body, method: "PUT", url: "/console/auth/email" }),
    }),
    operatorBrowsers: build.query<SignedInBrowser[], void>({
      query: () => "/console/auth/browsers",
      transformResponse: (body: { browsers: SignedInBrowser[] }) =>
        body.browsers,
    }),
    /** Omari's own accounts at the SMS providers, and the month's totals. */
    smsOverview: build.query<SmsOverview, void>({
      providesTags: ["Sms"],
      query: () => "/console/sms",
    }),
    smsUsage: build.query<
      SmsUsagePage,
      { limit: number; page: number; search?: string }
    >({
      providesTags: ["Sms"],
      query: (page) => `/console/sms/usage${query(page)}`,
    }),
    changeSmsRoute: build.mutation<null, SmsRoute>({
      invalidatesTags: ["Sms"],
      query: (body) => ({ body, method: "PUT", url: "/console/sms/route" }),
    }),
    /** The body is the picture itself. */
    setOperatorPhoto: build.mutation<null, File>({
      query: (file) => ({
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
        method: "PUT",
        url: "/console/auth/photo",
      }),
    }),
    removeOperatorPhoto: build.mutation<null, void>({
      query: () => post("/console/auth/photo/remove"),
    }),
    renameOperator: build.mutation<null, string>({
      invalidatesTags: ["Operators"],
      query: (name) => ({
        body: { name },
        method: "PUT",
        url: "/console/auth/profile",
      }),
    }),
    saveSiteContact: build.mutation<null, SiteContact>({
      invalidatesTags: ["Settings"],
      query: (body) => ({ body, method: "PUT", url: "/console/site-contact" }),
    }),
    signOutOtherOperatorBrowsers: build.mutation<null, void>({
      query: () => post("/console/auth/browsers/sign-out-others"),
    }),
    supportQueue: build.query<
      { more: boolean; requests: SupportQueueRow[] },
      boolean
    >({
      providesTags: ["Support"],
      query: (answered) => `/console/support${answered ? "?answered=1" : ""}`,
    }),
    answerSupport: build.mutation<
      null,
      { businessId: string; id: string; reply: string }
    >({
      invalidatesTags: ["Support"],
      query: ({ businessId, id, reply }) =>
        post(`/console/support/${businessId}/${id}/reply`, { reply }),
    }),
    siteContact: build.query<null | SiteContact, void>({
      providesTags: ["Settings"],
      query: () => "/console/site-contact",
      transformResponse: (body: { contact: null | SiteContact }) =>
        body.contact,
    }),
    consoleSetup: build.mutation<null, { password: string; token: string }>({
      query: (body) => post("/console/auth/setup", body),
    }),
    consoleSignIn: build.mutation<
      ConsoleSignedIn | ConsoleSignInStep,
      {
        code?: string;
        email: string;
        human?: string | undefined;
        password: string;
      }
    >({
      query: ({ human, ...body }) => ({
        ...post("/console/auth/sign-in", body),
        headers: humanHeaders(human),
      }),
      async onQueryStarted(_credentials, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled.catch(() => ({ data: null }));
        if (data?.step !== "DONE") return;
        const { csrfToken, operator } = data;
        // The session starts here: later calls find its CSRF token in `consoleMe`.
        void dispatch(
          consoleApi.util.upsertQueryData("consoleMe", undefined, {
            csrfToken,
            operator,
          }),
        );
      },
    }),
    consoleSignOut: build.mutation<null, void>({
      query: () => post("/console/auth/sign-out"),
      async onQueryStarted(_nothing, { dispatch, queryFulfilled }) {
        await queryFulfilled.catch(() => undefined);
        dispatch(apiSlice.util.resetApiState());
      },
    }),
    createOperator: build.mutation<
      { id: string; setupToken: string },
      { email: string; name: string; roleId: string }
    >({
      invalidatesTags: ["Operators", "Roles"],
      query: (body) => post("/console/operators", body),
    }),
    decide: build.mutation<
      null,
      | { businessId: string; kind: "approve" | "start" }
      | { businessId: string; kind: "reject"; reason: string }
      | {
          businessId: string;
          kind: "request-information";
          message: string;
          steps: OnboardingStep[];
        }
    >({
      invalidatesTags: [
        "Case",
        "Queue",
        "ConsoleBusinesses",
        "ConsoleBusiness",
      ],
      query: ({ businessId, kind, ...body }) =>
        post(
          `/console/verification/${businessId}/${kind}`,
          Object.keys(body).length > 0 ? body : undefined,
        ),
    }),
    deleteRole: build.mutation<null, string>({
      invalidatesTags: ["Roles"],
      query: (id) => ({ method: "DELETE", url: `/console/roles/${id}` }),
    }),
    legalText: build.query<{ body: string }, string>({
      query: (id) => `/console/legal/${id}`,
    }),
    legalVersions: build.query<LegalVersionRow[], void>({
      providesTags: ["Legal"],
      query: () => "/console/legal",
      transformResponse: (body: { versions: LegalVersionRow[] }) =>
        body.versions,
    }),
    openRecord: build.mutation<
      BusinessRecord,
      { businessId: string; reason: string }
    >({
      query: ({ businessId, reason }) =>
        post(`/console/businesses/${businessId}/record`, { reason }),
    }),
    operators: build.query<
      { next: null | string; operators: OperatorRow[] },
      { after?: string; limit?: number }
    >({
      providesTags: ["Operators"],
      query: (filter) => `/console/operators${query(filter)}`,
    }),
    publishLegal: build.mutation<
      { id: string },
      { body: string; kind: LegalKind; version: string }
    >({
      invalidatesTags: ["Legal", "Audit"],
      query: (body) => post("/console/legal", body),
    }),
    queue: build.query<{ more: boolean; queue: QueueRow[] }, void>({
      providesTags: ["Queue"],
      query: () => "/console/verification",
      transformResponse: (body: { next: unknown; queue: QueueRow[] }) => ({
        more: body.next !== null,
        queue: body.queue,
      }),
    }),
    waiting: build.query<ConsoleWaiting, void>({
      providesTags: ["Queue", "Wallets", "Support", "Exceptions", "SenderIds"],
      query: () => "/console/waiting",
    }),
    revealCard: build.mutation<{ number: string }, string>({
      query: (businessId) =>
        post(`/console/verification/${businessId}/ghana-card`),
    }),
    roles: build.query<RoleRow[], void>({
      providesTags: ["Roles"],
      query: () => "/console/roles",
      transformResponse: (body: { roles: RoleRow[] }) => body.roles,
    }),
    saveRole: build.mutation<
      { id: string },
      { id?: string; name: string; permissions: OperatorPermission[] }
    >({
      invalidatesTags: ["Roles", "Operators"],
      query: ({ id, ...body }) => ({
        body,
        method: id ? "PUT" : "POST",
        url: `/console/roles${id ? `/${id}` : ""}`,
      }),
    }),
    settings: build.query<SettingRow[], void>({
      providesTags: ["Settings"],
      query: () => "/console/settings",
      transformResponse: (body: { settings: SettingRow[] }) => body.settings,
    }),
    setPersonLocked: build.mutation<
      null,
      { businessId: string; locked: boolean; personId: string; reason: string }
    >({
      query: ({ businessId, locked, personId, reason }) =>
        post(
          `/console/businesses/${businessId}/people/${personId}/${locked ? "lock" : "unlock"}`,
          { reason },
        ),
    }),
    setSuspended: build.mutation<
      null,
      { businessId: string; reason: string; suspended: boolean }
    >({
      invalidatesTags: ["ConsoleBusiness", "ConsoleBusinesses"],
      query: ({ businessId, reason, suspended }) =>
        post(
          `/console/businesses/${businessId}/${suspended ? "suspend" : "reinstate"}`,
          { reason },
        ),
    }),
    decideWallet: build.mutation<
      null,
      {
        accountId: string;
        approve: boolean;
        businessId: string;
        reason: null | string;
      }
    >({
      invalidatesTags: ["Wallets"],
      query: ({ accountId, businessId, ...body }) =>
        post(`/console/wallets/${businessId}/${accountId}/decision`, body),
    }),
    exceptionCase: build.query<
      ExceptionCaseView,
      { businessId: string; id: string }
    >({
      providesTags: ["Exceptions"],
      query: ({ businessId, id }) => `/console/exceptions/${businessId}/${id}`,
    }),
    exceptionQueue: build.query<
      { next: null | string; queue: ExceptionQueueRow[] },
      {
        after?: string;
        limit?: number;
        kind?: string;
        owner?: string;
        status: string;
      }
    >({
      providesTags: ["Exceptions"],
      query: (filter) => `/console/exceptions${query(filter)}`,
    }),
    refundException: build.mutation<
      null,
      { businessId: string; id: string; reason: string }
    >({
      invalidatesTags: ["Exceptions"],
      query: ({ businessId, id, reason }) =>
        post(`/console/exceptions/${businessId}/${id}/refund`, { reason }),
    }),
    resolveException: build.mutation<
      null,
      { businessId: string; id: string; reason: string; resolution: string }
    >({
      invalidatesTags: ["Exceptions"],
      query: ({ businessId, id, ...body }) =>
        post(`/console/exceptions/${businessId}/${id}/resolve`, body),
    }),
    reconciliationRun: build.query<
      { items: ReconciliationItemView[]; run: ReconciliationRunView },
      string
    >({
      providesTags: ["Reconciliation"],
      query: (runId) => `/console/reconciliation/${runId}`,
    }),
    reconciliationRuns: build.query<
      { next: null | string; runs: ReconciliationRunView[] },
      { after?: string; limit?: number }
    >({
      providesTags: ["Reconciliation"],
      query: (page) => `/console/reconciliation${query(page)}`,
    }),
    runReconciliation: build.mutation<ReconciliationRunView, void>({
      invalidatesTags: ["Reconciliation"],
      query: () => post("/console/reconciliation"),
    }),
    walletCase: build.query<
      WalletCaseView,
      { accountId: string; businessId: string }
    >({
      providesTags: ["Wallets"],
      query: ({ accountId, businessId }) =>
        `/console/wallets/${businessId}/${accountId}`,
    }),
    decideSenderId: build.mutation<
      null,
      {
        approve: boolean;
        businessId: string;
        id: string;
        reason: null | string;
      }
    >({
      invalidatesTags: ["SenderIds"],
      query: ({ businessId, id, ...body }) =>
        post(`/console/sender-ids/${businessId}/${id}/decision`, body),
    }),
    pauseMessages: build.mutation<
      null,
      { businessId: string; paused: boolean; reason: string }
    >({
      invalidatesTags: ["ConsoleBusiness"],
      query: ({ businessId, ...body }) =>
        post(`/console/businesses/${businessId}/messages`, body),
    }),
    recordSmsComplaint: build.mutation<
      { id: string },
      { businessId: string; note: string }
    >({
      invalidatesTags: ["ConsoleBusiness"],
      query: ({ businessId, note }) =>
        post(`/console/businesses/${businessId}/sms-complaints`, { note }),
    }),
    grantSmsCredits: build.mutation<
      null,
      { businessId: string; credits: number; reason: string }
    >({
      query: ({ businessId, ...body }) =>
        post(`/console/businesses/${businessId}/sms-credits`, body),
    }),
    saveSmsPack: build.mutation<
      { id: string },
      {
        active: boolean;
        credits: number;
        id?: string;
        name: string;
        position: number;
        /** Pesewas. */
        price: string;
      }
    >({
      invalidatesTags: ["SmsPacks"],
      query: ({ id, ...body }) =>
        id
          ? { body, method: "PUT", url: `/console/sms-packs/${id}` }
          : post("/console/sms-packs", body),
    }),
    moveToPlan: build.mutation<
      null,
      { businessId: string; planId: string; reason: string }
    >({
      invalidatesTags: ["ConsoleBusiness", "Plans"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "PUT",
        url: `/console/businesses/${businessId}/plan`,
      }),
    }),
    setSmsAllowance: build.mutation<
      null,
      { allowance: null | number; businessId: string; reason: string }
    >({
      invalidatesTags: ["ConsoleBusiness"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "PUT",
        url: `/console/businesses/${businessId}/sms-allowance`,
      }),
    }),
    giveSubscriptionTime: build.mutation<
      null,
      { businessId: string; days: number; reason: string }
    >({
      invalidatesTags: ["ConsoleBusiness"],
      query: ({ businessId, ...body }) =>
        post(`/console/businesses/${businessId}/subscription/time`, body),
    }),
    recordSubscriptionPayment: build.mutation<
      null,
      { businessId: string; reason: string }
    >({
      invalidatesTags: ["ConsoleBusiness"],
      query: ({ businessId, reason }) =>
        post(`/console/businesses/${businessId}/subscription/payments`, {
          reason,
        }),
    }),
    pilotMeasures: build.query<PilotMeasuresView, void>({
      query: () => "/console/pilot",
    }),
    stalePhones: build.query<{ more: boolean; phones: StalePhoneRow[] }, void>({
      query: () => "/console/phones/stale",
      transformResponse: (body: {
        next: unknown;
        phones: StalePhoneRow[];
      }) => ({ more: body.next !== null, phones: body.phones }),
    }),
    platformReport: build.query<PlatformReport, { from: string; to: string }>({
      // Figures move as sales arrive: the report is read again each time it is opened.
      keepUnusedDataFor: 0,
      query: (period) =>
        `/console/reports/platform?${new URLSearchParams(period).toString()}`,
    }),
    revenue: build.query<RevenueView, void>({
      providesTags: ["Revenue"],
      query: () => "/console/revenue",
    }),
    announcements: build.query<
      { announcements: AnnouncementRow[]; next: null | string },
      { after?: string; limit?: number }
    >({
      providesTags: ["Announcements"],
      query: ({ after, limit }) =>
        `/console/announcements${paged(after, limit)}`,
    }),
    publishAnnouncement: build.mutation<
      { businesses: number },
      AnnouncementInput
    >({
      invalidatesTags: ["Announcements", "Audit"],
      query: (body) => post("/console/announcements", body),
    }),
    withdrawAnnouncement: build.mutation<null, string>({
      invalidatesTags: ["Announcements", "Audit"],
      query: (id) => post(`/console/announcements/${id}/withdraw`),
    }),
    plans: build.query<{ plans: PlanRow[] }, void>({
      providesTags: ["Plans"],
      query: () => "/console/plans",
    }),
    savePlan: build.mutation<
      { id: string },
      Omit<PlanInput, "price"> & {
        id?: string;
        /** Pesewas. */
        price: string;
      }
    >({
      invalidatesTags: ["Plans", "ConsoleBusiness"],
      query: ({ id, ...body }) =>
        id
          ? { body, method: "PUT", url: `/console/plans/${id}` }
          : post("/console/plans", body),
    }),
    smsPacks: build.query<{ packs: SmsPackRow[] }, void>({
      providesTags: ["SmsPacks"],
      query: () => "/console/sms-packs",
    }),
    senderIdQueue: build.query<
      { more: boolean; queue: SenderIdQueueRow[] },
      void
    >({
      providesTags: ["SenderIds"],
      query: () => "/console/sender-ids",
    }),
    walletQueue: build.query<{ more: boolean; queue: WalletQueueRow[] }, void>({
      providesTags: ["Wallets"],
      query: () => "/console/wallets",
      transformResponse: (body: {
        next: unknown;
        queue: WalletQueueRow[];
      }) => ({ more: body.next !== null, queue: body.queue }),
    }),
    verificationCase: build.query<CaseView, string>({
      providesTags: ["Case"],
      query: (businessId) => `/console/verification/${businessId}`,
    }),
  }),
});
/* eslint-enable @typescript-eslint/no-invalid-void-type */

export const {
  useAnswerSupportMutation,
  useSupportQueueQuery,
  useChangeOperatorEmailMutation,
  useChangeOperatorPasswordMutation,
  useOperatorBrowsersQuery,
  useChangeSmsRouteMutation,
  useRemoveOperatorPhotoMutation,
  useRenameOperatorMutation,
  useSetOperatorPhotoMutation,
  useSmsOverviewQuery,
  useSmsUsageQuery,
  useSaveSiteContactMutation,
  useSignOutOtherOperatorBrowsersMutation,
  useSiteContactQuery,
  useConfirmAuthenticatorMutation,
  useRemoveAuthenticatorMutation,
  useStartAuthenticatorMutation,
  useExceptionCaseQuery,
  useExceptionQueueQuery,
  useRefundExceptionMutation,
  useResolveExceptionMutation,
  useReconciliationRunQuery,
  useReconciliationRunsQuery,
  useRunReconciliationMutation,
  useDecideWalletMutation,
  useWalletCaseQuery,
  useDecideSenderIdMutation,
  useSenderIdQueueQuery,
  useGrantSmsCreditsMutation,
  usePauseMessagesMutation,
  useRecordSmsComplaintMutation,
  useSaveSmsPackMutation,
  useSmsPacksQuery,
  useMoveToPlanMutation,
  useSetSmsAllowanceMutation,
  useGiveSubscriptionTimeMutation,
  useRecordSubscriptionPaymentMutation,
  useAnnouncementsQuery,
  usePublishAnnouncementMutation,
  useWithdrawAnnouncementMutation,
  usePlansQuery,
  useSetPersonLockedMutation,
  usePilotMeasuresQuery,
  usePlatformReportQuery,
  useRevenueQuery,
  useStalePhonesQuery,
  useSavePlanMutation,
  useWalletQueueQuery,
  useAddCheckMutation,
  useAuditQuery,
  useBusinessProfileQuery,
  useChangeOperatorMutation,
  useChangeSettingMutation,
  useCollectionQuery,
  useSetCollectionMutation,
  useConfirmOwnerChangeMutation,
  useConsoleBusinessesQuery,
  useConsoleMeQuery,
  useConsoleSetupMutation,
  useConsoleSignInMutation,
  useConsoleSignOutMutation,
  useCreateOperatorMutation,
  useDecideMutation,
  useDeleteRoleMutation,
  useLegalTextQuery,
  useLegalVersionsQuery,
  useOpenRecordMutation,
  useOperatorsQuery,
  usePublishLegalMutation,
  useQueueQuery,
  useRevealCardMutation,
  useRolesQuery,
  useSaveRoleMutation,
  useSettingsQuery,
  useSetSuspendedMutation,
  useVerificationCaseQuery,
  useWaitingQuery,
} = consoleApi;

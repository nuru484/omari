import type {
  AuditActorKind,
  AuditEntryView,
  BankAccessView,
  BankAuthoriseInput,
  BankReadView,
  SuppliedDocumentView,
  BranchView,
  DeviceView,
  GeoPoint,
  InvitationView,
  MemberRole,
  MembershipStatus,
  MembershipView,
  OtpSent,
  PayCodeView,
  PayerNetwork,
  PlaceNear,
  StaffView,
  SubscriptionView,
  WalletView,
} from "@omari/core";

import { apiSlice } from "./api-slice";

export interface BranchInput {
  digitalAddress: null | string;
  location: string;
  name: string;
  point: GeoPoint | null;
}

export interface StaffInput {
  allBranches: boolean;
  branchIds: string[];
  name: string;
  role: Exclude<MemberRole, "OWNER">;
}

const tagged = apiSlice.enhanceEndpoints({
  addTagTypes: [
    "Memberships",
    "Branches",
    "Staff",
    "Invitations",
    "Devices",
    "Wallet",
    "PayCode",
    "Subscription",
    "BankAccess",
    "BankDocuments",
  ],
});

// A business has few of each of these, so a list is its first page of 100.
// `void` is how RTK Query spells "this endpoint takes no argument".
/* eslint-disable @typescript-eslint/no-invalid-void-type */
export const businessApi = tagged.injectEndpoints({
  endpoints: (build) => ({
    subscription: build.query<SubscriptionView, string>({
      providesTags: ["Subscription"],
      query: (businessId) => `/businesses/${businessId}/subscription`,
    }),
    auditTrail: build.query<
      { entries: AuditEntryView[]; next: null | string },
      {
        action?: string;
        after?: string;
        businessId: string;
        who?: AuditActorKind;
      }
    >({
      query: ({ businessId, ...filter }) => {
        const params = new URLSearchParams(filter).toString();
        return `/businesses/${businessId}/audit${params ? `?${params}` : ""}`;
      },
    }),
    cancelWalletChange: build.mutation<WalletView, string>({
      invalidatesTags: ["Wallet"],
      query: (businessId) => ({
        method: "POST",
        url: `/businesses/${businessId}/wallet/change/cancel`,
      }),
    }),
    confirmWalletChange: build.mutation<
      WalletView,
      { businessId: string; code: string }
    >({
      invalidatesTags: ["Wallet"],
      query: ({ businessId, code }) => ({
        body: { code },
        method: "POST",
        url: `/businesses/${businessId}/wallet/change/confirm`,
      }),
    }),
    requestWalletChange: build.mutation<
      OtpSent,
      { businessId: string; msisdn: string; network: PayerNetwork }
    >({
      invalidatesTags: ["Wallet"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/wallet/change`,
      }),
    }),
    payCode: build.query<PayCodeView, { branchId: string; businessId: string }>(
      {
        providesTags: ["PayCode"],
        query: ({ branchId, businessId }) =>
          `/businesses/${businessId}/branches/${branchId}/pay-code`,
      },
    ),
    rotatePayCode: build.mutation<
      PayCodeView,
      { branchId: string; businessId: string }
    >({
      invalidatesTags: ["PayCode"],
      query: ({ branchId, businessId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/branches/${branchId}/pay-code/rotate`,
      }),
    }),
    // Documents the business supplies to its banks itself.
    bankDocuments: build.query<{ documents: SuppliedDocumentView[] }, string>({
      providesTags: ["BankDocuments"],
      query: (businessId) => `/businesses/${businessId}/bank-documents`,
    }),
    supplyBankDocument: build.mutation<
      SuppliedDocumentView,
      { businessId: string; file: File; title: string }
    >({
      invalidatesTags: ["BankDocuments"],
      // The body is the file itself; the API reads what it is from its bytes.
      query: ({ businessId, file, title }) => ({
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
        method: "PUT",
        params: { title },
        url: `/businesses/${businessId}/bank-documents`,
      }),
    }),
    removeBankDocument: build.mutation<
      null,
      { businessId: string; id: string }
    >({
      invalidatesTags: ["BankDocuments"],
      query: ({ businessId, id }) => ({
        method: "POST",
        url: `/businesses/${businessId}/bank-documents/${id}/remove`,
      }),
    }),
    // Bank access (design 7.28): who may see the business's records.
    bankAccess: build.query<BankAccessView, string>({
      providesTags: ["BankAccess"],
      query: (businessId) => `/businesses/${businessId}/bank-access`,
    }),
    authoriseBank: build.mutation<
      { id: string },
      { businessId: string } & BankAuthoriseInput
    >({
      invalidatesTags: ["BankAccess"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "POST",
        url: `/businesses/${businessId}/bank-access`,
      }),
    }),
    endBankAccess: build.mutation<null, { businessId: string; id: string }>({
      invalidatesTags: ["BankAccess"],
      query: ({ businessId, id }) => ({
        method: "POST",
        url: `/businesses/${businessId}/bank-access/${id}/end`,
      }),
    }),
    bankReads: build.query<
      { next: null | string; reads: BankReadView[] },
      { after?: string; businessId: string }
    >({
      query: ({ after, businessId }) => ({
        params: after ? { after } : {},
        url: `/businesses/${businessId}/bank-access/reads`,
      }),
    }),
    wallet: build.query<WalletView, string>({
      providesTags: ["Wallet"],
      query: (businessId) => `/businesses/${businessId}/wallet`,
    }),
    approveDevice: build.mutation<
      DeviceView,
      { businessId: string; deviceId: string }
    >({
      invalidatesTags: ["Devices"],
      query: ({ businessId, deviceId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/devices/${deviceId}/approve`,
      }),
    }),
    branches: build.query<BranchView[], string>({
      providesTags: ["Branches"],
      query: (businessId) => `/businesses/${businessId}/branches`,
      transformResponse: (body: { branches: BranchView[] }) => body.branches,
    }),
    cancelInvitation: build.mutation<
      null,
      { businessId: string; invitationId: string }
    >({
      invalidatesTags: ["Invitations"],
      query: ({ businessId, invitationId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/invitations/${invitationId}/cancel`,
      }),
    }),
    closeBranch: build.mutation<
      BranchView,
      { branchId: string; businessId: string }
    >({
      invalidatesTags: ["Branches"],
      query: ({ branchId, businessId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/branches/${branchId}/close`,
      }),
    }),
    devices: build.query<DeviceView[], string>({
      providesTags: ["Devices"],
      query: (businessId) => `/businesses/${businessId}/devices`,
      transformResponse: (body: { devices: DeviceView[] }) => body.devices,
    }),
    invitations: build.query<InvitationView[], string>({
      providesTags: ["Invitations"],
      query: (businessId) => `/businesses/${businessId}/invitations`,
      transformResponse: (body: { invitations: InvitationView[] }) =>
        body.invitations,
    }),
    inviteStaff: build.mutation<
      InvitationView,
      { businessId: string; input: { phone: string } & StaffInput }
    >({
      invalidatesTags: ["Invitations"],
      query: ({ businessId, input }) => ({
        body: input,
        method: "POST",
        url: `/businesses/${businessId}/invitations`,
      }),
    }),
    // What anyone may know before signing in; Help reads its number to call.
    appConfig: build.query<{ supportPhone: null | string }, void>({
      query: () => "/app-config",
    }),
    memberships: build.query<MembershipView[], void>({
      providesTags: ["Memberships"],
      query: () => "/me/businesses",
      transformResponse: (body: { businesses: MembershipView[] }) =>
        body.businesses,
    }),
    renameDevice: build.mutation<
      DeviceView,
      { businessId: string; deviceId: string; name: string }
    >({
      invalidatesTags: ["Devices"],
      query: ({ businessId, deviceId, name }) => ({
        body: { name },
        method: "PUT",
        url: `/businesses/${businessId}/devices/${deviceId}`,
      }),
    }),
    requestStepUp: build.mutation<OtpSent, void>({
      query: () => ({ method: "POST", url: "/auth/step-up" }),
    }),
    resetPin: build.mutation<
      null,
      { businessId: string; membershipId: string }
    >({
      invalidatesTags: ["Staff"],
      query: ({ businessId, membershipId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/staff/${membershipId}/pin-reset`,
      }),
    }),
    revokeDevice: build.mutation<
      DeviceView,
      { businessId: string; deviceId: string }
    >({
      invalidatesTags: ["Devices"],
      query: ({ businessId, deviceId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/devices/${deviceId}/revoke`,
      }),
    }),
    /** The name of the place at a point, when the map service knows one. */
    placeNear: build.query<PlaceNear, GeoPoint>({
      query: ({ latitude, longitude }) =>
        `/places/near?latitude=${String(latitude)}&longitude=${String(longitude)}`,
    }),
    saveBranch: build.mutation<
      BranchView,
      { branchId?: string; businessId: string; input: BranchInput }
    >({
      invalidatesTags: ["Branches"],
      query: ({ branchId, businessId, input }) => ({
        body: input,
        method: branchId ? "PUT" : "POST",
        url: `/businesses/${businessId}/branches${branchId ? `/${branchId}` : ""}`,
      }),
    }),
    setStanding: build.mutation<
      null,
      { businessId: string; membershipId: string; status: MembershipStatus }
    >({
      invalidatesTags: ["Staff"],
      query: ({ businessId, membershipId, status }) => ({
        body: { status },
        method: "PUT",
        url: `/businesses/${businessId}/staff/${membershipId}/standing`,
      }),
    }),
    staff: build.query<StaffView[], string>({
      providesTags: ["Staff"],
      query: (businessId) => `/businesses/${businessId}/staff`,
      transformResponse: (body: { staff: StaffView[] }) => body.staff,
    }),
    updateStaff: build.mutation<
      StaffView,
      { businessId: string; input: StaffInput; membershipId: string }
    >({
      invalidatesTags: ["Staff"],
      query: ({ businessId, input, membershipId }) => ({
        body: input,
        method: "PUT",
        url: `/businesses/${businessId}/staff/${membershipId}`,
      }),
    }),
    verifyStepUp: build.mutation<null, string>({
      query: (code) => ({
        body: { code },
        method: "POST",
        url: "/auth/step-up/verify",
      }),
    }),
  }),
});
/* eslint-enable @typescript-eslint/no-invalid-void-type */

export const {
  useBankDocumentsQuery,
  useRemoveBankDocumentMutation,
  useSupplyBankDocumentMutation,
  useAuthoriseBankMutation,
  useBankAccessQuery,
  useBankReadsQuery,
  useEndBankAccessMutation,
  useAppConfigQuery,
  useSubscriptionQuery,
  useCancelWalletChangeMutation,
  useConfirmWalletChangeMutation,
  useRequestWalletChangeMutation,
  useWalletQuery,
  useApproveDeviceMutation,
  useAuditTrailQuery,
  useBranchesQuery,
  useCancelInvitationMutation,
  useCloseBranchMutation,
  useDevicesQuery,
  useInvitationsQuery,
  useInviteStaffMutation,
  useMembershipsQuery,
  usePayCodeQuery,
  useRenameDeviceMutation,
  useRequestStepUpMutation,
  useResetPinMutation,
  useRevokeDeviceMutation,
  useRotatePayCodeMutation,
  useLazyPlaceNearQuery,
  useSaveBranchMutation,
  useSetStandingMutation,
  useStaffQuery,
  useUpdateStaffMutation,
  useVerifyStepUpMutation,
} = businessApi;

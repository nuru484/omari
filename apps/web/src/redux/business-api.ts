import type {
  AuditActorKind,
  AuditEntryView,
  BranchView,
  BusinessCategory,
  CollectionView,
  DeviceView,
  GeoPoint,
  InvitationView,
  MemberRole,
  MembershipStatus,
  MembershipView,
  MyProfileInput,
  OtpSent,
  PayCodeView,
  PayerNetwork,
  PaymentCredentials,
  PaymentProviderName,
  Permission,
  PlaceNear,
  RoleView,
  StaffRole,
  StaffView,
  SubscriptionView,
  WalletView,
  AppSettings,
  BrandingInput,
  BrandingView,
  SupportRequestInput,
  SupportRequestView,
} from "@omari/core";

import { apiSlice, queryText } from "./api-slice";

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
    "Collection",
    "AppSettings",
    "Support",
    "Memberships",
    "Branches",
    "Staff",
    "Invitations",
    "Devices",
    "Wallet",
    "PayCode",
    "Subscription",
  ],
});

const photoOf = (membershipId: string | undefined) =>
  membershipId ? `staff/${membershipId}/photo` : "my-photo";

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
        limit?: number;
        businessId: string;
        who?: AuditActorKind;
      }
    >({
      query: ({ businessId, ...filter }) => {
        const params = queryText(filter);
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
    /** Starts a business that sells at once (design 7.2). */
    startBusiness: build.mutation<
      { businessId: string },
      {
        category: BusinessCategory;
        name: string;
        network: PayerNetwork;
        termsVersion: string;
      }
    >({
      invalidatesTags: ["Memberships"],
      query: (body) => ({ body, method: "POST", url: "/businesses" }),
    }),
    memberships: build.query<MembershipView[], void>({
      providesTags: ["Memberships"],
      query: () => "/me/businesses",
      transformResponse: (body: { businesses: MembershipView[] }) =>
        body.businesses,
    }),
    appSettings: build.query<AppSettings, string>({
      providesTags: ["AppSettings"],
      query: (businessId) => `/businesses/${businessId}/app-settings`,
    }),
    removeLogo: build.mutation<BrandingView, string>({
      invalidatesTags: ["Memberships"],
      query: (businessId) => ({
        method: "POST",
        url: `/businesses/${businessId}/branding/logo/remove`,
      }),
    }),
    saveBranding: build.mutation<
      BrandingView,
      BrandingInput & { businessId: string }
    >({
      invalidatesTags: ["Memberships"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "PUT",
        url: `/businesses/${businessId}/branding`,
      }),
    }),
    /** The body is the picture itself; the API reads what it is from its bytes. */
    setLogo: build.mutation<BrandingView, { businessId: string; file: File }>({
      invalidatesTags: ["Memberships"],
      query: ({ businessId, file }) => ({
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
        method: "PUT",
        url: `/businesses/${businessId}/branding/logo`,
      }),
    }),
    saveAppSettings: build.mutation<
      null,
      { businessId: string; settings: AppSettings }
    >({
      invalidatesTags: ["AppSettings"],
      query: ({ businessId, settings }) => ({
        body: settings,
        method: "PUT",
        url: `/businesses/${businessId}/app-settings`,
      }),
    }),
    supportRequests: build.query<SupportRequestView[], string>({
      providesTags: ["Support"],
      query: (businessId) => `/businesses/${businessId}/support`,
      transformResponse: (body: { requests: SupportRequestView[] }) =>
        body.requests,
    }),
    askSupport: build.mutation<
      null,
      { businessId: string; request: SupportRequestInput }
    >({
      invalidatesTags: ["Support"],
      query: ({ businessId, request }) => ({
        body: request,
        method: "POST",
        url: `/businesses/${businessId}/support`,
      }),
    }),
    saveMyProfile: build.mutation<
      null,
      { businessId: string } & MyProfileInput
    >({
      invalidatesTags: ["Memberships", "Staff"],
      query: ({ businessId, ...body }) => ({
        body,
        method: "PUT",
        url: `/businesses/${businessId}/my-name`,
      }),
    }),
    /** A member's photo: one's own where nobody is named. The body is the picture itself. */
    setPhoto: build.mutation<
      { photoUrl: null | string },
      { businessId: string; file: File; membershipId?: string }
    >({
      invalidatesTags: ["Memberships", "Staff"],
      query: ({ businessId, file, membershipId }) => ({
        body: file,
        headers: { "Content-Type": "application/octet-stream" },
        method: "PUT",
        url: `/businesses/${businessId}/${photoOf(membershipId)}`,
      }),
    }),
    removePhoto: build.mutation<
      { photoUrl: null },
      { businessId: string; membershipId?: string }
    >({
      invalidatesTags: ["Memberships", "Staff"],
      query: ({ businessId, membershipId }) => ({
        method: "POST",
        url: `/businesses/${businessId}/${photoOf(membershipId)}/remove`,
      }),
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
    /** Whose account takes the shop's mobile money, and the shop's own accounts. */
    collectionView: build.query<CollectionView, string>({
      providesTags: ["Collection"],
      query: (businessId) => `/businesses/${businessId}/payment-accounts`,
    }),
    saveOwnAccount: build.mutation<
      CollectionView,
      { businessId: string; keys: PaymentCredentials }
    >({
      invalidatesTags: (_done, error) => (error ? [] : ["Collection"]),
      query: ({ businessId, keys }) => ({
        body: keys,
        method: "PUT",
        url: `/businesses/${businessId}/payment-accounts`,
      }),
    }),
    chooseOwnAccount: build.mutation<
      CollectionView,
      { businessId: string; provider: PaymentProviderName }
    >({
      invalidatesTags: (_done, error) => (error ? [] : ["Collection"]),
      query: ({ businessId, provider }) => ({
        method: "POST",
        url: `/businesses/${businessId}/payment-accounts/${provider}/use`,
      }),
    }),
    removeOwnAccount: build.mutation<
      CollectionView,
      { businessId: string; provider: PaymentProviderName }
    >({
      invalidatesTags: (_done, error) => (error ? [] : ["Collection"]),
      query: ({ businessId, provider }) => ({
        method: "POST",
        url: `/businesses/${businessId}/payment-accounts/${provider}/remove`,
      }),
    }),
    /** What each role may do here; the owner's to read and change. */
    businessRoles: build.query<RoleView[], string>({
      providesTags: ["Staff"],
      query: (businessId) => `/businesses/${businessId}/roles`,
      transformResponse: (body: { roles: RoleView[] }) => body.roles,
    }),
    /** Null goes back to the usual, or to the role's, after a fresh code when it gives more. */
    setRoleAccess: build.mutation<
      { roles: RoleView[] },
      {
        businessId: string;
        permissions: null | Permission[];
        role: StaffRole;
      }
    >({
      invalidatesTags: (_done, error) => (error ? [] : ["Staff"]),
      query: ({ businessId, permissions, role }) => ({
        body: { permissions },
        method: "PUT",
        url: `/businesses/${businessId}/roles/${role}`,
      }),
    }),
    setMemberAccess: build.mutation<
      StaffView,
      {
        businessId: string;
        membershipId: string;
        permissions: null | Permission[];
      }
    >({
      invalidatesTags: (_done, error) => (error ? [] : ["Staff"]),
      query: ({ businessId, membershipId, permissions }) => ({
        body: { permissions },
        method: "PUT",
        url: `/businesses/${businessId}/staff/${membershipId}/access`,
      }),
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
  useStartBusinessMutation,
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
  useAppSettingsQuery,
  useAskSupportMutation,
  useRemovePhotoMutation,
  useSaveMyProfileMutation,
  useSetPhotoMutation,
  useRemoveLogoMutation,
  useSaveAppSettingsMutation,
  useSaveBrandingMutation,
  useSetLogoMutation,
  useSupportRequestsQuery,
  useRequestStepUpMutation,
  useBusinessRolesQuery,
  useChooseOwnAccountMutation,
  useCollectionViewQuery,
  useRemoveOwnAccountMutation,
  useSaveOwnAccountMutation,
  useSetMemberAccessMutation,
  useSetRoleAccessMutation,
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

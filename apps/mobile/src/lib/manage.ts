import type {
  Audience,
  BranchView,
  BulkReminderPreview,
  CampaignPreview,
  CampaignRow,
  CampaignStart,
  CampaignView,
  ConsentView,
  CreditAccount,
  CreditBook,
  CurrentDevice,
  CustomerRecord,
  CustomerRow,
  DeviceView,
  ExpenseCategoryView,
  ExpenseList,
  ExpenseView,
  GeoPoint,
  InvitationView,
  MemberRole,
  MembershipStatus,
  MembershipView,
  MyProfileInput,
  LateChoice,
  OtpSent,
  PayerNetwork,
  PaymentIssueView,
  PlaceNear,
  PayoutRow,
  PayoutsPending,
  PayoutView,
  ReminderPreview,
  RemindersSent,
  ReportName,
  HistoryPeriod,
  NotificationPage,
  ReportPeriod,
  Reports,
  RepaymentView,
  StatementFile,
  StatementFileFormat,
  StatementPeriod,
  StatementView,
  SmsCreditsView,
  StaffView,
  WalletView,
  SupportRequestInput,
  SupportRequestView,
  DaySummary,
  SaleRow,
  SaleView,
} from "@omari/core";
import { ERRORS } from "@omari/core";

import { ApiError } from "./api";
import { formatDate } from "./format";
import type { Session } from "./session";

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

const photoPath = (memberId: string | undefined) =>
  memberId ? `/staff/${memberId}/photo` : "/my-photo";

/** The server's side of a business's staff, branches and phones, as the signed-in member. */
export function createManage(session: Pick<Session, "request">) {
  const at = (businessId: string, rest: string) =>
    `/businesses/${businessId}${rest}`;
  const get = (path: string) => session.request("GET", path);
  const post = (path: string, body?: unknown) =>
    session.request("POST", path, body);
  const put = (path: string, body: unknown) =>
    session.request("PUT", path, body);

  /** Follows a list's pages to the end. A business has few of any of these. */
  async function all<T>(path: string, key: string): Promise<T[]> {
    const items: T[] = [];
    let after: null | string = null;
    do {
      const page = (await get(after ? `${path}?after=${after}` : path)) as {
        next?: null | string;
      } & Record<string, T[]>;
      items.push(...(page[key] ?? []));
      after = page.next ?? null;
    } while (after);
    return items;
  }

  return {
    acceptInvitation: async (offer: InvitationView): Promise<void> => {
      await post(`/me/invitations/${offer.businessId}/${offer.id}/accept`);
    },
    approveDevice: async (businessId: string, deviceId: string) =>
      (await post(
        at(businessId, `/devices/${deviceId}/approve`),
      )) as DeviceView,
    branches: (businessId: string) =>
      all<BranchView>(at(businessId, "/branches"), "branches"),
    cancelInvitation: async (businessId: string, id: string): Promise<void> => {
      await post(at(businessId, `/invitations/${id}/cancel`));
    },
    cancelTransfer: async (businessId: string): Promise<void> => {
      await post(at(businessId, "/ownership-transfer/cancel"));
    },
    /**
     * Closes a business for good, or withdraws its application. Needs a
     * fresh code (`requestStepUp`, `stepUp`).
     */
    closeBusiness: async (businessId: string): Promise<void> => {
      await post(at(businessId, "/close"));
    },
    closeBranch: async (businessId: string, branchId: string) =>
      (await post(at(businessId, `/branches/${branchId}/close`))) as BranchView,
    /**
     * Deletes the signed-in person's account. Needs a fresh code, and is
     * refused while they own a business that is open.
     */
    deleteAccount: async (): Promise<void> => {
      await post("/me/delete");
    },
    /** What this phone is registered as, or null when it is not. */
    async device(): Promise<CurrentDevice | null> {
      return ((await get("/me/device")) as { device: CurrentDevice | null })
        .device;
    },
    devices: (businessId: string) =>
      all<DeviceView>(at(businessId, "/devices"), "devices"),
    invitations: (businessId: string) =>
      all<InvitationView>(at(businessId, "/invitations"), "invitations"),
    invite: async (businessId: string, input: { phone: string } & StaffInput) =>
      (await post(at(businessId, "/invitations"), input)) as InvitationView,
    myInvitations: () => all<InvitationView>("/me/invitations", "invitations"),
    registerDevice: async (
      businessId: string,
      input: { branchId: string; name: string },
    ) => (await post(at(businessId, "/devices"), input)) as DeviceView,
    /** What colleagues call the person signed in, and their email. */
    saveMyProfile: (businessId: string, profile: MyProfileInput) =>
      put(at(businessId, "/my-name"), profile),
    /** A member's photo: one's own where nobody is named. */
    setPhoto: (businessId: string, photo: Blob, memberId?: string) =>
      put(at(businessId, photoPath(memberId)), photo),
    removePhoto: (businessId: string, memberId?: string) =>
      post(at(businessId, `${photoPath(memberId)}/remove`)),
    renameDevice: async (businessId: string, deviceId: string, name: string) =>
      (await put(at(businessId, `/devices/${deviceId}`), {
        name,
      })) as DeviceView,
    /** Asks for the code a sensitive change needs; `stepUp` returns it. */
    requestStepUp: async () => (await post("/auth/step-up")) as OtpSent,
    revokeDevice: async (businessId: string, deviceId: string) =>
      (await post(at(businessId, `/devices/${deviceId}/revoke`))) as DeviceView,
    /** The shop's sales a page at a time, newest first: a seller's own, or everyone's for a manager. */
    sales: async (
      businessId: string,
      query: { after?: string; date?: string },
    ) =>
      (await get(
        at(
          businessId,
          `/sales?${Object.entries(query)
            .map(([key, value]) => `${key}=${value}`)
            .join("&")}`,
        ),
      )) as { next: null | string; sales: SaleRow[] },
    sale: async (businessId: string, saleId: string) =>
      (await get(at(businessId, `/sales/${saleId}`))) as SaleView,
    daySales: async (businessId: string, date: string) =>
      (await get(at(businessId, `/sales/summary?date=${date}`))) as DaySummary,
    exportRecords: async (businessId: string) =>
      (await post(at(businessId, "/export"))) as { path: string },
    notifications: async (businessId: string, after?: string) =>
      (await get(
        at(businessId, `/notifications${after ? `?after=${after}` : ""}`),
      )) as NotificationPage,
    /** Marks the ones named as read, or every one when none is. */
    readNotifications: (businessId: string, ids?: string[]) =>
      post(at(businessId, "/notifications/read"), ids ? { ids } : {}),
    supportRequests: async (businessId: string) =>
      (
        (await get(at(businessId, "/support"))) as {
          requests: SupportRequestView[];
        }
      ).requests,
    askSupport: async (
      businessId: string,
      input: SupportRequestInput,
    ): Promise<void> => {
      await post(at(businessId, "/support"), input);
    },
    /** The name of the place at a point, when the map service knows one. */
    placeNear: async (point: GeoPoint) =>
      (await get(
        `/places/near?latitude=${String(point.latitude)}&longitude=${String(point.longitude)}`,
      )) as PlaceNear,
    saveBranch: async (
      businessId: string,
      input: BranchInput,
      branchId?: string,
    ) =>
      (branchId
        ? await put(at(businessId, `/branches/${branchId}`), input)
        : await post(at(businessId, "/branches"), input)) as BranchView,
    setPin: async (businessId: string, pin: string): Promise<void> => {
      await put(at(businessId, "/pin"), { pin });
    },
    setStanding: async (
      businessId: string,
      membershipId: string,
      status: MembershipStatus,
    ): Promise<void> => {
      await put(at(businessId, `/staff/${membershipId}/standing`), { status });
    },
    staff: (businessId: string) =>
      all<StaffView>(at(businessId, "/staff"), "staff"),
    stepUp: async (code: string): Promise<void> => {
      await post("/auth/step-up/verify", { code });
    },
    /**
     * Where the business is paid out (design 7.12): the owner's alone. A
     * change needs a fresh code first, then the code texted to the new
     * wallet's number; Omari checks it, and it waits before it starts.
     */
    cancelWalletChange: async (businessId: string) =>
      (await post(at(businessId, "/wallet/change/cancel"))) as WalletView,
    confirmWalletChange: async (businessId: string, code: string) =>
      (await post(at(businessId, "/wallet/change/confirm"), {
        code,
      })) as WalletView,
    requestWalletChange: async (
      businessId: string,
      wallet: { msisdn: string; network: PayerNetwork },
    ) => (await post(at(businessId, "/wallet/change"), wallet)) as OtpSent,
    /**
     * Makes a link the customer pays what they owe by, for all of it or
     * for `amount` pesewas, replacing any link they had.
     */
    askRepayment: async (
      businessId: string,
      customerId: string,
      amount?: string,
    ) =>
      (await post(
        at(businessId, `/customers/${customerId}/repayment`),
        amount ? { amount } : {},
      )) as RepaymentView,
    cancelRepayment: async (businessId: string, customerId: string) =>
      (await post(
        at(businessId, `/customers/${customerId}/repayment/cancel`),
      )) as RepaymentView,
    /**
     * A payment that came after its sale ran out: take it for the sale, or
     * record that the money went back. A manager's choice, made once.
     */
    chooseLate: async (
      businessId: string,
      issueId: string,
      choice: LateChoice,
    ) =>
      (await post(
        at(businessId, `/payment-issues/${issueId}/late`),
        choice,
      )) as PaymentIssueView,
    issue: async (businessId: string, issueId: string) =>
      (await get(
        at(businessId, `/payment-issues/${issueId}`),
      )) as PaymentIssueView,
    /** Payments a person must look at, as the business reads them. */
    issues: async (businessId: string, status: "OPEN" | "RESOLVED") =>
      (await get(at(businessId, `/payment-issues?status=${status}`))) as {
        issues: PaymentIssueView[];
        next: null | string;
      },
    payout: async (businessId: string, payoutId: string) =>
      (await get(at(businessId, `/payouts/${payoutId}`))) as PayoutView,
    /** What has reached the wallet, newest first, and what has not yet. */
    payouts: async (businessId: string) =>
      (await get(at(businessId, "/payouts"))) as {
        next: null | string;
        payouts: PayoutRow[];
      } & PayoutsPending,
    /** A customer, whole: what they owe, what they bought, what was written about them. */
    customer: async (businessId: string, customerId: string) =>
      (await get(at(businessId, `/customers/${customerId}`))) as CustomerRecord,
    /** Puts a customer's name or number right. */
    editCustomer: async (
      businessId: string,
      customerId: string,
      edit: { name: string; phone: string },
    ) =>
      (await put(
        at(businessId, `/customers/${customerId}`),
        edit,
      )) as CustomerRecord,
    /** Writes a note on a customer. `id` is made once a form. */
    noteCustomer: async (
      businessId: string,
      customerId: string,
      note: { id: string; text: string },
    ) =>
      (await post(
        at(businessId, `/customers/${customerId}/notes`),
        note,
      )) as CustomerRecord,
    /** The customers who agree to messages, by name. The first 50. */
    agreeing: async (businessId: string) =>
      (await get(at(businessId, "/customers?messages=1"))) as {
        customers: CustomerRow[];
        next: null | string;
      },
    /** Records what a customer said about messages: that they agreed, or to stop. */
    setConsent: async (
      businessId: string,
      customerId: string,
      record: { agreed: boolean; id: string; wordingVersion: null | number },
    ) =>
      (await post(
        at(businessId, `/customers/${customerId}/consent`),
        record,
      )) as ConsentView,
    /** A customer's credit account: where they stand and the latest entries. */
    creditAccount: async (businessId: string, customerId: string) =>
      (await get(
        at(businessId, `/customers/${customerId}/credit`),
      )) as CreditAccount,
    /** What the business spends on: its expense categories, by name. */
    expenseCategories: async (businessId: string) =>
      (
        (await get(at(businessId, "/expense-categories"))) as {
          categories: ExpenseCategoryView[];
        }
      ).categories,
    /** A report for a period of days, for one branch or all the member works in. */
    report: async <K extends ReportName>(
      businessId: string,
      name: K,
      period: ReportPeriod,
    ) =>
      (await get(
        at(
          businessId,
          `/reports/${name}?from=${period.from}&to=${period.to}${period.branchId ? `&branchId=${period.branchId}` : ""}`,
        ),
      )) as Reports[K],
    /** Where the sales history of these days is downloaded, as an Excel file. */
    salesHistory: async (businessId: string, period: HistoryPeriod) =>
      (await post(at(businessId, "/sales-history"), period)) as {
        path: string;
      },
    /** A business statement of these days, under a number a lender can check. */
    makeStatement: async (businessId: string, period: StatementPeriod) =>
      (await post(at(businessId, "/statements"), period)) as StatementView,
    /**
     * A statement's file, once the worker has made it: asked for, then asked
     * about until it comes. Throws what the API says when it will not come.
     */
    statementFile: async (
      businessId: string,
      id: string,
      format: StatementFileFormat,
      pause: () => Promise<unknown> = () =>
        new Promise((done) => setTimeout(done, 1_500)),
    ): Promise<string> => {
      const files = at(businessId, `/statements/${id}/files`);
      let file = (await post(files, { format })) as StatementFile;
      while (file.status === "QUEUED") {
        await pause();
        file = (await get(`${files}/${file.id}`)) as StatementFile;
      }
      if (file.path) return file.path;
      const code = file.error ?? "INTERNAL";
      throw new ApiError(ERRORS[code].status, code, ERRORS[code].message);
    },
    /** Says a report is about to leave Omari as a printed page, so it is on record. */
    reportTaken: (businessId: string, name: ReportName, period: ReportPeriod) =>
      post(at(businessId, `/reports/${name}/exports`), {
        ...(period.branchId ? { branchId: period.branchId } : {}),
        format: "PRINT",
        from: period.from,
        to: period.to,
      }),
    /** Expenses from a day on, newest first, with what they come to. */
    expenses: async (businessId: string, from: string, after?: string) =>
      (await get(
        at(
          businessId,
          `/expenses?from=${from}${after ? `&after=${after}` : ""}`,
        ),
      )) as ExpenseList,
    /** Records an expense. The same id again is the same expense. */
    recordExpense: async (
      businessId: string,
      expense: {
        amount: string;
        branchId: string;
        categoryId: string;
        id: string;
        note: null | string;
        spentOn: string;
      },
    ) => (await post(at(businessId, "/expenses"), expense)) as ExpenseView,
    /** Deletes an expense, saying why. It stays on record and counts for nothing. */
    deleteExpense: async (businessId: string, id: string, reason: string) =>
      (await post(at(businessId, `/expenses/${id}/delete`), {
        reason,
      })) as ExpenseView,
    /** Gives an expense a photo of its receipt. */
    setExpensePhoto: async (businessId: string, id: string, photo: Blob) =>
      (await put(
        at(businessId, `/expenses/${id}/photo`),
        photo,
      )) as ExpenseView,
    /** Messages sent to customers, newest first. */
    campaigns: async (businessId: string, after?: string) =>
      (await get(
        at(businessId, `/campaigns${after ? `?after=${after}` : ""}`),
      )) as { campaigns: CampaignRow[]; next: null | string },
    /** One message and what became of it. */
    campaign: async (businessId: string, id: string) =>
      (await get(at(businessId, `/campaigns/${id}`))) as CampaignView,
    /** What a message would come to: how many people and credits. Nothing is sent. */
    previewCampaign: async (
      businessId: string,
      input: { audience: Audience; text: string },
    ) =>
      (await post(
        at(businessId, "/campaigns/preview"),
        input,
      )) as CampaignPreview,
    /** Starts a message. The same id again is the same message. */
    startCampaign: async (businessId: string, input: CampaignStart) =>
      (await post(at(businessId, "/campaigns"), input)) as CampaignView,
    /** Pauses, carries on or cancels a message that is not over. */
    changeCampaign: async (
      businessId: string,
      id: string,
      action: "cancel" | "pause" | "resume",
    ) =>
      (await post(
        at(businessId, `/campaigns/${id}/${action}`),
      )) as CampaignView,
    /** SMS credits: what can be used, and what happened to them, newest first. */
    smsCredits: async (businessId: string, after?: string) =>
      (await get(
        at(businessId, `/sms-credits${after ? `?after=${after}` : ""}`),
      )) as SmsCreditsView,
    /** A reminder to one customer as it would read, and what it uses. Nothing is sent. */
    reminderPreview: async (businessId: string, customerId: string) =>
      (await get(
        at(businessId, `/customers/${customerId}/reminder`),
      )) as ReminderPreview,
    /** Reminds one customer of what they owe, for a credit. */
    sendReminder: async (businessId: string, customerId: string) =>
      (await post(
        at(businessId, `/customers/${customerId}/reminder`),
      )) as RemindersSent,
    /** What reminding everyone who owes would come to. Nothing is sent. */
    remindersPreview: async (businessId: string) =>
      (await get(at(businessId, "/credit-reminders"))) as BulkReminderPreview,
    /** Reminds everyone who owes and was not reminded in the last day. */
    sendReminders: async (businessId: string) =>
      (await post(at(businessId, "/credit-reminders"))) as RemindersSent,
    /** Who owes, the largest first, with how long each has been owing. */
    creditBook: async (businessId: string) =>
      (await get(at(businessId, "/customers/credit-book"))) as CreditBook,
    /** Sets the most a customer may owe and the day it is due; either may be none. */
    setCreditTerms: async (
      businessId: string,
      customerId: string,
      terms: { dueOn: null | string; limit: null | string },
    ) =>
      (await put(
        at(businessId, `/customers/${customerId}/credit-terms`),
        terms,
      )) as CreditAccount,
    /** Forgives some of what a customer owes, with why. `id` is made once a form. */
    writeOffCredit: async (
      businessId: string,
      customerId: string,
      input: { amount: string; id: string; reason: string },
    ) =>
      (await post(
        at(businessId, `/customers/${customerId}/write-off`),
        input,
      )) as CreditAccount,
    /** What a customer owes, and their repayment link if one is in use. */
    repayment: async (businessId: string, customerId: string) =>
      (await get(
        at(businessId, `/customers/${customerId}/repayment`),
      )) as RepaymentView,
    wallet: async (businessId: string) =>
      (await get(at(businessId, "/wallet"))) as WalletView,
    transferOwnership: async (
      businessId: string,
      membershipId: string,
    ): Promise<void> => {
      await post(at(businessId, "/ownership-transfer"), { membershipId });
    },
    updateStaff: async (
      businessId: string,
      membershipId: string,
      input: StaffInput,
    ) =>
      (await put(at(businessId, `/staff/${membershipId}`), input)) as StaffView,
  };
}

export type Manage = ReturnType<typeof createManage>;

/** What stands between an approved member and the counter on this phone. */
export type SetupStep = "PHONE" | "PIN" | "READY";

/**
 * What is left before this phone sells (design 7.3): a PIN to lock it with,
 * then a branch of the business to sell at.
 */
export function setupStep(
  membership: Pick<MembershipView, "businessId" | "hasPin">,
  device: CurrentDevice | null,
): SetupStep {
  if (!membership.hasPin) return "PIN";
  return device?.businessId === membership.businessId &&
    device.status === "ACTIVE"
    ? "READY"
    : "PHONE";
}

const ROLE_WORDS: Record<MemberRole, string> = {
  CASHIER: "Cashier",
  MANAGER: "Manager",
  OWNER: "Owner",
  STOCK_KEEPER: "Stock keeper",
};
export const roleWord = (role: MemberRole): string => ROLE_WORDS[role];

/** What a role can do, in plain words, for whoever is choosing one (UI-SPEC 4.1 item 29). */
const ROLE_MEANS: Record<Exclude<MemberRole, "OWNER">, string> = {
  CASHIER: "Sells, takes payments and adds customers.",
  MANAGER:
    "Runs the branches: stock, reports, returns, staff and phones. Cannot change payouts or branches.",
  STOCK_KEEPER: "Receives, counts and moves stock. Does not sell.",
};
export const roleMeans = (role: Exclude<MemberRole, "OWNER">): string =>
  ROLE_MEANS[role];

const DEVICE_STATUS: Record<DeviceView["status"], string> = {
  ACTIVE: "Working",
  PENDING: "Waiting for approval",
  REVOKED: "Removed",
};

/** One line about a phone: its code, its state, and when it was last heard from. */
export const deviceLine = (device: DeviceView): string =>
  [
    `Code ${device.code}`,
    DEVICE_STATUS[device.status],
    device.thisPhone ? "This phone" : null,
    device.status === "ACTIVE" && device.lastSeenAt
      ? `Last seen ${formatDate(new Date(device.lastSeenAt))}`
      : null,
  ]
    .filter(Boolean)
    .join(". ");

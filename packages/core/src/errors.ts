/**
 * The stable error codes, their HTTP status and the plain message a person
 * sees. The phone maps codes offline from here, so a code never changes
 * meaning; add a new one instead.
 */
export const ERRORS = {
  APP_VERSION_TOO_OLD: {
    message: "Update Omari to keep taking payments.",
    status: 426,
  },
  ALREADY_INVITED: {
    message:
      "This number already has an invitation. Take it back first, or wait for them to join.",
    status: 409,
  },
  ALREADY_MEMBER: {
    message: "This person already works here.",
    status: 409,
  },
  ALREADY_REQUESTED: {
    message: "A request to change the owner is already waiting.",
    status: 409,
  },
  AMOUNT_MISMATCH: {
    message: "The amount does not match. Check it and try again.",
    status: 422,
  },
  ATTEMPT_IN_PROGRESS: {
    message: "A payment is already in progress. Wait for it to finish.",
    status: 409,
  },
  APPROVAL_REQUIRED: {
    message: "A manager must approve this with their PIN.",
    status: 403,
  },
  APPLICATION_NOT_CHECKED: {
    message: "Pass every check before you approve this business.",
    status: 409,
  },
  APPLICATION_INCOMPLETE: {
    message: "Finish every step before you send your application.",
    status: 422,
  },
  APPLICATION_LOCKED: {
    message: "Your application is being reviewed. You cannot change it now.",
    status: 409,
  },
  ATTACH_WINDOW_CLOSED: {
    message: "It is too late to attach products to this sale.",
    status: 409,
  },
  BARCODE_TAKEN: {
    message: "That barcode is already on another product.",
    status: 409,
  },
  BRANCH_IN_USE: {
    message:
      "This branch still has stock, or it is your only open one. Move the stock, or open another branch first.",
    status: 409,
  },
  BUSINESS_NOT_APPROVED: {
    message: "This business is not open on Omari. Contact Omari support.",
    status: 403,
  },
  BUSINESS_SUSPENDED: {
    message: "This business is suspended. Contact Omari support.",
    status: 403,
  },
  CONFLICT: {
    message: "This was changed by someone else. Refresh and try again.",
    status: 409,
  },
  DEVICE_PENDING: {
    message: "Choose the branch you are at to start selling.",
    status: 403,
  },
  DEVICE_REVOKED: {
    message: "You no longer sell at this branch. Choose where you are now.",
    status: 403,
  },
  FILE_REJECTED: {
    message: "This file cannot be used. Take the photo again.",
    status: 422,
  },
  ACCOUNT_LOCKED: {
    message:
      "Omari has locked this account to keep it safe. Call Omari to unlock it.",
    status: 403,
  },
  FORBIDDEN: { message: "You do not have permission to do this.", status: 403 },
  CUSTOMER_REQUIRED: {
    message: "Choose the customer who is buying on credit.",
    status: 422,
  },
  CSRF_FAILED: {
    message: "This page is out of date. Refresh it and try again.",
    status: 403,
  },
  IDEMPOTENCY_KEY_REUSED: {
    message: "This request was already sent with different details.",
    status: 422,
  },
  PLAN_LIMIT_BRANCHES: {
    message:
      "Your plan has room for no more branches. Close one, or ask Omari about a bigger plan.",
    status: 403,
  },
  PLAN_LIMIT_STAFF: {
    message:
      "Your plan has room for no more staff. Remove someone, or ask Omari about a bigger plan.",
    status: 403,
  },
  SMS_KEYS_REFUSED: {
    message:
      "The SMS provider did not accept these keys. Check them in its dashboard and try again.",
    status: 422,
  },
  SUBSCRIPTION_SUSPENDED: {
    message:
      "Mobile money and messages to customers are off for this business until its Omari plan is paid. Cash and credit still work.",
    status: 402,
  },
  INSUFFICIENT_SMS_CREDITS: {
    message: "Not enough SMS credits. Buy more to send.",
    status: 402,
  },
  ALREADY_REMINDED: {
    message:
      "They were reminded in the last day. You can remind them again tomorrow.",
    status: 409,
  },
  /** More people than a business may message at once, or in a day. */
  CAMPAIGN_LIMIT: {
    message:
      "This is more people than you can message in a day. Choose a smaller group, or send the rest tomorrow.",
    status: 409,
  },
  /** A person at Omari has stopped this business's messages to customers. */
  MESSAGES_PAUSED: {
    message:
      "Omari has stopped your messages to customers for now. Contact Omari to find out why.",
    status: 403,
  },
  NO_RECIPIENTS: {
    message:
      "Nobody in this group has agreed to messages, so there is nobody to send to.",
    status: 409,
  },
  EXPIRED_STOCK: {
    message:
      "Only stock past its date is left of something here. A manager must approve selling it.",
    status: 409,
  },
  INSUFFICIENT_STOCK: {
    message: "There is not enough stock for this item.",
    status: 409,
  },
  INTERNAL: {
    message: "Something went wrong on our side. Try again.",
    status: 500,
  },
  INVALID_CREDENTIALS: {
    message: "The phone number or password is not right.",
    status: 401,
  },
  INVITATION_GONE: {
    message: "This invitation is no longer open. Ask for a new one.",
    status: 410,
  },
  NO_ACTIVE_SETTLEMENT_ACCOUNT: {
    message: "This shop cannot take payments right now.",
    status: 409,
  },
  NO_CONSENT: {
    message: "This customer has not agreed to get messages.",
    status: 403,
  },
  NAME_TAKEN: { message: "That name is already used.", status: 409 },
  NOT_FOUND: { message: "We could not find that.", status: 404 },
  OPERATION_UNKNOWN: {
    message:
      "This was sent by a version of the app the server does not know yet, so it cannot be recorded. It stays held.",
    status: 422,
  },
  OFFLINE_WINDOW_EXCEEDED: {
    message:
      "This phone has been offline too long. Connect to the internet to keep selling.",
    status: 422,
  },
  OTP_EXPIRED: {
    message: "That code has expired. Ask for a new one.",
    status: 410,
  },
  OTP_INVALID: {
    message: "That code is not right. Check it and try again.",
    status: 422,
  },
  OWNS_BUSINESS: {
    message:
      "You own a business that is still open. Close it or hand it to a new owner first.",
    status: 409,
  },
  PAYMENT_ACCOUNT_NOT_CEDIS: {
    message:
      "This account does not hold cedis. Use one opened for a business in Ghana.",
    status: 422,
  },
  PAYMENT_KEYS_TEST: {
    message:
      "This is a test key, which moves no money. Copy the live secret key, which starts with sk_live_.",
    status: 422,
  },
  PAYMENT_SERVER_NOT_ALLOWED: {
    message:
      "Hubtel would not answer Omari's server. Ask Hubtel to allow Omari's server address, then try again.",
    status: 422,
  },
  PAYMENT_KEYS_REFUSED: {
    message:
      "The provider did not accept these keys. Copy them again and try once more.",
    status: 422,
  },
  PAYMENTS_STILL_WAITING: {
    message:
      "A payment on this account is still waiting for an answer. Try again in a few minutes.",
    status: 409,
  },
  PAYMENT_RATE_LIMITED: {
    message: "Too many tries. Wait a few minutes and try again.",
    status: 429,
  },
  PASSWORD_WEAK: {
    message: "That password is too easy to guess. Choose another one.",
    status: 400,
  },
  PHONE_TAKEN: {
    message: "This number already has an account. Sign in instead.",
    status: 409,
  },
  PROVIDER_UNAVAILABLE: {
    message:
      "Mobile money is not working right now. Try again soon, or take cash.",
    status: 503,
  },
  HUMAN_CHECK_REQUIRED: {
    message: "Confirm that you are a person, then try again.",
    status: 403,
  },
  RATE_LIMITED: {
    message: "Too many tries. Wait a few minutes and try again.",
    status: 429,
  },
  RETURN_EXCEEDS_SALE: {
    message: "More is being returned than is left of this sale.",
    status: 409,
  },
  REQUEST_IN_PROGRESS: {
    message: "This is still being processed. Try again in a moment.",
    status: 409,
  },
  PHONE_IN_USE: {
    message:
      "The app on this phone is working for your other business. Sign out there first.",
    status: 409,
  },
  SALE_EXPIRED: {
    message: "This sale has expired. Ask the shop for a new one.",
    status: 410,
  },
  SALE_NOT_PAYABLE: { message: "This sale cannot be paid now.", status: 409 },
  STEP_UP_REQUIRED: {
    message: "Enter the code we sent you to confirm.",
    status: 403,
  },
  TERMS_CHANGED: {
    message: "The terms have changed. Read them again before you send.",
    status: 409,
  },
  UNVERIFIED_LIMIT: {
    message:
      "This shop cannot take more mobile money until Omari has verified it. Pay another way.",
    status: 409,
  },
  UNAUTHENTICATED: { message: "Please sign in again.", status: 401 },
  INVOICE_TAX_CHANGED: {
    message:
      "Your tax settings have changed since this invoice was sent, so its total no longer holds. Cancel it and send a new one.",
    status: 409,
  },
  INVOICE_PAID: {
    message:
      "Something was already paid on this invoice, so it cannot be cancelled. Take a return on its sale instead.",
    status: 409,
  },
  STATEMENT_CHANGED: {
    message:
      "Records for these days have changed since this statement was made. Make a new one, so what you hand over matches what Omari confirms.",
    status: 409,
  },
  SUPPLIER_EXISTS: {
    message: "You already have a supplier with that name.",
    status: 409,
  },
  VALIDATION_FAILED: {
    message: "Some details are not right. Check them and try again.",
    status: 400,
  },
  VERIFICATION_DUE: {
    message: "Send your verification details to keep selling.",
    status: 403,
  },
} as const satisfies Record<string, { message: string; status: number }>;

export type ErrorCode = keyof typeof ERRORS;

/** An expected failure with a stable code. `message` is for logs; people see the catalogue's. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details: unknown;
  readonly status: number;

  constructor(
    code: ErrorCode,
    message: string = ERRORS[code].message,
    details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = ERRORS[code].status;
    this.details = details;
  }
}

export const isErrorCode = (value: unknown): value is ErrorCode =>
  typeof value === "string" && Object.hasOwn(ERRORS, value);

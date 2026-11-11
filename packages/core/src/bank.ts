import { z } from "zod";

import { zId } from "./schemas";

/*
 * Bank assessment access (design 7.28): a bank's people sign in to their
 * own realm and read only what a business authorised their bank to see.
 * Omari shows evidence; it gives no score, rating or recommendation (D22).
 */

const zEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));

/** A bank, as an operator adds it. */
export const zBankInput = z.strictObject({
  name: z.string().trim().min(2).max(120),
});

/** A person at a bank, as an operator adds them. */
export const zBankUserInput = z.strictObject({
  email: zEmail,
  name: z.string().trim().min(2).max(80),
});

export const zActive = z.strictObject({ active: z.boolean() });

export type BankUserStatus = "ACTIVE" | "DEACTIVATED" | "INVITED";

/** A bank in the console's register. */
export interface BankRow {
  /** False once Omari stops working with it. */
  active: boolean;
  id: string;
  name: string;
  users: BankUserRow[];
}

export interface BankUserRow {
  email: string;
  id: string;
  name: string;
  status: BankUserStatus;
  /** Whether their authenticator is confirmed. */
  twoFactor: boolean;
}

/** The signed-in person at a bank, as their pages know them. */
export interface BankUserView {
  bank: string;
  email: string;
  id: string;
  name: string;
}

/** What a bank user's sign-in or `me` answers once there is a session. */
export interface BankSession {
  /** Sent back as X-CSRF-Token on anything that changes something. */
  csrfToken: string;
  /** Shown once, at the sign-in that confirmed the authenticator. */
  recoveryCodes?: string[];
  user: BankUserView;
}

/** What an authorised bank may see, beside the business's name and what it sells. */
export const BANK_SCOPES = ["SALES", "SALES_AND_STOCK"] as const;
export type BankScope = (typeof BANK_SCOPES)[number];

/** How far back a bank may be let see, in months. */
export const BANK_HISTORY_MONTHS = [3, 6, 12, 24] as const;
/** How long an authorisation may last, in days. */
export const BANK_ACCESS_DAYS = [30, 90, 180, 365] as const;

const oneOf = <T extends number>(choices: readonly T[]) =>
  z.number().refine((value): value is T => choices.includes(value as T));

/** An owner authorising a bank (design 7.28): which, to see what, how far back, for how long. */
export const zBankAuthorise = z.strictObject({
  bankId: zId,
  days: oneOf(BANK_ACCESS_DAYS),
  historyMonths: oneOf(BANK_HISTORY_MONTHS),
  scope: z.enum(BANK_SCOPES),
});
export type BankAuthoriseInput = z.output<typeof zBankAuthorise>;

/**
 * What a bank sees and never sees under each scope, in the words an owner
 * reads before agreeing (UI-SPEC 4.11 item 263). The same words wherever
 * the choice is shown.
 */
export const bankScopeWords = (
  scope: BankScope,
): { never: string; sees: string; title: string } => ({
  never:
    "It never sees your customers' names or numbers, your staff, your prices or what each item cost you. Omari gives it no score and no opinion of your business.",
  sees:
    scope === "SALES"
      ? "Your sales: how much, how often, and how each was paid."
      : "Your sales: how much, how often, and how each was paid. And how your stock moved: what came in and what went out.",
  title: scope === "SALES" ? "Sales only" : "Sales and stock",
});

export type BankAuthorisationState = "ACTIVE" | "ENDED" | "EXPIRED";

/** One authorisation, as the owner sees it. */
export interface BankAuthorisationView {
  bank: { id: string; name: string };
  /** When it was ended by the owner, if it was. */
  endedAt: null | string;
  expiresAt: string;
  grantedAt: string;
  historyMonths: number;
  id: string;
  scope: BankScope;
  state: BankAuthorisationState;
}

/** What the owner's bank access page shows. */
export interface BankAccessView {
  /** Newest first: what stands now, and what has ended. */
  authorisations: BankAuthorisationView[];
  /** The banks Omari works with, to choose from. */
  banks: { id: string; name: string }[];
}

/** One time a bank's person read the business's records, as the owner sees it. */
export interface BankReadView {
  at: string;
  bank: string;
  id: string;
  kind: "EXPORT" | "VIEW";
  /** The person at the bank. */
  reader: string;
  /** The bank's own reference for what it read this for, if it gave one. */
  reference: null | string;
  what: string;
}

/** A business that authorises the signed-in person's bank, as the bank sees it. */
export interface BankBusinessRow {
  businessId: string;
  expiresAt: string;
  historyMonths: number;
  name: string;
  scope: BankScope;
}

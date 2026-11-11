import { z } from "zod";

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

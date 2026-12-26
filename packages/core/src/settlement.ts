import { z } from "zod";

import { localPhone } from "./identity";
import type { PayerNetwork } from "./payments";

/*
 * Settlement accounts (design 7.12): where a business's money is paid out.
 * One row a verified wallet, mapped to one payee at the provider, and
 * neither is ever edited: changing the wallet makes a new row and a new
 * payee, so a change can never redirect money already collected (INV-8).
 */

export const SETTLEMENT_STATUSES = [
  "PENDING_CODE",
  "PENDING_REVIEW",
  "COOLING",
  "ACTIVE",
  "RETIRING",
  "RETIRED",
  "REJECTED",
  "CANCELLED",
] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

/**
 * Every move a settlement account may make. A new wallet proves its
 * number, waits for a person at Omari, then cools before payments go to
 * it. The one it replaces takes no new payments, and retires once the
 * payments already sent to it are settled.
 */
export const SETTLEMENT_TRANSITIONS: Record<
  SettlementStatus,
  readonly SettlementStatus[]
> = {
  ACTIVE: ["RETIRING"],
  CANCELLED: [],
  COOLING: ["ACTIVE", "CANCELLED"],
  PENDING_CODE: ["PENDING_REVIEW", "CANCELLED"],
  PENDING_REVIEW: ["COOLING", "REJECTED", "CANCELLED"],
  REJECTED: [],
  RETIRED: [],
  RETIRING: ["RETIRED"],
};
export const canSettlementMove = (
  from: SettlementStatus,
  to: SettlementStatus,
): boolean => SETTLEMENT_TRANSITIONS[from].includes(to);

/** A change still on its way: a business has one at a time. */
export const SETTLEMENT_IN_FLIGHT: readonly SettlementStatus[] = [
  "PENDING_CODE",
  "PENDING_REVIEW",
  "COOLING",
];

const STATUS_WORDS: Record<SettlementStatus, string> = {
  ACTIVE: "Payouts go here",
  CANCELLED: "Cancelled",
  COOLING: "Approved, waiting to start",
  PENDING_CODE: "Waiting for the code",
  PENDING_REVIEW: "Being checked by Omari",
  REJECTED: "Not accepted",
  RETIRED: "No longer used",
  RETIRING: "Finishing its last payouts",
};
export const settlementWord = (status: SettlementStatus): string =>
  STATUS_WORDS[status];

/** "024 *** 4567": enough of a wallet's number to recognise it, and no more. */
export function maskWallet(msisdn: string): string {
  const local = localPhone(msisdn).replace(/\s/g, "");
  return `${local.slice(0, 3)} *** ${local.slice(-4)}`;
}

/** A settlement account as its owner sees it: the number is always masked. */
export interface SettlementAccountView {
  /** The name the provider holds for the wallet, when it gave one. */
  accountName: null | string;
  /** For one that is cooling: when payments start going to it. */
  activatesAt: null | string;
  id: string;
  network: PayerNetwork;
  /** Why Omari did not accept it. */
  reviewNote: null | string;
  status: SettlementStatus;
  wallet: string;
}

/** The business's wallet as it stands: the one in use, and a change on its way, if any. */
export interface WalletView {
  active: null | SettlementAccountView;
  /** The last change that was refused or cancelled, until another is asked for. */
  last: null | SettlementAccountView;
  pending: null | SettlementAccountView;
}

/** A wallet change waiting for an operator, in the console's queue. */
export interface WalletQueueRow {
  accountId: string;
  businessId: string;
  businessName: string;
  network: PayerNetwork;
  /** When its code came back: the queue's age counts from here. */
  since: string;
  wallet: string;
}

/** A wallet change, whole, for the operator deciding it. Numbers in full: this is the check. */
export interface WalletCaseView extends WalletQueueRow {
  accountName: null | string;
  checks: { at: string; detail: string; kind: string; passed: boolean }[];
  /** The wallet it would replace, if the business has one. */
  current: null | {
    accountName: null | string;
    msisdn: string;
    network: PayerNetwork;
    since: null | string;
  };
  /** How many wallets the business has had, and how many changes it asked for in the last 90 days. */
  history: { accounts: number; recentChanges: number };
  msisdn: string;
  /** As the owner gave it, to hold against the name on the wallet. */
  ownerName: null | string;
  ownerPhone: string;
  status: SettlementStatus;
}

export const zWalletDecision = z.strictObject({
  approve: z.boolean(),
  /** Required to reject: the owner is shown it. */
  reason: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(300))
    .nullable(),
});

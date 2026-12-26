import type { PayerNetwork, PaymentProviderName } from "@omari/core";

/*
 * What Omari asks of a payment provider (design 8.1). An adapter speaks a
 * provider's own API and holds no business rule: what a payment means is
 * decided above it, the same way for every provider. Amounts are in
 * pesewas ("minor"), as bigints.
 *
 * There is no way here to edit a payee: a wallet change makes a new one
 * (INV-8).
 */

export type ProviderKey = "memory" | PaymentProviderName;

export interface ChargeInput {
  amountMinor: bigint;
  /** What the customer's prompt may show. */
  description: string;
  msisdn: string;
  network: PayerNetwork;
  /** Where the provider sends its events for this charge. */
  notifyUrl: string;
  /** The payee the money is for, fixed on the attempt. */
  payeeCode: string;
  /** Omari's own fee, sent with each charge rather than held on the payee. */
  platformFeeMinor: bigint;
  /** Ours, unique: a reference is never sent twice. */
  reference: string;
}

export interface ChargeResult {
  /** What the customer must do next, in the provider's words, when it says. */
  nextStep?: string;
  providerReference: null | string;
  /**
   * pending: the prompt went out, which is not payment. code: the network
   * texted the customer a code, which `submitCode` takes. refused: nothing
   * will happen. unknown: no answer, so money may or may not move; never
   * followed by a second charge.
   */
  status: "code" | "pending" | "refused" | "unknown";
}

/** What the provider says of a charge when asked. */
export type StatusResult =
  | { code: string; status: "failed" }
  | { status: "not_found" }
  | { status: "pending" }
  | {
      amountMinor: bigint;
      feeMinor: bigint | null;
      providerReference: null | string;
      status: "succeeded";
    };

/** One event from a provider, read from its own body. */
export interface InboundEvent {
  amountMinor: bigint;
  currency: string;
  /** The provider's id for the event: the same event twice is one event. */
  eventId: string;
  /** What the provider took, when the event says. */
  feeMinor: bigint | null;
  kind: "charge.failed" | "charge.success";
  providerReference: null | string;
  /** Ours, as sent with the charge. */
  reference: string;
}

export interface DateRange {
  from: Date;
  to: Date;
}

/** A charge as the provider's own records hold it, for reconciliation. */
export interface ProviderTransaction {
  amountMinor: bigint;
  at: Date;
  feeMinor: bigint | null;
  payeeCode: string;
  providerReference: null | string;
  reference: string;
  status: "failed" | "pending" | "succeeded";
}

/** Money paid out to a payee, and the charges it was for. */
export interface ProviderSettlement {
  amountMinor: bigint;
  at: Date;
  id: string;
  payeeCode: string;
  references: string[];
}

export interface CollectionProvider {
  charge(input: ChargeInput): Promise<ChargeResult>;
  /** Throws, saying why, unless the account can be used with these keys. */
  checkCredential?(): Promise<void>;
  /** Makes the payee a wallet's payouts go to: one a wallet, never edited. */
  createPayee(input: {
    businessName: string;
    msisdn: string;
    network: PayerNetwork;
  }): Promise<{ payeeCode: string }>;
  /**
   * Set when the provider's records live only in the process that made the
   * charges: a run anywhere else would find nothing and call it missing.
   */
  readonly ephemeral?: true;
  fetchStatus(reference: string): Promise<StatusResult>;
  readonly key: ProviderKey;
  /** What was paid out to these payees. */
  listSettlements(
    range: DateRange,
    payees: readonly string[],
  ): AsyncIterable<ProviderSettlement>;
  listTransactions(range: DateRange): AsyncIterable<ProviderTransaction>;
  /** The event in a body, or null when it is not one this adapter reads. */
  parseEvent(rawBody: Buffer): InboundEvent | null;
  /**
   * Sends a confirmed payment back to the customer, where the provider can
   * (design 7.16; VERIFY how a refund meets a split). `reference` is ours
   * for the refund: sent twice, it is one refund.
   */
  refund?(input: {
    amountMinor: bigint;
    /** The charge being refunded, by our reference for it. */
    chargeReference: string;
    reason: string;
    reference: string;
  }): Promise<{
    providerReference: null | string;
    status: "accepted" | "refused";
  }>;
  /** The name a network holds for a wallet, where the provider can say. */
  resolveWallet?(input: {
    msisdn: string;
    network: PayerNetwork;
  }): Promise<{ accountName: null | string }>;
  /** Sends the code a customer was texted for a charge. */
  submitCode?(reference: string, code: string): Promise<ChargeResult>;
  /** Set where it signs nothing: a success it reports is asked for again before it counts. */
  readonly unsigned?: true;
  /** Whether the provider signed these bytes, by its own scheme. */
  verifyEvent(
    rawBody: Buffer,
    headers: Record<string, string | undefined>,
  ): boolean;
}

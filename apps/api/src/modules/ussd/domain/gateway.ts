import type { PayerNetwork } from "@omari/core";

/*
 * The port a USSD gateway sits behind (design 8.4). The menu knows nothing
 * of any gateway's callback format: an adapter reads a callback into this
 * shape and writes a reply in the gateway's own.
 */

/** One callback: what the dialler typed, in which session. */
export interface UssdCallback {
  /** What was typed on this screen. On a new session, the dial string. */
  input: string;
  isNew: boolean;
  /** The dialler's number, as the gateway vouches for it. */
  msisdn: string;
  network: PayerNetwork;
  sessionId: string;
}

/** A screen, and whether the session ends with it. */
export interface UssdReply {
  end: boolean;
  message: string;
}

export interface UssdGateway {
  /** The reply in the gateway's own format. */
  format(reply: UssdReply): { body: string; contentType: string };
  key: string;
  /**
   * Reads a callback, or returns null when it is not this gateway's own:
   * a bad signature, or a body that does not read. The dialler's number is
   * trusted only because of this check.
   */
  parse(
    rawBody: Buffer,
    headers: Record<string, string | undefined>,
  ): null | UssdCallback;
}

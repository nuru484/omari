import { PAYER_NETWORKS, zPhone } from "@omari/core";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import type { UssdGateway } from "../domain/gateway";

/*
 * A gateway for development and tests: JSON in, JSON out, signed with a
 * shared secret. It stands where Hubtel or Arkesel will, and makes no
 * claim about either's format (design 8.2, items 19 to 21).
 */

const zCallback = z.strictObject({
  input: z.string().max(200),
  isNew: z.boolean(),
  msisdn: zPhone,
  network: z.enum(PAYER_NETWORKS),
  sessionId: z.string().min(1).max(120),
});

export const SIGNATURE_HEADER = "x-omari-signature";

/** The signature the memory gateway puts on a body. */
export const signUssd = (secret: string, body: string): string =>
  createHmac("sha256", secret).update(body).digest("hex");

export const memoryGateway = (secret: string): UssdGateway => ({
  format: (reply) => ({
    body: JSON.stringify(reply),
    contentType: "application/json",
  }),
  key: "memory",
  parse(rawBody, headers) {
    const given = Buffer.from(headers[SIGNATURE_HEADER] ?? "", "utf8");
    const wanted = Buffer.from(signUssd(secret, rawBody.toString()), "utf8");
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted))
      return null;
    try {
      return zCallback.parse(JSON.parse(rawBody.toString()));
    } catch {
      return null;
    }
  },
});

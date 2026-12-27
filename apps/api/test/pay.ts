import type { Express } from "express";

import request from "supertest";

import { withTenant } from "../src/platform/db";
import { settleCharge } from "../src/modules/payments/infra/memory-provider";

const SECRET = process.env.MEMORY_PROVIDER_SECRET ?? "";

/**
 * Pays what a pay token opens, on its page, and has the memory provider
 * confirm it: what a customer paying for a sale, or an owner paying Omari,
 * does.
 */
export async function payOnPage(
  app: Express,
  businessId: string,
  payToken: string,
): Promise<void> {
  await request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .send({ msisdn: "0241239867", network: "MTN" })
    .expect(202);
  const attempt = await withTenant(businessId, (tx) =>
    tx.paymentAttempt.findFirstOrThrow({
      orderBy: { initiatedAt: "desc" },
      where: {
        OR: [
          { platformCharge: { payToken } },
          { repayment: { payToken } },
          { tender: { sale: { payToken } } },
        ],
      },
    }),
  );
  const event = settleCharge(SECRET, attempt.requestReference, "succeeded");
  await request(app)
    .post("/v1/webhooks/memory")
    .set("Content-Type", "application/json")
    .set("X-Omari-Signature", event.signature)
    .send(event.body)
    .expect(200);
}

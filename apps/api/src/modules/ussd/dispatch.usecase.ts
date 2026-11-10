import { AppError } from "@omari/core";

import { opsDb, withTenant } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { startAttempt } from "../payments";

/**
 * Sends the charges of USSD sessions that ended with the customer's yes,
 * once their wait is over: a phone cannot show a payment prompt while its
 * USSD session is still open (design 7.14, VERIFY per network).
 *
 * Each session is claimed before its charge is sent, so two workers never
 * send one twice. A worker that dies between the claim and the charge
 * leaves a customer with no prompt and a sale that expires unpaid: never a
 * second charge.
 */
export async function dispatchUssdCharges(
  now: Date = new Date(),
): Promise<{ failed: number; sent: number }> {
  const due = await opsDb.ussdSession.findMany({
    orderBy: { dispatchAt: "asc" },
    take: 50,
    where: { dispatchAt: { lte: now }, state: "CONFIRMED" },
  });
  let [sent, failed] = [0, 0];
  for (const session of due) {
    const claimed = await opsDb.ussdSession.updateMany({
      data: { dispatchedAt: now, state: "DISPATCHED" },
      where: { id: session.id, state: "CONFIRMED" },
    });
    if (claimed.count === 0) continue;
    try {
      const { businessId, saleId } = session;
      if (!businessId || !saleId) throw new AppError("NOT_FOUND", "no sale");
      const sale = await withTenant(businessId, (tx) =>
        tx.sale.findFirst({
          select: { payToken: true },
          where: { businessId, id: saleId },
        }),
      );
      if (!sale?.payToken) throw new AppError("NOT_FOUND", "sale has no token");
      await startAttempt(
        sale.payToken,
        {
          msisdn: session.msisdn,
          network: session.network,
          optIn: session.optIn,
        },
        "USSD",
      );
      sent++;
    } catch (error) {
      failed++;
      // A sale paid, expired or already being paid in the meantime is an
      // ordinary end; anything else is a fault someone should see.
      if (!(error instanceof AppError))
        reportError(error, { ussdSessionId: session.id }, "ussd charge failed");
      await opsDb.ussdSession.update({
        data: {
          endReason: `DISPATCH_${error instanceof AppError ? error.code : "FAULT"}`,
          state: "ENDED",
        },
        where: { id: session.id },
      });
    }
  }
  return { failed, sent };
}

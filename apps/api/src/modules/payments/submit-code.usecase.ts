import { AppError, type PayView } from "@omari/core";

import { withTenant } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { claim } from "../../platform/rate-limit";
import { applySignal } from "./apply-signal.usecase";
import { providerOf } from "./infra/providers";
import { readPayable, scopeOfToken } from "./pay-view.usecase";

/** Wrong codes one payment takes in ten minutes: a code is short, and a guess is free. */
const TRIES = 5;

/**
 * The customer types the code their network texted them, which some
 * networks ask for before they send the prompt. The payment itself is not
 * confirmed by it: that still comes from the provider.
 */
export async function submitPayCode(
  payToken: string,
  code: string,
): Promise<PayView> {
  const target = await scopeOfToken(payToken);
  const { businessId } = target;
  const attempt = await withTenant(businessId, (tx) =>
    tx.paymentAttempt.findFirst({
      orderBy: { initiatedAt: "desc" },
      select: {
        id: true,
        ownAccount: true,
        provider: true,
        requestReference: true,
      },
      where: {
        awaitingCode: true,
        businessId,
        status: { in: ["CREATED", "PENDING", "UNKNOWN"] },
        ...("saleId" in target
          ? { tender: { saleId: target.saleId } }
          : "repaymentId" in target
            ? { repaymentId: target.repaymentId }
            : { platformChargeId: target.platformChargeId }),
      },
    }),
  );
  if (!attempt) throw new AppError("NOT_FOUND", "no payment waits for a code");
  if (!(await claim(`paycode:${attempt.id}`, TRIES, 600)))
    throw new AppError("PAYMENT_RATE_LIMITED", "codes for one payment");
  const provider = await providerOf({ ...attempt, businessId });
  if (!provider?.submitCode)
    throw new AppError("PROVIDER_UNAVAILABLE", "takes no codes");
  const answer = await provider
    .submitCode(attempt.requestReference, code)
    .catch((error: unknown) => {
      // No answer is not a refusal: the sweep asks how it stands.
      reportError(error, { attemptId: attempt.id }, "code not answered");
      return { status: "unknown" as const };
    });
  if (answer.status === "code")
    throw new AppError("OTP_INVALID", "the network did not take that code");
  return withTenant(businessId, async (tx) => {
    if (answer.status === "refused")
      await applySignal(
        tx,
        attempt.id,
        { code: "REFUSED", kind: "failed" },
        "STATUS_QUERY",
      );
    else
      await tx.paymentAttempt.updateMany({
        data: { awaitingCode: false },
        where: { businessId, id: attempt.id },
      });
    const payment = await readPayable(tx, target);
    if (!payment) throw new AppError("NOT_FOUND", "nothing to pay");
    return payment.view;
  });
}

import { opsDb } from "../../../platform/db";

/**
 * Finds the attempt a provider's reference names. The business is not known
 * until the event is read, so this one narrow lookup runs as omari_ops and
 * returns only what scopes the work (design 3.6).
 */
export async function attemptByReference(
  requestReference: string,
): Promise<{ attemptId: string; businessId: string } | null> {
  const attempt = await opsDb.paymentAttempt.findUnique({
    select: { businessId: true, id: true },
    where: { requestReference },
  });
  return attempt && { attemptId: attempt.id, businessId: attempt.businessId };
}

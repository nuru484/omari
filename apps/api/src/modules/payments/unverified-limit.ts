import { AppError } from "@omari/core";

import type { Tx } from "../../platform/db";

/**
 * Until Omari has verified a business, what it takes by mobile money is
 * capped in all (design 7.2): what was paid, what is still being asked for,
 * and this. Its attempts take turns here, so two at once cannot both slip
 * under the cap.
 */
export async function refuseOverUnverifiedLimit(
  tx: Tx,
  businessId: string,
  amount: bigint,
  limit: bigint,
): Promise<void> {
  await tx.$executeRaw`SELECT 1 FROM business WHERE id = ${businessId}::uuid FOR UPDATE`;
  const taken = await tx.paymentAttempt.aggregate({
    _sum: { amount: true },
    where: {
      businessId,
      platformChargeId: null,
      // Everything but what failed or was taken back.
      status: { notIn: ["FAILED", "REVERSED"] },
    },
  });
  if ((taken._sum.amount ?? 0n) + amount > limit)
    throw new AppError("UNVERIFIED_LIMIT", `business ${businessId}`);
}

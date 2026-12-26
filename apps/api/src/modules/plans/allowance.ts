import { opsDb, type Tx } from "../../platform/db";
import { settleAllowance, smsMonth } from "../messaging";
import { planOf } from "./plans";

/** Settles one business inside a change that may have altered its number. */
export async function settleOwnAllowance(
  tx: Tx,
  businessId: string,
): Promise<void> {
  const plan = await planOf(tx, businessId);
  const approved = await tx.business.count({
    where: { id: businessId, status: "APPROVED" },
  });
  if (approved === 0) return;
  await settleAllowance(tx, {
    allowance: plan.smsAllowance,
    businessId,
    month: smsMonth(),
    note: `This month's texts on the ${plan.name} plan`,
  });
}

/**
 * Brings each approved business's monthly texts up to date: a new month, a
 * newly approved business, or a number changed in the console. Run every
 * hour, and at once after such a change; one that is already right is left
 * alone. Returns how many were changed.
 */
export async function grantAllowances(scope?: {
  businessId?: string;
  planId?: string;
}): Promise<number> {
  const month = smsMonth();
  // ponytail: 500 businesses a run; page through them in one when more than
  // that are approved.
  const due = await opsDb.$queryRaw<
    { businessId: string; credits: number; plan: string }[]
  >`
    SELECT b.id AS "businessId", p.name AS plan,
      COALESCE(s.sms_allowance, p.sms_allowance) AS credits
    FROM business b
    LEFT JOIN subscription s ON s.business_id = b.id
    JOIN plan p ON p.id = COALESCE(s.plan_id, (SELECT id FROM plan WHERE is_default))
    LEFT JOIN sms_credit_account a ON a.business_id = b.id
    WHERE b.status = 'APPROVED'
      AND (${scope?.businessId ?? null}::uuid IS NULL OR b.id = ${scope?.businessId ?? null}::uuid)
      AND (${scope?.planId ?? null}::uuid IS NULL OR p.id = ${scope?.planId ?? null}::uuid)
      AND CASE WHEN a.allowance_month = ${month}
        THEN a.allowance_given <> COALESCE(s.sms_allowance, p.sms_allowance)
        ELSE COALESCE(s.sms_allowance, p.sms_allowance) > 0
          OR COALESCE(a.allowance_given, 0) > 0 END
    ORDER BY b.id
    LIMIT 500`;
  let changed = 0;
  for (const row of due)
    if (
      await opsDb.$transaction((tx) =>
        settleAllowance(tx, {
          allowance: row.credits,
          businessId: row.businessId,
          month,
          note: `This month's texts on the ${row.plan} plan`,
        }),
      )
    )
      changed++;
  return changed;
}

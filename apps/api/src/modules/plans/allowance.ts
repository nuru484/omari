import { opsDb } from "../../platform/db";
import { addCredits } from "../messaging";

/**
 * Gives each approved business its plan's SMS allowance for this month,
 * once: the month is the entry's reference, so a second run, or two at
 * once, add nothing. Run every hour, a new month or a newly approved
 * business is served within the hour. Returns how many were given.
 */
export async function grantAllowances(scope?: {
  businessId: string;
}): Promise<number> {
  const month = new Date().toISOString().slice(0, 7);
  const reference = `allowance:${month}`;
  const only = scope?.businessId ?? null;
  // ponytail: 500 businesses an hour; page through them in one run when
  // more than that are approved.
  const due = await opsDb.$queryRaw<
    { businessId: string; credits: number; plan: string }[]
  >`
    SELECT b.id AS "businessId", p.sms_allowance AS credits, p.name AS plan
    FROM business b
    LEFT JOIN subscription s ON s.business_id = b.id
    JOIN plan p ON p.id = COALESCE(s.plan_id, (SELECT id FROM plan WHERE is_default))
    WHERE b.status = 'APPROVED' AND p.sms_allowance > 0
      AND (${only}::uuid IS NULL OR b.id = ${only}::uuid)
      AND NOT EXISTS (
        SELECT 1 FROM sms_credit_entry e
        WHERE e.business_id = b.id AND e.type = 'GRANT' AND e.reference = ${reference})
    ORDER BY b.id
    LIMIT 500`;
  let given = 0;
  for (const row of due)
    if (
      await opsDb.$transaction((tx) =>
        addCredits(tx, "GRANT", {
          businessId: row.businessId,
          credits: BigInt(row.credits),
          note: `This month's allowance on the ${row.plan} plan`,
          reference,
        }),
      )
    )
      given++;
  return given;
}

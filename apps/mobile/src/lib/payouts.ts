import { Money, type PaymentIssueView, type PayoutRow } from "@omari/core";

/*
 * Words the payout and payment issue screens share (design 7.15). Paid and
 * paid out are two facts, and a payout that is not what its payments came
 * to is said plainly.
 */

/** Said only when a payout is not what its payments came to. */
export function payoutGap(
  payout: Pick<PayoutRow, "amount" | "expected">,
): null | string {
  const gap = BigInt(payout.amount) - BigInt(payout.expected);
  if (gap === 0n) return null;
  return gap < 0n
    ? `${Money.format(Money.of(0n - gap))} less than its payments come to. Omari is checking.`
    : `${Money.format(Money.of(gap))} more than its payments come to. Omari is checking.`;
}

/** The amount and the sale an issue concerns, in one line. */
export const issueAbout = (
  issue: Pick<PaymentIssueView, "amount" | "sale">,
): string =>
  [
    issue.amount ? Money.format(Money.fromWire(issue.amount)) : null,
    issue.sale ? `sale ${issue.sale.number}` : null,
  ]
    .filter(Boolean)
    .join(", ");

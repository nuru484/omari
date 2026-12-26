import {
  AppError,
  maskWallet,
  type PaymentProviderName,
  type PayoutPayment,
  type PayoutRow,
  type PayoutsPending,
  type PayoutView,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { pageSize } from "../../platform/page-size";
import { type Actor, withActor } from "../../platform/authz";

/*
 * Payouts (design 7.15, UI-SPEC items 127, 128, 148): what the provider
 * has paid into the business's wallet, payout by payout, and what
 * customers have paid that has not reached it yet. A payout mixes every
 * branch's takings, so it is shown to who works across the whole business.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const BATCH = {
  amount: true,
  expected: true,
  id: true,
  items: {
    select: {
      amount: true,
      attempt: {
        select: {
          amount: true,
          confirmedAt: true,
          platformFee: true,
          providerFee: true,
          tender: {
            select: { sale: { select: { id: true, number: true } } },
          },
        },
      },
    },
  },
  paidAt: true,
  settlementAccount: { select: { msisdn: true } },
} satisfies Prisma.SettlementBatchSelect;

type Batch = Prisma.SettlementBatchGetPayload<{ select: typeof BATCH }>;

const feesOf = (attempt: { platformFee: bigint; providerFee: bigint | null }) =>
  attempt.platformFee + (attempt.providerFee ?? 0n);

function toRow(batch: Batch): PayoutRow {
  const attempts = batch.items.map((item) => item.attempt);
  return {
    amount: batch.amount.toString(),
    expected: batch.expected.toString(),
    fees: attempts.reduce((sum, one) => sum + feesOf(one), 0n).toString(),
    gross: attempts.reduce((sum, one) => sum + one.amount, 0n).toString(),
    id: batch.id,
    paidAt: batch.paidAt.toISOString(),
    payments: batch.items.length,
  };
}

/** A payout is the whole business's: only who works across it sees them. */
function wholeBusiness(actor: Actor): void {
  if (actor.branches !== "ALL")
    throw new AppError("FORBIDDEN", "payouts cover every branch");
}

/** What customers have paid that is not in the wallet yet, on its way or being checked. */
async function pendingOf(
  tx: Prisma.TransactionClient,
  businessId: string,
): Promise<PayoutsPending> {
  const groups = await tx.paymentAttempt.groupBy({
    _count: true,
    _sum: { amount: true, platformFee: true, providerFee: true },
    by: ["settlementStatus"],
    orderBy: { settlementStatus: "asc" },
    where: {
      businessId,
      // Its own provider pays out what its own account took.
      ownAccount: false,
      // What the business paid Omari is not on its way to the business.
      purpose: { not: "PLATFORM" },
      settlementStatus: { not: "SETTLED" },
      status: "SUCCEEDED",
    },
  });
  const of = (status: "MISMATCH" | "UNSETTLED") => {
    const group = groups.find((one) => one.settlementStatus === status);
    const sum = group?._sum;
    return {
      amount: (
        (sum?.amount ?? 0n) -
        (sum?.platformFee ?? 0n) -
        (sum?.providerFee ?? 0n)
      ).toString(),
      payments: group?._count ?? 0,
    };
  };
  return { checking: of("MISMATCH"), pending: of("UNSETTLED") };
}

/** The business's payouts, newest first, 50 at a time, with what has not been paid out yet. */
export const listPayouts = (
  session: Session,
  businessId: string,
  after?: string,
): Promise<
  {
    next: null | string;
    /** The provider paying it out through its own account, when that is in use. */
    own: null | PaymentProviderName;
    payouts: PayoutRow[];
  } & PayoutsPending
> =>
  withActor(session, businessId, "report.view_financial", async (tx, actor) => {
    wholeBusiness(actor);
    const rows = await tx.settlementBatch.findMany({
      orderBy: [{ paidAt: "desc" }, { id: "desc" }],
      select: BATCH,
      take: pageSize() + 1,
      where: {
        businessId,
        // ponytail: pages by id, which follows the order payouts were read
        // in; a provider that reports payouts out of order still lists them all.
        ...(after ? { id: { lt: after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    const own = await tx.ownPaymentAccount.findFirst({
      select: { provider: true },
      where: { businessId, inUse: true },
    });
    return {
      ...(await pendingOf(tx, businessId)),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      own: (own?.provider ?? null) as null | PaymentProviderName,
      payouts: page.map(toRow),
    };
  });

/** One payout, with the payments it covered. */
export const readPayout = (
  session: Session,
  businessId: string,
  payoutId: string,
): Promise<PayoutView> =>
  withActor(session, businessId, "report.view_financial", async (tx, actor) => {
    wholeBusiness(actor);
    const batch = await tx.settlementBatch.findFirst({
      select: BATCH,
      where: { businessId, id: payoutId },
    });
    if (!batch) throw new AppError("NOT_FOUND", "no such payout");
    return {
      ...toRow(batch),
      covered: batch.items
        .map((item): PayoutPayment => ({
          confirmedAt: item.attempt.confirmedAt?.toISOString() ?? null,
          fees: feesOf(item.attempt).toString(),
          gross: item.attempt.amount.toString(),
          net: item.amount.toString(),
          sale: item.attempt.tender?.sale ?? null,
        }))
        .sort((a, b) =>
          (a.confirmedAt ?? "").localeCompare(b.confirmedAt ?? ""),
        ),
      wallet: maskWallet(batch.settlementAccount.msisdn),
    };
  });

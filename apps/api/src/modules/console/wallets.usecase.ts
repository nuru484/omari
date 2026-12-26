import {
  AppError,
  maskWallet,
  newId,
  type WalletCaseView,
  type WalletQueueRow,
} from "@omari/core";

import { appendEvent } from "../../platform/outbox";
import { setting } from "../../platform/settings";
import { noticeOfApproval } from "../payments";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

const NINETY_DAYS_MS = 90 * 24 * 60 * 60_000;

/**
 * The wallet changes waiting for a person at Omari, oldest first, 50 at a
 * time (UI-SPEC 4.4 item 152). `after` is the last row of the page before.
 */
export const walletQueue = (
  operator: OperatorContext,
  after?: { accountId: string; since: string },
): Promise<{ next: null | WalletQueueRow; queue: WalletQueueRow[] }> =>
  withOperatorScope(operator, { permission: "wallet.review" }, async (tx) => {
    const rows = await tx.settlementAccount.findMany({
      orderBy: [{ codeConfirmedAt: "asc" }, { id: "asc" }],
      select: {
        business: { select: { name: true } },
        businessId: true,
        codeConfirmedAt: true,
        id: true,
        msisdn: true,
        network: true,
      },
      take: 51,
      where: {
        codeConfirmedAt: { not: null },
        status: "PENDING_REVIEW",
        ...(after
          ? {
              OR: [
                { codeConfirmedAt: { gt: new Date(after.since) } },
                {
                  codeConfirmedAt: new Date(after.since),
                  id: { gt: after.accountId },
                },
              ],
            }
          : {}),
      },
    });
    const queue = rows.slice(0, 50).map((row) => ({
      accountId: row.id,
      businessId: row.businessId,
      businessName: row.business.name,
      network: row.network,
      since: (row.codeConfirmedAt ?? new Date(0)).toISOString(),
      // The queue shows enough to tell cases apart; the case shows it all.
      wallet: maskWallet(row.msisdn),
    }));
    return { next: rows.length > 50 ? (queue.at(-1) ?? null) : null, queue };
  });

/**
 * One wallet change, whole, for whoever decides it (item 153): the wallet
 * in use and the one asked for, in full, what was checked, and how often
 * this business has changed wallets. Opening it is written to the audit
 * trail, where the owner sees that Omari looked.
 */
export const walletCase = (
  operator: OperatorContext,
  businessId: string,
  accountId: string,
): Promise<WalletCaseView> =>
  withOperatorScope(
    operator,
    {
      businessId,
      permission: "wallet.review",
      read: {
        action: "wallet.case_read",
        resource: { id: accountId, type: "settlement_account" },
      },
    },
    async (tx) => {
      const account = await tx.settlementAccount.findFirst({
        include: {
          business: { select: { name: true } },
          checks: { orderBy: { createdAt: "asc" } },
        },
        where: { businessId, id: accountId },
      });
      if (!account) throw new AppError("NOT_FOUND", "no such wallet change");
      const [current, accounts, recentChanges, owner] = [
        await tx.settlementAccount.findFirst({
          where: { businessId, status: "ACTIVE" },
        }),
        await tx.settlementAccount.count({
          where: {
            businessId,
            status: { in: ["ACTIVE", "RETIRING", "RETIRED"] },
          },
        }),
        await tx.settlementAccount.count({
          where: {
            businessId,
            createdAt: { gt: new Date(Date.now() - NINETY_DAYS_MS) },
            requestedBy: { not: null },
          },
        }),
        await tx.membership.findFirst({
          select: { name: true, person: { select: { phone: true } } },
          where: { businessId, role: "OWNER" },
        }),
      ];
      return {
        accountId: account.id,
        accountName: account.accountName,
        businessId,
        businessName: account.business.name,
        checks: account.checks.map((check) => ({
          at: check.createdAt.toISOString(),
          detail: check.detail,
          kind: check.kind,
          passed: check.passed,
        })),
        current: current
          ? {
              accountName: current.accountName,
              msisdn: current.msisdn,
              network: current.network,
              since: current.activatedAt?.toISOString() ?? null,
            }
          : null,
        history: { accounts, recentChanges },
        msisdn: account.msisdn,
        network: account.network,
        ownerName: owner?.name ?? null,
        ownerPhone: owner?.person.phone ?? "",
        since: (account.codeConfirmedAt ?? account.createdAt).toISOString(),
        status: account.status,
        wallet: maskWallet(account.msisdn),
      };
    },
  );

/**
 * A person at Omari decides a wallet change (design 7.12). Approved, it
 * waits out the cooling period before taking payments, and the owner and
 * the wallet in use are told at once, so a change nobody asked for can be
 * stopped. Rejected, it ends there with the reason the owner is shown.
 * Decided once.
 */
export async function decideWalletChange(
  operator: OperatorContext,
  businessId: string,
  accountId: string,
  decision: { approve: boolean; reason: null | string },
): Promise<void> {
  if (!decision.approve && !decision.reason)
    throw new AppError("VALIDATION_FAILED", "a rejection needs a reason");
  const hours = await setting("wallet.cooling_hours");
  await withOperatorScope(
    operator,
    { businessId, permission: "wallet.review" },
    async (tx) => {
      const now = new Date();
      const to = decision.approve ? "COOLING" : "REJECTED";
      const moved = await tx.settlementAccount.updateMany({
        data: {
          reviewedBy: operator.id,
          reviewNote: decision.reason,
          status: to,
          ...(decision.approve
            ? { activatesAt: new Date(now.getTime() + hours * 3_600_000) }
            : {}),
        },
        where: { businessId, id: accountId, status: "PENDING_REVIEW" },
      });
      if (moved.count !== 1) {
        const exists = await tx.settlementAccount.count({
          where: { businessId, id: accountId },
        });
        throw exists
          ? new AppError("CONFLICT", "that wallet change is already decided")
          : new AppError("NOT_FOUND", "no such wallet change");
      }
      await tx.settlementAccountCheck.create({
        data: {
          accountId,
          businessId,
          detail: decision.approve
            ? `Approved by a person at Omari. It waits ${String(hours)} hours before it takes payments.`
            : `Not accepted: ${decision.reason ?? ""}`.slice(0, 300),
          id: newId(),
          kind: "OPERATOR_REVIEW",
          passed: decision.approve,
        },
      });
      await auditAs(tx, operator, {
        action: decision.approve
          ? "wallet.change_approved"
          : "wallet.change_rejected",
        after: { status: to },
        before: { status: "PENDING_REVIEW" },
        ...(decision.reason ? { reason: decision.reason } : {}),
        resource: { id: accountId, type: "settlement_account" },
      });
      await appendEvent(tx, {
        aggregateId: accountId,
        aggregateType: "settlement_account",
        payload: { accountId, businessId },
        type: `settlement_account.${to.toLowerCase()}`,
      });
    },
  );
  if (decision.approve) await noticeOfApproval(businessId, accountId);
}

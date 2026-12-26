import {
  AppError,
  type ExceptionResolution,
  exceptionOwner,
  type LateChoice,
  maskWallet,
  newId,
  type PaymentIssueView,
} from "@omari/core";

import type { PaymentException } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { pageSize } from "../../platform/page-size";
import { authorize, requireTrading, withActor } from "../../platform/authz";
import { type Tx, withTenant } from "../../platform/db";
import { completeLateSale, lateSaleCanComplete } from "../sales";
import { providerByKey } from "./infra/providers";

/*
 * Payments a person must put right (design 7.15). The business sees its
 * own in plain words and decides one kind itself: a payment that came
 * after its sale ran out (S5). The rest are Omari's to see to, from the
 * console. Whatever is decided, the payment's own record is never altered:
 * closing an exception says how it was put right, and no more.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Who closed an exception: a member of the business, or a person at Omari. */
type Closer =
  | { id: string; type: "OPERATOR" }
  | { id: string; personId: string; type: "MEMBER"; via: "APP" | "WEB" };

/**
 * Closes an open exception, once, saying how it was put right. A payout a
 * person settled with the provider marks its payment paid out too.
 * Throws CONFLICT when it is not open any more.
 */
export async function closeException(
  tx: Tx,
  found: { businessId: string; id: string },
  by: Closer,
  resolution: ExceptionResolution,
  note: null | string,
  now: Date = new Date(),
): Promise<void> {
  const { businessId, id } = found;
  const closed = await tx.paymentException.updateMany({
    data: {
      note,
      resolution,
      resolvedAt: now,
      resolvedBy: by.id,
      status: "RESOLVED",
    },
    where: { businessId, id, status: "OPEN" },
  });
  if (closed.count === 0)
    throw new AppError("CONFLICT", "the exception is not open");
  const exception = await tx.paymentException.findFirstOrThrow({
    select: { attemptId: true, kind: true },
    where: { businessId, id },
  });
  if (
    exception.kind === "SETTLEMENT_MISMATCH" &&
    resolution === "SETTLED_WITH_PROVIDER" &&
    exception.attemptId
  )
    await tx.paymentAttempt.updateMany({
      data: { settledAt: now, settlementStatus: "SETTLED" },
      where: {
        businessId,
        id: exception.attemptId,
        settlementStatus: "MISMATCH",
      },
    });
  await writeAudit(tx, {
    action: "payment.exception_resolved",
    actor:
      by.type === "OPERATOR"
        ? { id: by.id, type: "OPERATOR" }
        : { id: by.personId, type: "PERSON" },
    after: { kind: exception.kind, resolution },
    businessId,
    realm: by.type === "OPERATOR" ? "CONSOLE" : by.via,
    ...(note ? { reason: note } : {}),
    resource: { id, type: "payment_exception" },
  });
}

/** An exception as the business reads it. */
async function toIssue(
  tx: Tx,
  exception: PaymentException,
): Promise<PaymentIssueView> {
  const { businessId } = exception;
  const attempt = exception.attemptId
    ? await tx.paymentAttempt.findFirst({
        select: { amount: true, payerMsisdn: true },
        where: { businessId, id: exception.attemptId },
      })
    : null;
  const sale = exception.saleId
    ? await tx.sale.findFirst({
        select: { id: true, number: true, total: true },
        where: { businessId, id: exception.saleId },
      })
    : null;
  const detail = exception.detail as { amount?: unknown };
  return {
    amount:
      attempt?.amount.toString() ??
      (typeof detail.amount === "string" ? detail.amount : null),
    canComplete:
      exception.kind === "LATE_SUCCESS" &&
      exception.status === "OPEN" &&
      sale !== null &&
      (await lateSaleCanComplete(tx, sale.id)),
    createdAt: exception.createdAt.toISOString(),
    id: exception.id,
    kind: exception.kind,
    owner: exceptionOwner(exception.kind),
    payer: attempt ? maskWallet(attempt.payerMsisdn) : null,
    resolution: exception.resolution,
    resolvedAt: exception.resolvedAt?.toISOString() ?? null,
    sale: sale && {
      id: sale.id,
      number: sale.number,
      total: sale.total.toString(),
    },
    status: exception.status,
  };
}

/**
 * The business's payment issues, 50 at a time: open ones oldest first,
 * since the oldest has waited longest, and closed ones newest first. A
 * member of some branches sees those of sales at their branches.
 *
 * ponytail: a branch member's page is narrowed after it is read, so it can
 * come back short. Issues are few; filter in the query if they are not.
 */
export const listIssues = (
  session: Session,
  businessId: string,
  filter: {
    after?: string | undefined;
    status?: "OPEN" | "RESOLVED" | undefined;
  },
): Promise<{ issues: PaymentIssueView[]; next: null | string }> =>
  withActor(session, businessId, "report.view_financial", async (tx, actor) => {
    const status = filter.status ?? "OPEN";
    const oldestFirst = status === "OPEN";
    const rows = await tx.paymentException.findMany({
      orderBy: { id: oldestFirst ? "asc" : "desc" },
      take: pageSize() + 1,
      where: {
        businessId,
        status,
        ...(filter.after
          ? { id: oldestFirst ? { gt: filter.after } : { lt: filter.after } }
          : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    let seen = page;
    if (actor.branches !== "ALL") {
      const theirs = new Set(
        (
          await tx.sale.findMany({
            select: { id: true },
            where: {
              branchId: { in: [...actor.branches] },
              businessId,
              id: { in: page.flatMap((row) => row.saleId ?? []) },
            },
          })
        ).map((sale) => sale.id),
      );
      seen = page.filter((row) => row.saleId && theirs.has(row.saleId));
    }
    const issues = [];
    for (const row of seen) issues.push(await toIssue(tx, row));
    return {
      issues,
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
    };
  });

/** One issue of the business's, within the branches the member works in. */
async function issueFor(
  tx: Tx,
  actor: Parameters<typeof authorize>[0],
  permission: "report.view_financial" | "sale.approve_override",
  issueId: string,
): Promise<PaymentException> {
  const { businessId } = actor;
  const exception = await tx.paymentException.findFirst({
    where: { businessId, id: issueId },
  });
  if (!exception) throw new AppError("NOT_FOUND", "no such payment issue");
  const sale = exception.saleId
    ? await tx.sale.findFirst({
        select: { branchId: true },
        where: { businessId, id: exception.saleId },
      })
    : null;
  // One with no sale is the whole business's: only who works everywhere.
  if (sale)
    authorize(actor, permission, { branchId: sale.branchId, businessId });
  else if (actor.branches !== "ALL")
    throw new AppError("NOT_FOUND", "no such payment issue");
  return exception;
}

export const readIssue = (
  session: Session,
  businessId: string,
  issueId: string,
): Promise<PaymentIssueView> =>
  withActor(session, businessId, "report.view_financial", async (tx, actor) =>
    toIssue(tx, await issueFor(tx, actor, "report.view_financial", issueId)),
  );

/**
 * The business decides a payment that came late (S5): take it as payment
 * for the sale, which completes now and takes its goods from stock, or
 * record that the money went back to the customer, and the sale stays as
 * it ended. A manager's choice, made once.
 */
export const chooseLate = (
  session: Session,
  businessId: string,
  issueId: string,
  choice: LateChoice,
): Promise<PaymentIssueView> =>
  withActor(session, businessId, "sale.approve_override", async (tx, actor) => {
    requireTrading(actor);
    // The row lock: of two managers choosing at once, the second finds it closed.
    await tx.$queryRaw`
      SELECT id FROM payment_exception
      WHERE business_id = ${businessId}::uuid AND id = ${issueId}::uuid
      FOR UPDATE`;
    const exception = await issueFor(
      tx,
      actor,
      "sale.approve_override",
      issueId,
    );
    if (exception.kind !== "LATE_SUCCESS" || exception.status !== "OPEN")
      throw new AppError("CONFLICT", "not a late payment waiting for a choice");
    const attempt = exception.attemptId
      ? await tx.paymentAttempt.findFirst({
          select: {
            amount: true,
            channel: true,
            id: true,
            requestReference: true,
            status: true,
          },
          where: { businessId, id: exception.attemptId },
        })
      : null;
    if (attempt?.status !== "SUCCEEDED" || !exception.saleId)
      throw new AppError("CONFLICT", "no confirmed payment to decide");
    const by = {
      id: actor.membershipId,
      personId: actor.personId,
      type: "MEMBER",
      via: actor.via,
    } as const;

    if (choice.choice === "COMPLETE") {
      await completeLateSale(
        tx,
        exception.saleId,
        {
          amount: attempt.amount,
          method: attempt.channel === "USSD" ? "USSD" : "QR",
          reference: attempt.requestReference,
        },
        { personId: actor.personId, via: actor.via },
      );
      await closeException(tx, exception, by, "SALE_COMPLETED", null);
    } else {
      await tx.paymentRefund.create({
        data: {
          amount: attempt.amount,
          attemptId: attempt.id,
          businessId,
          // The shop's own word that the money went back (INV-9).
          evidenceClass: "MERCHANT_REPORTED",
          exceptionId: exception.id,
          id: newId(),
          method: choice.method,
          note: choice.note ?? null,
          recordedBy: actor.membershipId,
        },
      });
      await closeException(
        tx,
        exception,
        by,
        "REFUND_RECORDED",
        choice.note ?? null,
      );
    }
    return toIssue(
      tx,
      await tx.paymentException.findFirstOrThrow({
        where: { businessId, id: issueId },
      }),
    );
  });

/**
 * A person at Omari sends a confirmed payment back to the customer through
 * the provider, and the exception closes with it (design 7.16). The refund
 * is asked for under a reference made from the exception, so asking twice
 * sends the money back once.
 */
export async function refundThroughProvider(
  businessId: string,
  exceptionId: string,
  operator: { id: string },
  reason: string,
): Promise<void> {
  const found = await withTenant(businessId, async (tx) => {
    const exception = await tx.paymentException.findFirst({
      where: { businessId, id: exceptionId },
    });
    if (!exception) throw new AppError("NOT_FOUND", "no such exception");
    const attempt = exception.attemptId
      ? await tx.paymentAttempt.findFirst({
          select: {
            amount: true,
            id: true,
            ownAccount: true,
            provider: true,
            requestReference: true,
            status: true,
          },
          where: { businessId, id: exception.attemptId },
        })
      : null;
    if (exception.status !== "OPEN" || attempt?.status !== "SUCCEEDED")
      throw new AppError("CONFLICT", "no confirmed payment to refund");
    // The money is in the shop's own account: only the shop sends it back.
    if (attempt.ownAccount)
      throw new AppError("CONFLICT", "taken by the shop's own account");
    const refunded = await tx.paymentRefund.count({
      where: { attemptId: attempt.id, businessId },
    });
    if (refunded > 0)
      throw new AppError("CONFLICT", "the payment was already refunded");
    // What the provider took is what goes back, where it differs from what was asked.
    const { confirmed } = exception.detail as { confirmed?: unknown };
    return {
      amount:
        typeof confirmed === "string" && /^\d+$/.test(confirmed)
          ? BigInt(confirmed)
          : attempt.amount,
      attempt,
    };
  });

  const provider = providerByKey(found.attempt.provider);
  if (!provider?.refund)
    throw new AppError("PROVIDER_UNAVAILABLE", "provider sends no refunds");
  const reference = `rfd_${exceptionId}`;
  const answer = await provider.refund({
    amountMinor: found.amount,
    chargeReference: found.attempt.requestReference,
    reason,
    reference,
  });
  if (answer.status !== "accepted")
    throw new AppError("CONFLICT", "the provider refused the refund");

  await withTenant(businessId, async (tx) => {
    await tx.paymentRefund.create({
      data: {
        amount: found.amount,
        attemptId: found.attempt.id,
        businessId,
        evidenceClass: "PROVIDER_VERIFIED",
        exceptionId,
        id: newId(),
        method: "PROVIDER",
        note: reason,
        providerReference: answer.providerReference,
        recordedBy: operator.id,
      },
    });
    await closeException(
      tx,
      { businessId, id: exceptionId },
      { id: operator.id, type: "OPERATOR" },
      "PROVIDER_REFUND",
      reason,
    );
  });
}

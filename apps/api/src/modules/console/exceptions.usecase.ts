import {
  AppError,
  type ExceptionCaseView,
  type ExceptionKind,
  exceptionOwner,
  type ExceptionQueueRow,
  type ExceptionResolution,
} from "@omari/core";

import type { PaymentException } from "../../../generated/prisma/client";
import { pageSize } from "../../platform/page-size";
import type { Tx } from "../../platform/db";

import { closeException, refundThroughProvider } from "../payments";
import { allow, type OperatorContext, withOperatorScope } from "./operator";

const PERMISSION = "payment.resolve" as const;

/** The business names of some rows, read once. */
async function namesOf(tx: Tx, businessIds: string[]) {
  const rows = await tx.business.findMany({
    select: { id: true, name: true },
    where: { id: { in: [...new Set(businessIds)] } },
  });
  return new Map(rows.map((row) => [row.id, row.name]));
}

const toRow = (
  exception: PaymentException & { attempt: { amount: bigint } | null },
  businessName: string,
): ExceptionQueueRow => {
  const detail = exception.detail as { amount?: unknown };
  return {
    amount:
      exception.attempt?.amount.toString() ??
      (typeof detail.amount === "string" ? detail.amount : null),
    businessId: exception.businessId,
    businessName,
    id: exception.id,
    kind: exception.kind,
    owner: exceptionOwner(exception.kind),
    since: exception.createdAt.toISOString(),
    status: exception.status,
  };
};

/**
 * Payment exceptions across every business (UI-SPEC item 159), 50 at a
 * time: open ones oldest first, so the one that has waited longest leads,
 * and closed ones newest first. Narrowed by kind and by whose it is to act.
 */
export const exceptionQueue = (
  operator: OperatorContext,
  filter: {
    after?: string | undefined;
    kind?: ExceptionKind | undefined;
    owner?: "MERCHANT" | "OPERATOR" | undefined;
    status?: "OPEN" | "RESOLVED" | undefined;
  },
): Promise<{ next: null | string; queue: ExceptionQueueRow[] }> =>
  withOperatorScope(operator, { permission: PERMISSION }, async (tx) => {
    const status = filter.status ?? "OPEN";
    const oldestFirst = status === "OPEN";
    const rows = await tx.paymentException.findMany({
      include: { attempt: { select: { amount: true } } },
      orderBy: { id: oldestFirst ? "asc" : "desc" },
      take: pageSize() + 1,
      where: {
        status,
        ...(filter.kind ? { kind: filter.kind } : {}),
        // A late payment is the business's to decide; the rest are Omari's.
        ...(filter.owner === "MERCHANT" && !filter.kind
          ? { kind: "LATE_SUCCESS" as const }
          : {}),
        ...(filter.owner === "OPERATOR"
          ? { NOT: { kind: "LATE_SUCCESS" as const } }
          : {}),
        ...(filter.owner === "MERCHANT" &&
        filter.kind &&
        filter.kind !== "LATE_SUCCESS"
          ? { id: { in: [] } }
          : {}),
        ...(filter.after
          ? { id: oldestFirst ? { gt: filter.after } : { lt: filter.after } }
          : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    const names = await namesOf(
      tx,
      page.map((row) => row.businessId),
    );
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      queue: page.map((row) => toRow(row, names.get(row.businessId) ?? "")),
    };
  });

/**
 * One exception, whole, for whoever resolves it (item 160): the payment as
 * Omari holds it, the sale, what was found and any refund. It shows the
 * payer's whole number, so opening it is written to the audit trail, where
 * the business sees that Omari looked.
 */
export const exceptionCase = (
  operator: OperatorContext,
  businessId: string,
  exceptionId: string,
): Promise<ExceptionCaseView> =>
  withOperatorScope(
    operator,
    {
      businessId,
      permission: PERMISSION,
      read: {
        action: "payment.exception_read",
        resource: { id: exceptionId, type: "payment_exception" },
      },
    },
    async (tx) => {
      const exception = await tx.paymentException.findFirst({
        include: { attempt: true },
        where: { businessId, id: exceptionId },
      });
      if (!exception) throw new AppError("NOT_FOUND", "no such exception");
      const { attempt } = exception;
      const sale = exception.saleId
        ? await tx.sale.findFirst({
            select: { id: true, number: true, status: true, total: true },
            where: { businessId, id: exception.saleId },
          })
        : null;
      const refunds = attempt
        ? await tx.paymentRefund.findMany({
            orderBy: { id: "asc" },
            where: { attemptId: attempt.id, businessId },
          })
        : [];
      const names = await namesOf(tx, [businessId]);
      return {
        ...toRow(exception, names.get(businessId) ?? ""),
        attempt: attempt && {
          amount: attempt.amount.toString(),
          channel: attempt.channel,
          confirmedAt: attempt.confirmedAt?.toISOString() ?? null,
          confirmedVia: attempt.confirmedVia,
          initiatedAt: attempt.initiatedAt.toISOString(),
          net: attempt.netAmount?.toString() ?? null,
          network: attempt.payerNetwork,
          ownAccount: attempt.ownAccount,
          provider: attempt.provider,
          payer: attempt.payerMsisdn,
          platformFee: attempt.platformFee.toString(),
          providerFee: attempt.providerFee?.toString() ?? null,
          providerReference: attempt.providerReference,
          reference: attempt.requestReference,
          settlementStatus: attempt.settlementStatus,
          status: attempt.status,
        },
        detail: exception.detail as Record<string, unknown>,
        note: exception.note,
        refunds: refunds.map((refund) => ({
          amount: refund.amount.toString(),
          at: refund.createdAt.toISOString(),
          method: refund.method,
          providerReference: refund.providerReference,
        })),
        resolution: exception.resolution,
        resolvedAt: exception.resolvedAt?.toISOString() ?? null,
        sale: sale && {
          id: sale.id,
          number: sale.number,
          status: sale.status,
          total: sale.total.toString(),
        },
      };
    },
  );

/**
 * A person at Omari closes an exception by their own decision, with the
 * reason kept. A late payment is not theirs to close so: the business
 * decides it, or the money goes back through the provider.
 */
export const resolveException = (
  operator: OperatorContext,
  businessId: string,
  exceptionId: string,
  decision: {
    reason: string;
    resolution: Extract<
      ExceptionResolution,
      "NO_ACTION_NEEDED" | "SETTLED_WITH_PROVIDER"
    >;
  },
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: PERMISSION },
    async (tx) => {
      const exception = await tx.paymentException.findFirst({
        select: { kind: true },
        where: { businessId, id: exceptionId },
      });
      if (!exception) throw new AppError("NOT_FOUND", "no such exception");
      if (exception.kind === "LATE_SUCCESS")
        throw new AppError("CONFLICT", "a late payment is the business's");
      await closeException(
        tx,
        { businessId, id: exceptionId },
        { id: operator.id, type: "OPERATOR" },
        decision.resolution,
        decision.reason,
      );
    },
  );

/** Sends an exception's payment back to the customer through the provider (design 7.16). */
export async function refundException(
  operator: OperatorContext,
  businessId: string,
  exceptionId: string,
  reason: string,
): Promise<void> {
  allow(operator, "refund.initiate");
  await refundThroughProvider(businessId, exceptionId, operator, reason);
}

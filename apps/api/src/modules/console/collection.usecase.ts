import {
  AppError,
  type CollectionMode,
  type CollectionRow,
  type PaymentProviderName,
} from "@omari/core";

import { pageSize } from "../../platform/page-size";
import { appendEvent } from "../../platform/outbox";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

/*
 * Whose account takes each business's mobile money (owner, 26 December
 * 2026): Omari's, or the business's own at Paystack or Hubtel. Omari
 * decides; the business adds its own keys. What new businesses start on is
 * the setting `pay.new_business_own_account`.
 */

const PERMISSION = "settings.manage" as const;

export const listCollection = (
  operator: OperatorContext,
  filter: {
    after?: string | undefined;
    mode?: CollectionMode | undefined;
    search?: string | undefined;
  },
): Promise<{ businesses: CollectionRow[]; next: null | string }> =>
  withOperatorScope(operator, { permission: PERMISSION }, async (tx) => {
    const rows = await tx.business.findMany({
      orderBy: { id: "desc" },
      select: {
        collectionMode: true,
        id: true,
        name: true,
        ownPaymentAccounts: {
          orderBy: { provider: "desc" },
          select: { inUse: true, live: true, provider: true },
        },
      },
      take: pageSize() + 1,
      where: {
        status: { notIn: ["CLOSED", "REJECTED"] },
        ...(filter.mode ? { collectionMode: filter.mode } : {}),
        ...(filter.search
          ? { name: { contains: filter.search, mode: "insensitive" } }
          : {}),
        ...(filter.after ? { id: { lt: filter.after } } : {}),
      },
    });
    const page = rows.slice(0, pageSize());
    return {
      businesses: page.map((row) => ({
        accounts: row.ownPaymentAccounts.map((one) => ({
          ...one,
          provider: one.provider as PaymentProviderName,
        })),
        businessId: row.id,
        businessName: row.name,
        mode: row.collectionMode,
      })),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
    };
  });

/**
 * Says whose account takes a business's mobile money from now on. Moving
 * one back to Omari's puts its own account out of use, with the keys kept:
 * payments already started end where they began.
 */
export const setCollection = (
  operator: OperatorContext,
  businessId: string,
  mode: CollectionMode,
  reason: string,
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: PERMISSION },
    async (tx) => {
      const business = await tx.business.findUnique({
        select: { collectionMode: true },
        where: { id: businessId },
      });
      if (!business) throw new AppError("NOT_FOUND", "no such business");
      if (business.collectionMode === mode) return;
      await tx.business.update({
        data: { collectionMode: mode },
        where: { id: businessId },
      });
      if (mode === "OMARI")
        await tx.ownPaymentAccount.updateMany({
          data: { inUse: false },
          where: { businessId, inUse: true },
        });
      else {
        // One it had before comes back into use with the move.
        const kept = await tx.ownPaymentAccount.findFirst({
          orderBy: { createdAt: "desc" },
          select: { provider: true },
          where: { businessId },
        });
        const inUse = await tx.ownPaymentAccount.count({
          where: { businessId, inUse: true },
        });
        if (kept && inUse === 0)
          await tx.ownPaymentAccount.updateMany({
            data: { inUse: true },
            where: { businessId, provider: kept.provider },
          });
        if (!kept)
          await appendEvent(tx, {
            aggregateId: businessId,
            aggregateType: "business",
            payload: { businessId, mode },
            type: "payment_account.asked",
          });
      }
      await auditAs(tx, operator, {
        action: "payment_account.mode_changed",
        after: { mode },
        before: { mode: business.collectionMode },
        reason,
        resource: { id: businessId, type: "business" },
      });
    },
  );

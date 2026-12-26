import {
  AppError,
  type BusinessCategory,
  type BusinessRegistration,
  type BusinessStatus,
  type DeviceStatus,
  type MemberRole,
  type MembershipStatus,
  type PayerNetwork,
  type SubscriptionStatus,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { appendEvent } from "../../platform/outbox";
import { pageSize } from "../../platform/page-size";
import { moveBusiness } from "../businesses";
import { monthOf } from "../messaging";
import { planOf } from "../plans";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

export interface BusinessRow {
  category: BusinessCategory;
  createdAt: string;
  id: string;
  merchantCode: string;
  name: string;
  status: BusinessStatus;
}

/**
 * The businesses, newest first, 50 at a time (UI-SPEC 4.1 item 49): by
 * status, and by a search of the name or the whole merchant code.
 */
export const listBusinesses = (
  operator: OperatorContext,
  filter: { after?: string; search?: string; status?: BusinessStatus },
): Promise<{ businesses: BusinessRow[]; next: null | string }> =>
  withOperatorScope(operator, { permission: "merchant.read" }, async (tx) => {
    const search = filter.search?.trim();
    const where: Prisma.BusinessWhereInput = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.after ? { id: { lt: filter.after } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { merchantCode: search },
            ],
          }
        : {}),
    };
    const rows = await tx.business.findMany({
      orderBy: { id: "desc" },
      select: {
        category: true,
        createdAt: true,
        id: true,
        merchantCode: true,
        name: true,
        status: true,
      },
      take: pageSize() + 1,
      where,
    });
    const page = rows.slice(0, pageSize());
    return {
      businesses: page.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
    };
  });

export interface BusinessProfile extends BusinessRow {
  /** What Omari's operators did here, newest first; looking is not doing. */
  activity: {
    action: string;
    at: string;
    /** Null when a script did it. */
    by: null | string;
    id: string;
    reason: null | string;
  }[];
  branches: number;
  /** Its messages to customers: complaints kept, and whether Omari has stopped them. */
  messages: {
    /** The last few, for whoever may record one: they can name a customer. */
    complaintNotes: { at: string; id: string; note: string }[];
    complaints: number;
    stopped: null | { at: string; reason: string };
  };
  /** Whether a request to change the owner waits for an operator. */
  ownerChangePending: boolean;
  plan: { id: string; name: string };
  /** Texts a month: whether agreed for it alone, and what is left of this month's. */
  sms: { allowance: number; left: number; own: boolean };
  subscription: { paidThrough: null | string; status: SubscriptionStatus };
  phones: number;
  registration: BusinessRegistration;
  staff: number;
}

/** A business's profile: what any operator who may read merchants sees first. */
export const businessProfile = (
  operator: OperatorContext,
  businessId: string,
): Promise<BusinessProfile> =>
  withOperatorScope(
    operator,
    {
      businessId,
      permission: "merchant.read",
      read: {
        action: "merchant.profile_viewed",
        resource: { id: businessId, type: "business" },
      },
    },
    async (tx) => {
      const business = await tx.business.findUnique({
        select: {
          _count: {
            select: {
              branches: true,
              memberships: { where: { status: { not: "REMOVED" } } },
            },
          },
          category: true,
          createdAt: true,
          id: true,
          merchantCode: true,
          name: true,
          registration: true,
          status: true,
        },
        where: { id: businessId },
      });
      if (!business) throw new AppError("NOT_FOUND", "no such business");
      const { _count, createdAt, ...rest } = business;
      const settings = await tx.businessSettings.findUnique({
        select: { smsPausedAt: true, smsPausedReason: true },
        where: { businessId },
      });
      const plan = await planOf(tx, businessId);
      const own =
        (
          await tx.subscription.findUnique({
            select: { smsAllowance: true },
            where: { businessId },
          })
        )?.smsAllowance ?? null;
      const account = await tx.smsCreditAccount.findUnique({
        where: { businessId },
      });
      const done = await tx.auditEvent.findMany({
        orderBy: { occurredAt: "desc" },
        select: {
          action: true,
          actorId: true,
          id: true,
          occurredAt: true,
          reason: true,
        },
        take: 8,
        where: {
          NOT: [
            { action: { endsWith: "_viewed" } },
            { action: { endsWith: "_read" } },
            { action: "verification.check_recorded" },
          ],
          actorType: "OPERATOR",
          businessId,
        },
      });
      const names = new Map(
        (
          await tx.operator.findMany({
            select: { id: true, name: true },
            where: {
              id: { in: done.flatMap(({ actorId }) => actorId ?? []) },
            },
          })
        ).map(({ id, name }) => [id, name]),
      );
      const complaintNotes = operator.permissions.has("merchant.suspend")
        ? await tx.smsComplaint.findMany({
            orderBy: { createdAt: "desc" },
            select: { createdAt: true, id: true, note: true },
            take: 3,
            where: { businessId },
          })
        : [];
      return {
        ...rest,
        activity: done.map((entry) => ({
          action: entry.action,
          at: entry.occurredAt.toISOString(),
          by: names.get(entry.actorId ?? "") ?? null,
          id: entry.id,
          reason: entry.reason,
        })),
        branches: _count.branches,
        createdAt: createdAt.toISOString(),
        messages: {
          complaintNotes: complaintNotes.map((one) => ({
            at: one.createdAt.toISOString(),
            id: one.id,
            note: one.note,
          })),
          complaints: await tx.smsComplaint.count({ where: { businessId } }),
          stopped: settings?.smsPausedAt
            ? {
                at: settings.smsPausedAt.toISOString(),
                reason: settings.smsPausedReason ?? "",
              }
            : null,
        },
        ownerChangePending:
          (await tx.ownershipTransfer.count({
            where: { businessId, status: "PENDING" },
          })) > 0,
        phones: await tx.device.count({
          where: { businessId, status: { not: "REVOKED" } },
        }),
        plan: { id: plan.id, name: plan.name },
        sms: {
          allowance: plan.smsAllowance,
          left: monthOf(account)?.left ?? 0,
          own: own !== null,
        },
        subscription: await tx.subscription
          .findUnique({
            select: { paidThrough: true, status: true },
            where: { businessId },
          })
          .then((sub) => ({
            paidThrough: sub?.paidThrough?.toISOString() ?? null,
            status: sub?.status ?? "TRIAL",
          })),
        staff: _count.memberships,
      };
    },
  );

export interface BusinessRecord {
  branches: { location: null | string; name: string; status: string }[];
  phones: {
    /** The app version it last reported: who is still to update (runbook 10). */
    appVersion: null | string;
    code: string;
    lastSeenAt: null | string;
    name: null | string;
    status: DeviceStatus;
  }[];
  staff: {
    /** Whether an operator has locked their sign-in (runbook 7). */
    locked: boolean;
    name: null | string;
    personId: string;
    phone: string;
    role: MemberRole;
    status: MembershipStatus;
  }[];
  wallet: { confirmed: boolean; msisdn: string; network: PayerNetwork } | null;
}

/**
 * The parts of a business's record that name people and numbers: staff,
 * phones, branches, the payout wallet (UI-SPEC 4.1 item 50). It needs a
 * stated reason, which is kept in the audit trail where the merchant sees
 * it too (design 3.9).
 */
export const openBusinessRecord = (
  operator: OperatorContext,
  businessId: string,
  reason: string,
): Promise<BusinessRecord> =>
  withOperatorScope(
    operator,
    {
      businessId,
      permission: "merchant.read",
      read: {
        action: "merchant.record_opened",
        reason,
        resource: { id: businessId, type: "business" },
      },
    },
    async (tx) => {
      const business = await tx.business.findUnique({
        select: {
          branches: {
            orderBy: { id: "asc" },
            select: { location: true, name: true, status: true },
            take: 100,
          },
          memberships: {
            orderBy: { id: "asc" },
            select: {
              name: true,
              person: { select: { lockedAt: true, phone: true } },
              personId: true,
              role: true,
              status: true,
            },
            take: 200,
            where: { status: { not: "REMOVED" } },
          },
          verificationCase: {
            select: {
              walletMsisdn: true,
              walletNetwork: true,
              walletVerifiedAt: true,
            },
          },
        },
        where: { id: businessId },
      });
      if (!business) throw new AppError("NOT_FOUND", "no such business");
      const phones = await tx.device.findMany({
        orderBy: { id: "desc" },
        select: {
          appVersion: true,
          code: true,
          lastSeenAt: true,
          name: true,
          status: true,
        },
        take: 200,
        where: { businessId },
      });
      const wallet = business.verificationCase;
      return {
        branches: business.branches,
        phones: phones.map((phone) => ({
          ...phone,
          lastSeenAt: phone.lastSeenAt?.toISOString() ?? null,
        })),
        staff: business.memberships.map((member) => ({
          locked: member.person.lockedAt !== null,
          name: member.name,
          personId: member.personId,
          phone: member.person.phone,
          role: member.role,
          status: member.status,
        })),
        wallet:
          wallet?.walletMsisdn && wallet.walletNetwork
            ? {
                confirmed: wallet.walletVerifiedAt !== null,
                msisdn: wallet.walletMsisdn,
                network: wallet.walletNetwork,
              }
            : null,
      };
    },
  );

/**
 * Suspends an approved business, or reinstates a suspended one, with the
 * reason (UI-SPEC 4.1 item 51). Suspended, it reads its records and can
 * change nothing, start no payment and make no sale (design 2.3).
 */
export const setSuspended = (
  operator: OperatorContext,
  businessId: string,
  suspended: boolean,
  reason: string,
): Promise<void> =>
  withOperatorScope(
    operator,
    { businessId, permission: "merchant.suspend" },
    async (tx) => {
      const exists = await tx.business.count({ where: { id: businessId } });
      if (exists === 0) throw new AppError("NOT_FOUND", "no such business");
      const to = suspended ? "SUSPENDED" : "APPROVED";
      const from = await moveBusiness(tx, businessId, to);
      const type = suspended ? "business.suspended" : "business.reinstated";
      await appendEvent(tx, {
        aggregateId: businessId,
        aggregateType: "business",
        payload: { businessId },
        type,
      });
      await auditAs(tx, operator, {
        action: type,
        after: { status: to },
        before: { status: from },
        reason,
        resource: { id: businessId, type: "business" },
      });
    },
  );

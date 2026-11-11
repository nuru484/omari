import {
  AppError,
  type BankBusinessRow,
  type BankScope,
  newId,
} from "@omari/core";

import type { BankUserContext } from "./bank-user";

import { opsDb, type Tx, withTenant } from "../../platform/db";
import { currentContext } from "../../platform/logging";

/** The terms a bank is reading under: what the business allowed, and until when. */
export interface Authorised {
  expiresAt: Date;
  historyMonths: number;
  id: string;
  scope: BankScope;
}

/**
 * The businesses that authorise the signed-in person's bank now, soonest to
 * end first. The bank is not known to any one business's rows until they
 * are found, so this one narrow lookup runs as omari_ops and returns only
 * names and terms (design 3.6).
 *
 * ponytail: the first 200. A bank officer with more than that needs a
 * search, which arrives when one does.
 */
export async function authorisedBusinesses(
  bankUser: BankUserContext,
): Promise<BankBusinessRow[]> {
  const rows = await opsDb.dataAuthorization.findMany({
    orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
    select: {
      business: { select: { name: true } },
      businessId: true,
      expiresAt: true,
      historyMonths: true,
      scope: true,
    },
    take: 200,
    where: {
      bankId: bankUser.bankId,
      business: { status: { in: ["APPROVED", "SUSPENDED"] } },
      expiresAt: { gt: new Date() },
      revokedAt: null,
    },
  });
  return rows.map((row) => ({
    businessId: row.businessId,
    expiresAt: row.expiresAt.toISOString(),
    historyMonths: row.historyMonths,
    name: row.business.name,
    scope: row.scope,
  }));
}

/**
 * The one way a bank's person reads anything of a business (INV-16): in a
 * transaction scoped to that business, the authorisation of their bank is
 * looked for first, and the read is written down before any of it is
 * done, so there is no read without an authorisation and none without a
 * record the owner can see.
 *
 * A business that never authorised this bank is told of as one that does
 * not exist. One whose authorisation was ended or ran out answers that
 * access has ended, at the very next request (S22).
 */
export function withBankAccess<T>(
  bankUser: BankUserContext,
  businessId: string,
  read: { kind: "EXPORT" | "VIEW"; reference?: string; what: string },
  work: (tx: Tx, terms: Authorised) => Promise<T>,
): Promise<T> {
  return withTenant(businessId, async (tx) => {
    const latest = await tx.dataAuthorization.findFirst({
      orderBy: { id: "desc" },
      select: {
        expiresAt: true,
        historyMonths: true,
        id: true,
        revokedAt: true,
        scope: true,
      },
      where: { bankId: bankUser.bankId, businessId },
    });
    if (!latest) throw new AppError("NOT_FOUND", "never authorised");
    if (latest.revokedAt !== null || latest.expiresAt <= new Date())
      throw new AppError("BANK_ACCESS_ENDED", `authorisation ${latest.id}`);
    await tx.reportAccessLog.create({
      data: {
        authorizationId: latest.id,
        bankUserId: bankUser.id,
        businessId,
        id: newId(),
        ip: currentContext()?.ip ?? null,
        kind: read.kind,
        readerName: bankUser.name,
        reference: read.reference ?? null,
        what: read.what,
      },
    });
    return work(tx, latest);
  });
}

/** A business's name and what it authorised, for the head of its page. */
export const businessForBank = (
  bankUser: BankUserContext,
  businessId: string,
): Promise<BankBusinessRow & { since: string }> =>
  withBankAccess(
    bankUser,
    businessId,
    { kind: "VIEW", what: "profile" },
    async (tx, terms) => {
      const business = await tx.business.findUniqueOrThrow({
        select: { createdAt: true, name: true },
        where: { id: businessId },
      });
      return {
        businessId,
        expiresAt: terms.expiresAt.toISOString(),
        historyMonths: terms.historyMonths,
        name: business.name,
        scope: terms.scope,
        since: business.createdAt.toISOString(),
      };
    },
  );

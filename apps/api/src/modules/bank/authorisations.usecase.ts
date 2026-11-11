import {
  AppError,
  type BankAccessView,
  type BankAuthorisationView,
  type BankAuthoriseInput,
  type BankReadView,
  newId,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { requireApproved, withActor } from "../../platform/authz";

const DAY = 24 * 3_600_000;

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const stateOf = (
  row: { expiresAt: Date; revokedAt: Date | null },
  now: Date,
): BankAuthorisationView["state"] =>
  row.revokedAt ? "ENDED" : row.expiresAt <= now ? "EXPIRED" : "ACTIVE";

/**
 * What the owner sees of bank access (UI-SPEC 4.11 item 264): the banks
 * Omari works with, and every authorisation the business has given, newest
 * first, with whether it still stands.
 *
 * ponytail: the last 50 authorisations. A business authorises a handful of
 * banks in its life.
 */
export const bankAccess = (
  session: Session,
  businessId: string,
): Promise<BankAccessView> =>
  withActor(session, businessId, "bank.authorise", async (tx) => {
    const now = new Date();
    const rows = await tx.dataAuthorization.findMany({
      orderBy: { id: "desc" },
      select: {
        bank: { select: { id: true, name: true } },
        expiresAt: true,
        grantedAt: true,
        historyMonths: true,
        id: true,
        revokedAt: true,
        scope: true,
      },
      take: 50,
      where: { businessId },
    });
    return {
      authorisations: rows.map(({ revokedAt, ...row }) => ({
        ...row,
        endedAt: revokedAt?.toISOString() ?? null,
        expiresAt: row.expiresAt.toISOString(),
        grantedAt: row.grantedAt.toISOString(),
        state: stateOf({ expiresAt: row.expiresAt, revokedAt }, now),
      })),
      banks: await tx.bank.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true },
        take: 200,
        where: { active: true },
      }),
    };
  });

/**
 * The owner authorises a named bank to see the business's records: what,
 * how far back, and for how long (design 7.28). The route demands a fresh
 * code. One authorisation of a bank stands at a time, so a new one ends
 * the last; nothing a bank read before is touched.
 */
export const authoriseBank = (
  session: Session,
  businessId: string,
  input: BankAuthoriseInput,
): Promise<{ id: string }> =>
  withActor(session, businessId, "bank.authorise", async (tx, actor) => {
    requireApproved(actor);
    const bank = await tx.bank.findFirst({
      select: { name: true },
      where: { active: true, id: input.bankId },
    });
    if (!bank) throw new AppError("NOT_FOUND", "no such bank in use");
    const now = new Date();
    await tx.dataAuthorization.updateMany({
      data: { revokedAt: now, revokedBy: actor.personId },
      where: { bankId: input.bankId, businessId, revokedAt: null },
    });
    const id = newId();
    const expiresAt = new Date(now.getTime() + input.days * DAY);
    await tx.dataAuthorization.create({
      data: {
        bankId: input.bankId,
        businessId,
        expiresAt,
        grantedAt: now,
        grantedBy: actor.personId,
        historyMonths: input.historyMonths,
        id,
        scope: input.scope,
      },
    });
    await writeAudit(tx, {
      action: "bank_access.authorised",
      actor: { id: actor.personId, type: "PERSON" },
      after: {
        bank: bank.name,
        expiresAt: expiresAt.toISOString(),
        historyMonths: input.historyMonths,
        scope: input.scope,
      },
      realm: actor.via,
      resource: { id, type: "data_authorization" },
    });
    return { id };
  });

/**
 * The owner ends an authorisation, at once (design 7.28): the bank's very
 * next read is refused. It needs no fresh code, and a suspended business
 * may still do it: stopping must always be possible. Ending what has
 * already ended changes nothing.
 */
export const endBankAccess = (
  session: Session,
  businessId: string,
  id: string,
): Promise<void> =>
  withActor(session, businessId, "bank.authorise", async (tx, actor) => {
    const found = await tx.dataAuthorization.findFirst({
      select: { bank: { select: { name: true } }, revokedAt: true },
      where: { businessId, id },
    });
    if (!found) throw new AppError("NOT_FOUND", "no such authorisation");
    const ended = await tx.dataAuthorization.updateMany({
      data: { revokedAt: new Date(), revokedBy: actor.personId },
      where: { businessId, id, revokedAt: null },
    });
    if (ended.count === 1)
      await writeAudit(tx, {
        action: "bank_access.ended",
        actor: { id: actor.personId, type: "PERSON" },
        after: { bank: found.bank.name },
        realm: actor.via,
        resource: { id, type: "data_authorization" },
      });
  });

/**
 * Every time a bank's person read the business's records, newest first, 50
 * at a time (UI-SPEC 4.11 item 265). `after` is the last row of the page
 * before.
 */
export const bankReads = (
  session: Session,
  businessId: string,
  after?: string,
): Promise<{ next: null | string; reads: BankReadView[] }> =>
  withActor(session, businessId, "bank.authorise", async (tx) => {
    const rows = await tx.reportAccessLog.findMany({
      orderBy: { id: "desc" },
      select: {
        at: true,
        authorization: { select: { bank: { select: { name: true } } } },
        id: true,
        kind: true,
        readerName: true,
        reference: true,
        what: true,
      },
      take: 51,
      where: { businessId, ...(after ? { id: { lt: after } } : {}) },
    });
    const page = rows.slice(0, 50);
    return {
      next: rows.length > 50 ? (page.at(-1)?.id ?? null) : null,
      reads: page.map((row) => ({
        at: row.at.toISOString(),
        bank: row.authorization.bank.name,
        id: row.id,
        kind: row.kind,
        reader: row.readerName,
        reference: row.reference,
        what: row.what,
      })),
    };
  });

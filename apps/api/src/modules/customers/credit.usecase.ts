import {
  AppError,
  can,
  type CreditAccount,
  type CreditBook,
  type CreditPayment,
  type CreditStanding,
  type CreditTerms,
  type CreditWriteOff,
  localPhone,
  type MemberRole,
  type Permission,
} from "@omari/core";

import { pageSize } from "../../platform/page-size";
import { writeAudit } from "../../platform/audit";
import { requireTrading, withActor } from "../../platform/authz";
import { type Db, opsDb, type Tx } from "../../platform/db";
import { alert } from "../../platform/logging";
import { recordCreditPayment, resolveCustomer } from "./customers.usecase";
import { shareOverInvoices } from "./invoice-payments";

/*
 * The credit book (design 7.17): what each customer owes, entry by entry.
 * Entries are only ever added, and the balance kept on the customer moves
 * with each one in the same transaction (INV-11); a nightly check proves
 * the two still agree.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Who is writing in the book, as a use case or a phone's queued operation knows them. */
export interface Bookkeeper {
  businessId: string;
  membershipId: string;
  permissions: readonly Permission[];
  personId: string;
  role: MemberRole;
  via: "APP" | "WEB";
}

const day = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;

/**
 * When what each customer still owes was first owed. Payments settle the
 * oldest credit first, so what is owed now is the newest credit: a charge
 * is still owed, at least in part, while the charges after it come to less
 * than the balance.
 */
export async function owingSince(
  tx: Tx,
  businessId: string,
  customerIds: string[],
): Promise<Map<string, Date>> {
  if (customerIds.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ customer_id: string; since: Date }[]>`
    SELECT customer_id, MIN(occurred_at) AS since FROM (
      SELECT e.customer_id, e.occurred_at, e.amount, k.balance,
             SUM(e.amount) OVER (
               PARTITION BY e.customer_id ORDER BY e.occurred_at DESC, e.id DESC
             ) AS up_to_here
      FROM credit_entry e
      JOIN customer k ON k.business_id = e.business_id AND k.id = e.customer_id
      WHERE e.business_id = ${businessId}::uuid
        AND e.customer_id = ANY(${customerIds}::uuid[])
        AND e.amount > 0 AND k.balance > 0
    ) charged
    WHERE up_to_here - amount < balance
    GROUP BY customer_id`;
  return new Map(rows.map((row) => [row.customer_id, row.since]));
}

const standingOf = (
  customer: {
    balance: bigint;
    creditDueOn: Date | null;
    creditLimit: bigint | null;
  },
  since: Date | undefined,
): CreditStanding => ({
  balance: customer.balance.toString(),
  dueOn: day(customer.creditDueOn),
  limit: customer.creditLimit?.toString() ?? null,
  owingSince: since?.toISOString() ?? null,
});

/**
 * Whether charging this much more would take a customer over the limit
 * the shop set for them. A customer with no limit is never over it.
 */
export async function overLimit(
  tx: Tx,
  businessId: string,
  customerId: string,
  charge: bigint,
): Promise<boolean> {
  const customer = await tx.customer.findUnique({
    select: { balance: true, creditLimit: true },
    where: { businessId_id: { businessId, id: customerId } },
  });
  return (
    customer?.creditLimit != null &&
    customer.balance + charge > customer.creditLimit
  );
}

/** The customer a credit entry is for, in use. */
async function debtor(tx: Tx, businessId: string, id: string) {
  const customerId = await resolveCustomer(tx, businessId, id);
  const customer = customerId
    ? await tx.customer.findUnique({
        where: { businessId_id: { businessId, id: customerId } },
      })
    : null;
  if (!customer) throw new AppError("NOT_FOUND", "no such customer");
  return customer;
}

async function readAccount(
  tx: Tx,
  businessId: string,
  id: string,
  after?: string,
): Promise<CreditAccount> {
  const customer = await debtor(tx, businessId, id);
  const rows = await tx.creditEntry.findMany({
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    select: {
      amount: true,
      createdBy: true,
      evidenceClass: true,
      id: true,
      note: true,
      occurredAt: true,
      sale: { select: { id: true, number: true } },
      type: true,
    },
    take: pageSize() + 1,
    where: { businessId, customerId: customer.id },
    ...(after
      ? { cursor: { businessId_id: { businessId, id: after } }, skip: 1 }
      : {}),
  });
  const page = rows.slice(0, pageSize());
  const writers = await tx.membership.findMany({
    select: { id: true, name: true, person: { select: { phone: true } } },
    where: {
      businessId,
      id: { in: page.flatMap((row) => row.createdBy ?? []) },
    },
  });
  const nameOf = (membershipId: null | string) => {
    const member = writers.find((one) => one.id === membershipId);
    return member ? (member.name ?? localPhone(member.person.phone)) : null;
  };
  const since = await owingSince(tx, businessId, [customer.id]);
  return {
    ...standingOf(customer, since.get(customer.id)),
    entries: page.map((row) => ({
      amount: row.amount.toString(),
      at: row.occurredAt.toISOString(),
      by: nameOf(row.createdBy),
      id: row.id,
      note: row.note,
      sale: row.sale,
      type: row.type,
      verified: row.evidenceClass === "PROVIDER_VERIFIED",
    })),
    next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
  };
}

export const creditAccount = (
  session: Session,
  businessId: string,
  customerId: string,
  after?: string,
): Promise<CreditAccount> =>
  withActor(session, businessId, "customer.view", (tx) =>
    readAccount(tx, businessId, customerId, after),
  );

/**
 * Writes cash a customer paid into their book, in the caller's transaction:
 * the shop's own word (design 7.17). Recorded twice under one id, it is one
 * payment. Paying more than is owed is taken as it happened: the book then
 * shows the shop owing the customer, never hidden.
 */
export async function payCredit(
  tx: Tx,
  by: Bookkeeper,
  customerId: string,
  payment: Pick<CreditPayment, "amount" | "id"> & {
    invoiceId?: string;
    note?: null | string;
  },
  occurredAt: Date,
): Promise<void> {
  if (!can(by, "credit.collect"))
    throw new AppError("FORBIDDEN", `credit.collect: ${by.role} lacks it`);
  const { businessId } = by;
  const customer = await debtor(tx, businessId, customerId);
  const again = await tx.creditEntry.count({
    where: { businessId, id: payment.id },
  });
  if (again > 0) return;
  if (customer.anonymisedAt)
    throw new AppError("CONFLICT", "the customer was forgotten");
  await recordCreditPayment(tx, {
    amount: payment.amount,
    businessId,
    createdBy: by.membershipId,
    customerId: customer.id,
    id: payment.id,
    ...(payment.invoiceId ? { invoiceId: payment.invoiceId } : {}),
    note: payment.note ?? null,
    occurredAt,
  });
  await writeAudit(tx, {
    action: "credit.paid",
    actor: { id: by.personId, type: "PERSON" },
    after: { amount: payment.amount.toString() },
    realm: by.via,
    resource: { id: customer.id, type: "customer" },
  });
}

/** Records cash a customer paid, from the web or an online phone. */
export const takeCreditPayment = (
  session: Session,
  businessId: string,
  customerId: string,
  payment: CreditPayment,
): Promise<CreditAccount> =>
  withActor(session, businessId, "credit.collect", async (tx, actor) => {
    requireTrading(actor);
    await payCredit(tx, actor, customerId, payment, new Date());
    return readAccount(tx, businessId, customerId);
  });

/**
 * Forgives some or all of what a customer owes, with why (design 7.17). No
 * more than they owe: a write-off never makes the shop owe the customer.
 */
export const writeOffCredit = (
  session: Session,
  businessId: string,
  customerId: string,
  input: CreditWriteOff,
): Promise<CreditAccount> =>
  withActor(session, businessId, "credit.write_off", async (tx, actor) => {
    requireTrading(actor);
    const customer = await debtor(tx, businessId, customerId);
    const again = await tx.creditEntry.count({
      where: { businessId, id: input.id },
    });
    if (again > 0) return readAccount(tx, businessId, customer.id);
    // The row is held from here: two write-offs at once cannot both fit.
    const [held] = await tx.$queryRaw<{ balance: bigint }[]>`
      SELECT balance FROM customer
      WHERE business_id = ${businessId}::uuid AND id = ${customer.id}::uuid
      FOR UPDATE`;
    if (!held || input.amount > held.balance)
      throw new AppError("VALIDATION_FAILED", "more than the customer owes", {
        field: "amount",
      });
    await tx.creditEntry.create({
      data: {
        amount: 0n - input.amount,
        businessId,
        createdBy: actor.membershipId,
        customerId: customer.id,
        id: input.id,
        note: input.reason,
        occurredAt: new Date(),
        type: "WRITE_OFF",
      },
    });
    await tx.customer.update({
      data: { balance: { decrement: input.amount } },
      where: { businessId_id: { businessId, id: customer.id } },
    });
    // What was forgiven is no longer waited for on their invoices either.
    await shareOverInvoices(tx, {
      amount: input.amount,
      businessId,
      customerId: customer.id,
      entryId: input.id,
    });
    await writeAudit(tx, {
      action: "credit.written_off",
      actor: { id: actor.personId, type: "PERSON" },
      after: { amount: input.amount.toString() },
      realm: actor.via,
      reason: input.reason,
      resource: { id: customer.id, type: "customer" },
    });
    return readAccount(tx, businessId, customer.id);
  });

/** Sets the most a customer may owe, and the day it is due. Either may be none. */
export const setCreditTerms = (
  session: Session,
  businessId: string,
  customerId: string,
  terms: CreditTerms,
): Promise<CreditAccount> =>
  withActor(session, businessId, "credit.terms", async (tx, actor) => {
    requireTrading(actor);
    const customer = await debtor(tx, businessId, customerId);
    if (customer.anonymisedAt)
      throw new AppError("CONFLICT", "the customer was forgotten");
    const dueOn = terms.dueOn ? new Date(`${terms.dueOn}T00:00:00.000Z`) : null;
    await tx.customer.update({
      data: { creditDueOn: dueOn, creditLimit: terms.limit },
      where: { businessId_id: { businessId, id: customer.id } },
    });
    await writeAudit(tx, {
      action: "credit.terms_set",
      actor: { id: actor.personId, type: "PERSON" },
      after: { dueOn: terms.dueOn, limit: terms.limit?.toString() ?? null },
      before: {
        dueOn: day(customer.creditDueOn),
        limit: customer.creditLimit?.toString() ?? null,
      },
      realm: actor.via,
      resource: { id: customer.id, type: "customer" },
    });
    return readAccount(tx, businessId, customer.id);
  });

const MOST_DEBTORS = 200;

/**
 * The credit book: who owes the shop, the largest first, with how old each
 * debt is; or whom the shop owes, where a payment went over.
 * ponytail: the first 200 by amount, with the total over everyone. A shop
 * with more debtors than that needs paging by amount.
 */
export const creditBook = (
  session: Session,
  businessId: string,
  show: "OWED" | "OWING",
): Promise<CreditBook> =>
  withActor(session, businessId, "customer.view", async (tx) => {
    const where = {
      balance: show === "OWING" ? { gt: 0n } : { lt: 0n },
      businessId,
    };
    const rows = await tx.customer.findMany({
      orderBy: [{ balance: show === "OWING" ? "desc" : "asc" }, { id: "asc" }],
      take: MOST_DEBTORS + 1,
      where,
    });
    const page = rows.slice(0, MOST_DEBTORS);
    const total = await tx.customer.aggregate({
      _sum: { balance: true },
      where,
    });
    const since = await owingSince(
      tx,
      businessId,
      page.map((row) => row.id),
    );
    return {
      customers: page.map((row) => ({
        ...standingOf(row, since.get(row.id)),
        id: row.id,
        name: row.name,
        phone: row.phone,
      })),
      more: rows.length > MOST_DEBTORS,
      total: (total._sum.balance ?? 0n).toString(),
    };
  });

/**
 * The nightly proof of INV-11 (design 7.17): every customer's balance
 * against the sum of their entries, across all businesses. A difference is
 * never corrected here: it is raised for a person to look at.
 */
export async function checkCredit(db: Db = opsDb): Promise<number> {
  const wrong = await db.$queryRaw<
    { balance: bigint; business_id: string; entries: bigint; id: string }[]
  >`
    SELECT k.business_id, k.id, k.balance,
           COALESCE(SUM(e.amount), 0)::bigint AS entries
    FROM customer k
    LEFT JOIN credit_entry e
      ON e.business_id = k.business_id AND e.customer_id = k.id
    GROUP BY k.business_id, k.id, k.balance
    HAVING k.balance <> COALESCE(SUM(e.amount), 0)`;
  // The first hundred say enough: more than that is one cause, not many.
  for (const found of wrong.slice(0, 100))
    alert("credit balance does not equal its entries", {
      balance: found.balance.toString(),
      businessId: found.business_id,
      customerId: found.id,
      entries: found.entries.toString(),
    });
  return wrong.length;
}

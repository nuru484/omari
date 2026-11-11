import {
  AppError,
  can,
  type CustomerInput,
  type CustomerRow,
  type CustomerSaved,
  type MemberRole,
  newId,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { requireApproved, withActor } from "../../platform/authz";
import { isUniqueViolation, type Tx } from "../../platform/db";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const VIEW = { id: true, name: true, phone: true } as const;

/** The customer an id stands for: itself, or the one it was merged into. */
export async function resolveCustomer(
  tx: Tx,
  businessId: string,
  id: string,
): Promise<null | string> {
  const own = await tx.customer.count({ where: { businessId, id } });
  if (own > 0) return id;
  const alias = await tx.customerAlias.findUnique({
    select: { customerId: true },
    where: { businessId_aliasId: { aliasId: id, businessId } },
  });
  return alias?.customerId ?? null;
}

/**
 * Adds a customer, or hears of one again (design 7.10, 7.17). The id comes
 * from the phone or browser that added them. A number the business already
 * has under another id is the same person: the new id is kept as an alias
 * of the customer already there, so two phones that both added Ama while
 * offline end up with one Ama. An id already known only takes a new name.
 */
export async function saveCustomer(
  tx: Tx,
  by: {
    businessId: string;
    membershipId: string;
    personId: string;
    role: MemberRole;
    via: "APP" | "WEB";
  },
  input: CustomerInput,
): Promise<CustomerSaved> {
  if (!can(by.role, "customer.create"))
    throw new AppError("FORBIDDEN", `customer.create: ${by.role} lacks it`);
  const { businessId } = by;
  const canonical = await resolveCustomer(tx, businessId, input.id);
  if (canonical) {
    const where = { businessId_id: { businessId, id: canonical } };
    const held = await tx.customer.findUniqueOrThrow({ select: VIEW, where });
    // An id that was merged away changes nothing: the customer already
    // there keeps their name.
    if (canonical !== input.id)
      return { customer: held, mergedInto: canonical };
    // Their number is what makes them this customer, and stays; a name can change.
    if (held.name === input.name || held.phone !== input.phone)
      return { customer: held, mergedInto: null };
    const customer = await tx.customer.update({
      data: { name: input.name, updatedAt: new Date() },
      select: VIEW,
      where,
    });
    return { customer, mergedInto: null };
  }

  const same = await tx.customer.findUnique({
    select: VIEW,
    where: { businessId_phone: { businessId, phone: input.phone } },
  });
  if (same) {
    await tx.customerAlias.create({
      data: { aliasId: input.id, businessId, customerId: same.id },
    });
    return { customer: same, mergedInto: same.id };
  }
  const customer = await tx.customer.create({
    data: { ...input, businessId, createdBy: by.membershipId },
    select: VIEW,
  });
  await writeAudit(tx, {
    action: "customer.created",
    actor: { id: by.personId, type: "PERSON" },
    // The number is the customer's own: the trail says one was added, not whose.
    after: { name: input.name },
    realm: by.via,
    resource: { id: customer.id, type: "customer" },
  });
  return { customer, mergedInto: null };
}

/** Adds a customer from the web or an online phone. */
export async function createCustomer(
  session: Session,
  businessId: string,
  input: CustomerInput,
): Promise<CustomerSaved> {
  const save = () =>
    withActor(session, businessId, "customer.create", async (tx, actor) => {
      requireApproved(actor);
      return saveCustomer(tx, { ...actor, role: actor.role }, input);
    });
  try {
    return await save();
  } catch (error) {
    // Someone added the same number or id a moment ago: now it is there to find.
    if (isUniqueViolation(error)) return save();
    throw error;
  }
}

/**
 * A business's customers by name, 50 at a time, found by part of a name
 * or of a number. They belong to the business: nobody else reads them.
 */
export const listCustomers = (
  session: Session,
  businessId: string,
  filter: { after?: string; owing?: "1"; search?: string },
): Promise<{ customers: CustomerRow[]; next: null | string }> =>
  withActor(session, businessId, "customer.view", async (tx) => {
    const { after, search } = filter;
    const digits = search?.replace(/\D/g, "").replace(/^0/, "");
    const rows = await tx.customer.findMany({
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { ...VIEW, balance: true },
      take: 51,
      where: {
        // Someone who asked to be forgotten is in no list.
        anonymisedAt: null,
        businessId,
        ...(filter.owing ? { balance: { gt: 0n } } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                ...(digits && digits.length >= 3
                  ? [{ phone: { contains: digits } }]
                  : []),
              ],
            }
          : {}),
      },
      ...(after
        ? { cursor: { businessId_id: { businessId, id: after } }, skip: 1 }
        : {}),
    });
    const page = rows.slice(0, 50);
    return {
      customers: page.map((row) => ({
        ...row,
        balance: row.balance.toString(),
      })),
      next: rows.length > 50 ? (page.at(-1)?.id ?? null) : null,
    };
  });

/**
 * Writes a payment into a customer's credit book and takes it off what
 * they owe (design 7.17), in the caller's transaction. A payment that came
 * through a repayment link is the provider's word and is written once a
 * link; any other is the shop's own. Returns false, changing nothing, when
 * that link's payment is already in the book.
 */
export async function recordCreditPayment(
  tx: Tx,
  payment: {
    amount: bigint;
    businessId: string;
    /** The member who took it, for cash the shop records. */
    createdBy?: string;
    customerId: string;
    /** Made by whoever records it; one is made here when none is given. */
    id?: string;
    note?: null | string;
    occurredAt: Date;
    repaymentId?: string;
  },
): Promise<boolean> {
  const { amount, businessId, customerId, repaymentId } = payment;
  if (amount <= 0n) throw new AppError("AMOUNT_MISMATCH", "nothing paid");
  if (repaymentId) {
    const written = await tx.creditEntry.count({
      where: { businessId, repaymentId },
    });
    if (written > 0) return false;
  }
  await tx.creditEntry.create({
    data: {
      amount: 0n - amount,
      businessId,
      createdBy: payment.createdBy ?? null,
      customerId,
      evidenceClass: repaymentId ? "PROVIDER_VERIFIED" : "MERCHANT_REPORTED",
      id: payment.id ?? newId(),
      note: payment.note ?? null,
      occurredAt: payment.occurredAt,
      repaymentId: repaymentId ?? null,
      type: "PAYMENT",
    },
  });
  await tx.customer.update({
    data: { balance: { decrement: amount } },
    where: { businessId_id: { businessId, id: customerId } },
  });
  return true;
}

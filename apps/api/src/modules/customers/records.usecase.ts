import {
  AppError,
  CONSENT_WORDING,
  type CustomerEdit,
  type CustomerImportPlan,
  type CustomerNote,
  type CustomerRecord,
  FORGOTTEN_CUSTOMER,
  localPhone,
  MAX_CUSTOMER_ROWS,
  Money,
  newId,
  zCustomerEdit,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { type Actor, requireTrading, withActor } from "../../platform/authz";
import { csvLine, plainCell, parseCsv } from "../../platform/csv";
import { isUniqueViolation, type Tx } from "../../platform/db";
import { consentOf } from "./consent.usecase";
import { resolveCustomer } from "./customers.usecase";

/*
 * A customer's record (design 7.17): who they are, what they owe, what
 * they bought and what staff wrote down about them. Customers belong to
 * the business. An owner can take the list out, bring one in, and forget a
 * customer who asks to be: the name and number go, the money that moved
 * stays.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

async function readCustomer(
  tx: Tx,
  actor: Actor,
  id: string,
): Promise<CustomerRecord> {
  const { businessId } = actor;
  // An id a phone made for a number the business already had stands for
  // the customer already there.
  const customerId = await resolveCustomer(tx, businessId, id);
  const customer = customerId
    ? await tx.customer.findUnique({
        include: {
          notes: { orderBy: { id: "desc" }, take: 20 },
        },
        where: { businessId_id: { businessId, id: customerId } },
      })
    : null;
  if (!customer) throw new AppError("NOT_FOUND", "no such customer");

  // What they bought, at the branches the reader works at.
  const theirs = {
    businessId,
    customerId: customer.id,
    ...(actor.branches === "ALL"
      ? {}
      : { branchId: { in: [...actor.branches] } }),
  };
  const [purchases, completed, authors] = [
    await tx.sale.findMany({
      orderBy: { id: "desc" },
      select: {
        id: true,
        number: true,
        occurredAt: true,
        status: true,
        total: true,
      },
      take: 20,
      where: theirs,
    }),
    await tx.sale.aggregate({
      _count: true,
      _sum: { total: true },
      where: { ...theirs, status: "COMPLETED" },
    }),
    await tx.membership.findMany({
      select: { id: true, name: true, person: { select: { phone: true } } },
      where: {
        businessId,
        id: { in: customer.notes.map((note) => note.createdBy) },
      },
    }),
  ];
  const nameOf = (membershipId: string) => {
    const member = authors.find((one) => one.id === membershipId);
    return member ? (member.name ?? localPhone(member.person.phone)) : null;
  };
  return {
    anonymised: customer.anonymisedAt !== null,
    balance: customer.balance.toString(),
    consent: await consentOf(tx, customer),
    createdAt: customer.createdAt.toISOString(),
    id: customer.id,
    name: customer.name,
    notes: customer.notes.map((note) => ({
      at: note.createdAt.toISOString(),
      by: nameOf(note.createdBy),
      id: note.id,
      text: note.text,
    })),
    phone: customer.phone,
    purchases: purchases.map((sale) => ({
      id: sale.id,
      number: sale.number,
      occurredAt: sale.occurredAt.toISOString(),
      status: sale.status,
      total: sale.total.toString(),
    })),
    sales: completed._count,
    spent: (completed._sum.total ?? 0n).toString(),
  };
}

export const getCustomer = (
  session: Session,
  businessId: string,
  customerId: string,
): Promise<CustomerRecord> =>
  withActor(session, businessId, "customer.view", (tx, actor) =>
    readCustomer(tx, actor, customerId),
  );

/** The customer a record is of, in use: not one who was forgotten. */
async function inUse(tx: Tx, businessId: string, id: string) {
  const customerId = await resolveCustomer(tx, businessId, id);
  const customer = customerId
    ? await tx.customer.findUnique({
        where: { businessId_id: { businessId, id: customerId } },
      })
    : null;
  if (!customer) throw new AppError("NOT_FOUND", "no such customer");
  if (customer.anonymisedAt)
    throw new AppError("CONFLICT", "the customer was forgotten");
  return customer;
}

/**
 * Puts a customer's name or number right. A number another customer of
 * the business already has is refused: one customer a number.
 */
export async function editCustomer(
  session: Session,
  businessId: string,
  customerId: string,
  edit: CustomerEdit,
): Promise<CustomerRecord> {
  try {
    return await withActor(
      session,
      businessId,
      "customer.create",
      async (tx, actor) => {
        requireTrading(actor);
        const customer = await inUse(tx, businessId, customerId);
        const renumbered = customer.phone !== edit.phone;
        if (renumbered || customer.name !== edit.name) {
          await tx.customer.update({
            data: { name: edit.name, phone: edit.phone, updatedAt: new Date() },
            where: { businessId_id: { businessId, id: customer.id } },
          });
          await writeAudit(tx, {
            action: "customer.changed",
            actor: { id: actor.personId, type: "PERSON" },
            // The number is the customer's own: the trail says it changed, not to what.
            after: { name: edit.name, numberChanged: renumbered },
            before: { name: customer.name },
            realm: actor.via,
            resource: { id: customer.id, type: "customer" },
          });
        }
        return readCustomer(tx, actor, customer.id);
      },
    );
  } catch (error) {
    if (isUniqueViolation(error))
      throw new AppError("CONFLICT", "another customer has that number", {
        field: "phone",
      });
    throw error;
  }
}

/** Writes a note on a customer. Saved twice, it is one note. */
export const noteCustomer = (
  session: Session,
  businessId: string,
  customerId: string,
  note: CustomerNote,
): Promise<CustomerRecord> =>
  withActor(session, businessId, "customer.create", async (tx, actor) => {
    requireTrading(actor);
    const customer = await inUse(tx, businessId, customerId);
    const again = await tx.customerNote.count({
      where: { businessId, id: note.id },
    });
    if (again === 0)
      await tx.customerNote.create({
        data: {
          businessId,
          createdBy: actor.membershipId,
          customerId: customer.id,
          id: note.id,
          text: note.text,
        },
      });
    return readCustomer(tx, actor, customer.id);
  });

/**
 * The business's customers as a sheet: name, number, what each owes. Only
 * the owner takes the list out, after confirming a fresh code, and the
 * trail says that it was taken and how many (design 7.17).
 */
export const exportCustomers = (
  session: Session,
  businessId: string,
): Promise<string> =>
  withActor(session, businessId, "customer.export", async (tx, actor) => {
    const rows = await tx.customer.findMany({
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { balance: true, name: true, phone: true },
      where: { anonymisedAt: null, businessId },
    });
    await writeAudit(tx, {
      action: "customer.exported",
      actor: { id: actor.personId, type: "PERSON" },
      after: { customers: rows.length },
      realm: actor.via,
      resource: { id: businessId, type: "business" },
    });
    return `${[
      ["name", "phone", "owes"],
      ...rows.map((row) => [
        plainCell(row.name),
        // With its spaces a spreadsheet keeps it as text, leading zero and all.
        localPhone(row.phone),
        Money.format(Money.of(row.balance)).replace(/^GHS\s*/, ""),
      ]),
    ]
      .map(csvLine)
      .join("\r\n")}\r\n`;
  });

/** The sheet an owner starts from: spaces keep the leading 0 in a spreadsheet. */
const CUSTOMER_TEMPLATE = `${[
  ["name", "phone", "owes"],
  ["Ama Mensah", "024 123 4567", "120.50"],
  ["Kofi Boateng", "055 987 6543", ""],
]
  .map(csvLine)
  .join("\r\n")}\r\n`;

export const customerTemplate = (
  session: Session,
  businessId: string,
): Promise<string> =>
  withActor(session, businessId, "customer.import", () =>
    Promise.resolve(CUSTOMER_TEMPLATE),
  );

/** Reads a sheet of customers: who can be added, and what is wrong with the rest. */
function readSheet(text: string) {
  const problems: CustomerImportPlan["problems"] = [];
  const sheet = parseCsv(text);
  const header = (sheet[0] ?? []).map((name) => name.trim().toLowerCase());
  const at = {
    name: header.indexOf("name"),
    // What each already owes the shop, in cedis: an optional column.
    owes: header.indexOf("owes"),
    phone: header.indexOf("phone"),
  };
  if (at.name < 0 || at.phone < 0)
    return {
      problems: [
        {
          line: 1,
          message:
            'The first row must name a "name" column and a "phone" column.',
        },
      ],
      rows: [],
    };
  const rows: { name: string; owes: bigint; phone: string }[] = [];
  const seen = new Set<string>();
  sheet.slice(1).forEach((fields, index) => {
    if (fields.every((field) => field.trim() === "")) return;
    const line = index + 2;
    if (rows.length + problems.length >= MAX_CUSTOMER_ROWS) {
      if (rows.length + problems.length === MAX_CUSTOMER_ROWS)
        problems.push({
          line,
          message: `A sheet holds at most ${String(MAX_CUSTOMER_ROWS)} customers. Send the rest in another.`,
        });
      return;
    }
    const read = zCustomerEdit.safeParse({
      name: fields[at.name] ?? "",
      phone: fields[at.phone] ?? "",
    });
    if (!read.success) {
      problems.push({
        line,
        message: read.error.issues.some((issue) => issue.path[0] === "phone")
          ? "The phone is not a Ghanaian number."
          : "The name is missing, or longer than 120 letters.",
      });
      return;
    }
    if (seen.has(read.data.phone)) {
      problems.push({ line, message: "The number is in the sheet twice." });
      return;
    }
    let owes = 0n;
    const owed = at.owes < 0 ? "" : (fields[at.owes] ?? "").trim();
    if (owed !== "")
      try {
        owes = Money.parse(owed.replaceAll(",", ""));
      } catch {
        owes = -1n;
      }
    if (owes < 0n) {
      problems.push({
        line,
        message: "What they owe is not an amount, such as 120.50.",
      });
      return;
    }
    seen.add(read.data.phone);
    rows.push({ ...read.data, owes });
  });
  return { problems, rows };
}

/**
 * Brings in a sheet of customers. A number the business already has is
 * left as it is. Nothing is added without the owner's word that these
 * customers agreed to be on the shop's list (design 7.18), and the trail
 * keeps that the word was given.
 */
export const importCustomers = (
  session: Session,
  businessId: string,
  input: { attested: boolean; commit: boolean; csv: string },
): Promise<CustomerImportPlan> =>
  withActor(
    session,
    businessId,
    "customer.import",
    async (tx, actor) => {
      requireTrading(actor);
      const { problems, rows } = readSheet(input.csv);
      const held = new Set(
        (
          await tx.customer.findMany({
            select: { phone: true },
            where: { businessId, phone: { in: rows.map((row) => row.phone) } },
          })
        ).map((row) => row.phone),
      );
      const fresh = rows.filter((row) => !held.has(row.phone));
      const plan: CustomerImportPlan = {
        existing: rows.length - fresh.length,
        problems: problems.slice(0, 100),
        valid: fresh.length,
      };
      if (!input.commit) return plan;
      if (!input.attested)
        throw new AppError(
          "VALIDATION_FAILED",
          "the owner has not said these customers agreed",
          { field: "attested" },
        );
      // What a customer already owed opens their credit book (design 7.17).
      const made = fresh.map((row) => ({ ...row, id: newId() }));
      const now = new Date();
      const added = await tx.customer.createMany({
        data: made.map((row) => ({
          balance: row.owes,
          businessId,
          // The owner's word that they agreed opts them in (design 7.18):
          // these are new customers, so nobody who said stop is among them.
          consent: "GRANTED" as const,
          consentAt: now,
          createdBy: actor.membershipId,
          id: row.id,
          name: row.name,
          phone: row.phone,
        })),
      });
      await tx.consentEvent.createMany({
        data: made.map((row) => ({
          actorId: actor.membershipId,
          businessId,
          customerId: row.id,
          granted: true,
          id: newId(),
          occurredAt: now,
          source: "IMPORT" as const,
          wordingVersion: CONSENT_WORDING.version,
        })),
      });
      const owing = made.filter((row) => row.owes > 0n);
      if (owing.length > 0)
        await tx.creditEntry.createMany({
          data: owing.map((row) => ({
            amount: row.owes,
            businessId,
            createdBy: actor.membershipId,
            customerId: row.id,
            id: newId(),
            note: "Owed before Omari",
            occurredAt: now,
            type: "OPENING" as const,
          })),
        });
      await writeAudit(tx, {
        action: "customer.imported",
        actor: { id: actor.personId, type: "PERSON" },
        after: { added: added.count, attested: true, owing: owing.length },
        realm: actor.via,
        resource: { id: businessId, type: "business" },
      });
      return { ...plan, added: added.count };
    },
    // A sheet of thousands takes longer than a use case usually may.
    60_000,
  );

/**
 * Forgets a customer who asked to be (design 7.17): the name, the number
 * and the notes go, and they leave every phone's list. Their sales and
 * their credit book stay, under no name: the money moved whoever they
 * were. Someone who still owes, or is owed, is not forgotten until that is
 * settled. Forgotten twice, it is once.
 */
export const forgetCustomer = (
  session: Session,
  businessId: string,
  customerId: string,
  reason: string,
): Promise<CustomerRecord> =>
  withActor(session, businessId, "customer.erase", async (tx, actor) => {
    requireTrading(actor);
    const resolved = await resolveCustomer(tx, businessId, customerId);
    const customer = resolved
      ? await tx.customer.findUnique({
          where: { businessId_id: { businessId, id: resolved } },
        })
      : null;
    if (!customer) throw new AppError("NOT_FOUND", "no such customer");
    if (customer.anonymisedAt) return readCustomer(tx, actor, customer.id);
    if (customer.balance !== 0n)
      throw new AppError(
        "CONFLICT",
        "the customer's credit book is not at nothing",
        { balance: customer.balance.toString() },
      );
    const now = new Date();
    await tx.customerNote.deleteMany({
      where: { businessId, customerId: customer.id },
    });
    await tx.customer.update({
      data: {
        anonymisedAt: now,
        name: FORGOTTEN_CUSTOMER,
        // Not a number: it only keeps one customer a number true.
        phone: `gone-${newId().replaceAll("-", "").slice(-11)}`,
        updatedAt: now,
      },
      where: { businessId_id: { businessId, id: customer.id } },
    });
    await writeAudit(tx, {
      action: "customer.forgotten",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      reason,
      resource: { id: customer.id, type: "customer" },
    });
    return readCustomer(tx, actor, customer.id);
  });

/**
 * The customer a paying number belongs to, made if the business has none
 * with it (design 7.17): someone who pays by mobile money is known by the
 * number they paid from. Until a member of staff names them, they are
 * called by that number.
 */
export async function customerFromPayer(
  tx: Tx,
  businessId: string,
  msisdn: string,
): Promise<string> {
  const where = { businessId_phone: { businessId, phone: msisdn } };
  const held = await tx.customer.findUnique({ select: { id: true }, where });
  if (held) return held.id;
  const id = newId();
  await tx.customer.createMany({
    data: [{ businessId, id, name: localPhone(msisdn), phone: msisdn }],
    // Two payments from one new number at once: the other made them.
    skipDuplicates: true,
  });
  return (
    (await tx.customer.findUnique({ select: { id: true }, where }))?.id ?? id
  );
}

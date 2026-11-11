import {
  CONSENT_WORDING,
  type CustomerView,
  localPhone,
  newId,
  zCustomerInput,
} from "@omari/core";

import { readDraft, writeDraft } from "./counter";
import type { Db } from "./db/db";

/**
 * Adds a customer on this phone, online or not (design 7.10): saved here
 * and queued for the server together, so a customer the cashier added is
 * never lost. A number the phone already holds is the customer it has:
 * nobody is added twice. `agreed` says the customer agreed to messages as
 * they were added, to the wording the phone showed (design 7.18); left
 * out, nobody is opted in. Throws a ZodError for a name or number that
 * does not read.
 */
export async function addCustomer(
  db: Db,
  typed: { agreed?: boolean; name: string; phone: string },
  now: Date = new Date(),
): Promise<CustomerView> {
  const input = zCustomerInput.parse({
    id: newId(now.getTime()),
    name: typed.name,
    phone: typed.phone,
    ...(typed.agreed
      ? { consent: { wordingVersion: CONSENT_WORDING.version } }
      : {}),
  });
  return db.tx(async () => {
    const held = await db.get<CustomerView>(
      "SELECT id, name, phone FROM customers WHERE phone = ?",
      [input.phone],
    );
    if (held) return held;
    const customer = { id: input.id, name: input.name, phone: input.phone };
    await db.run("INSERT INTO customers (id, name, phone) VALUES (?, ?, ?)", [
      input.id,
      input.name,
      input.phone,
    ]);
    await db.run(
      "INSERT INTO ops (op_id, type, schema_version, occurred_at, payload) VALUES (?, 'customer.upsert', 1, ?, ?)",
      [newId(now.getTime()), now.toISOString(), JSON.stringify(input)],
    );
    return customer;
  });
}

/**
 * What the server made of a customer this phone added. Merged into one the
 * business already had: this phone's row gives way to that id, which the
 * next pull brings with its name. Refused: the customer was never real.
 */
export async function settleCustomer(
  db: Db,
  id: string,
  outcome: { mergedInto: null | string; refused: boolean },
): Promise<void> {
  if (outcome.refused) {
    await db.run("DELETE FROM customers WHERE id = ?", [id]);
    return;
  }
  if (outcome.mergedInto === null) return;
  await db.run("UPDATE OR REPLACE customers SET id = ? WHERE id = ?", [
    outcome.mergedInto,
    id,
  ]);
  // Sales this phone made to the old id are that customer's too. The
  // server reads the old id as the new one in what is still queued.
  await db.run("UPDATE sales SET customer_id = ? WHERE customer_id = ?", [
    outcome.mergedInto,
    id,
  ]);
  const draft = await readDraft(db);
  if (draft.customerId === id)
    await writeDraft(db, { ...draft, customerId: outcome.mergedInto });
}

/**
 * The customers this phone holds that match what was typed: part of a
 * name, or part of a number however it was written. No network.
 */
export async function searchCustomers(
  db: Db,
  text: string,
  limit = 30,
): Promise<CustomerView[]> {
  const typed = text.trim();
  if (typed === "")
    return db.all<CustomerView>(
      "SELECT id, name, phone FROM customers ORDER BY name COLLATE NOCASE LIMIT ?",
      [limit],
    );
  const escape = (part: string) =>
    part.replace(/[\\%_]/g, (char) => `\\${char}`);
  // 024 123 4567 is kept as +233241234567: the leading 0 is not in it.
  const digits = typed.replace(/\D/g, "").replace(/^(233|0)/, "");
  return db.all<CustomerView>(
    `SELECT id, name, phone FROM customers
     WHERE name LIKE ? ESCAPE '\\'${digits.length >= 3 ? " OR phone LIKE ?" : ""}
     ORDER BY name COLLATE NOCASE LIMIT ?`,
    [
      `%${escape(typed)}%`,
      ...(digits.length >= 3 ? [`%${digits}%`] : []),
      limit,
    ],
  );
}

/** "Ama Mensah, 024 123 4567": a customer in one line. */
export const customerLine = (customer: CustomerView): string =>
  `${customer.name}, ${localPhone(customer.phone)}`;

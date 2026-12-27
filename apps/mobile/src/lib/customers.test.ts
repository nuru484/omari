import { describe, expect, it } from "vitest";

import { testDb } from "../../test/node-db";
import {
  addCustomer,
  customerLine,
  searchCustomers,
  settleCustomer,
} from "./customers";
import { queuedOps } from "./sales";

const OTHER = "01900000-0000-7000-8000-00000000c0de";

describe("customers on the phone", () => {
  it("adds one with no network, tidied, and queues it for the server", async () => {
    const db = await testDb();
    const ama = await addCustomer(db, {
      name: "  Ama   Mensah ",
      phone: "024 123 4567",
    });
    expect(ama).toMatchObject({ name: "Ama Mensah", phone: "+233241234567" });
    expect(customerLine(ama)).toBe("Ama Mensah, 024 123 4567");

    const [op] = await queuedOps(db);
    expect(op).toMatchObject({
      payload: { id: ama.id, name: "Ama Mensah", phone: "+233241234567" },
      schemaVersion: 1,
      type: "customer.upsert",
    });
  });

  it("sends that they agreed to messages only when the box was ticked", async () => {
    const db = await testDb();
    await addCustomer(db, { name: "Ama", phone: "0241234567" });
    await addCustomer(db, { agreed: true, name: "Kofi", phone: "0559876543" });
    const sent = (await queuedOps(db, 10)).map(
      (op) => (op.payload as { consent?: unknown }).consent,
    );
    expect(sent).toEqual([undefined, { wordingVersion: 1 }]);
  });

  it("never adds a number twice: the customer it has is the customer", async () => {
    const db = await testDb();
    const first = await addCustomer(db, { name: "Ama", phone: "0241234567" });
    const again = await addCustomer(db, {
      name: "Ama M.",
      phone: "+233 24 123 4567",
    });
    expect(again).toEqual(first);
    expect(await queuedOps(db)).toHaveLength(1);
  });

  it("refuses a name or a number that does not read", async () => {
    const db = await testDb();
    await expect(
      addCustomer(db, { name: " ", phone: "0241234567" }),
    ).rejects.toThrow();
    await expect(
      addCustomer(db, { name: "Ama", phone: "12345" }),
    ).rejects.toThrow();
    expect(await searchCustomers(db, "")).toEqual([]);
    expect(await queuedOps(db)).toEqual([]);
  });

  it("finds by part of a name, or of a number however it is written", async () => {
    const db = await testDb();
    await addCustomer(db, { name: "Ama Mensah", phone: "0241234567" });
    await addCustomer(db, { name: "Kofi Boateng", phone: "0559876543" });
    const names = async (text: string) =>
      (await searchCustomers(db, text)).map((found) => found.name);

    expect(await names("")).toEqual(["Ama Mensah", "Kofi Boateng"]);
    expect(await names("MENS")).toEqual(["Ama Mensah"]);
    expect(await names("055 987")).toEqual(["Kofi Boateng"]);
    expect(await names("+233241")).toEqual(["Ama Mensah"]);
    expect(await names("+233 0241234567")).toEqual(["Ama Mensah"]);
    expect(await names("100%")).toEqual([]);
    expect(await names("zz")).toEqual([]);
  });

  it("takes the server's id when the business already had that number, and drops one it refused", async () => {
    const db = await testDb();
    const ama = await addCustomer(db, { name: "Ama", phone: "0241234567" });
    const kofi = await addCustomer(db, { name: "Kofi", phone: "0559876543" });

    await settleCustomer(db, ama.id, { mergedInto: OTHER, refused: false });
    await settleCustomer(db, kofi.id, { mergedInto: null, refused: true });
    await settleCustomer(db, OTHER, { mergedInto: null, refused: false });

    expect(await searchCustomers(db, "")).toEqual([
      { id: OTHER, name: "Ama", phone: "+233241234567" },
    ]);
  });
});

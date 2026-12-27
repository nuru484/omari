import type { AddressInfo } from "node:net";

import { emptyDraft, newId, readDraft } from "@omari/core";
import { randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApi } from "../../../../mobile/src/lib/api";
import { createCatalogue } from "../../../../mobile/src/lib/catalogue";
import {
  addItem,
  createInvoices,
  emptyInvoice,
  invoiceBody,
} from "../../../../mobile/src/lib/invoices";
import { createSession } from "../../../../mobile/src/lib/session";
import {
  addRestock,
  comesTo,
  createStock,
  stockLine,
} from "../../../../mobile/src/lib/stock";
import { ownerDb } from "../../../test/db";
import { lastCode } from "../../../test/person";
import { shopWithOwner } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * The phone's own stock code against the real API over HTTP (build plan
 * 2.3): only the screens are missing.
 */
const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});
const server = app.listen(0);
let baseUrl = "";

beforeAll(() => {
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
afterAll(async () => {
  server.close();
  await Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]);
});

/** The owner of an approved shop, signed in on a phone. */
async function ownerPhone() {
  const shop = await shopWithOwner(app);
  const ip = `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`;
  let stored: null | string = null;
  const installationId = randomUUID();
  const session = createSession({
    api: createApi({
      appVersion: "0.1.0",
      baseUrl,
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("X-Forwarded-For", ip);
        return fetch(input, { ...init, headers });
      },
      timeoutMs: 15_000,
    }),
    installationId: () => Promise.resolve(installationId),
    vault: {
      get: () => Promise.resolve(stored),
      set: (value) => {
        stored = value;
        return Promise.resolve();
      },
    },
  });
  const credentials = { password: "kofi1234", phone: shop.owner.phone };
  if ((await session.signIn(credentials)) !== null)
    await session.signIn({
      ...credentials,
      code: lastCode(shop.owner.phone),
    });
  return {
    catalogue: createCatalogue(session),
    session,
    shop,
    stock: createStock(session),
  };
}

describe("a phone keeping stock", () => {
  it("receives what came in as it was typed, adjusts it, and reads it back", async () => {
    const { catalogue, session, shop, stock } = await ownerPhone();
    const { branchId, businessId: id } = shop;
    const draft = emptyDraft();
    draft.name = "Milo 400g";
    const piece = draft.variants[0]?.units[0];
    if (piece) piece.price = "45.50";
    draft.variants[0]?.units.push({
      barcode: "",
      holds: "24",
      key: "carton",
      name: "carton",
      price: "1,050",
    });
    const read = readDraft(draft);
    if (!read.ok) throw new Error(JSON.stringify(read.problems));
    const product = await catalogue.save(id, read.body);
    const variant = product.variants[0];
    const carton = variant?.units[1];
    if (!variant || !carton) throw new Error("no carton");

    // Found as the phone finds it, then counted and priced as it is typed.
    const found = await stock.restock(id, branchId, "milo");
    const item = found.items.find((one) => one.unitId === carton.id);
    if (!item) throw new Error("the carton is not offered");
    const [added] = addRestock([], item);
    if (!added) throw new Error("no line");
    const line = { ...added, cost: "1,000", count: "3", price: "1,200" };
    expect(comesTo(line)).toBe("72 piece");
    const supplier = await stock.addSupplier(id, {
      contact: null,
      id: newId(),
      location: "Makola",
      name: "Kwame Wholesale",
      note: null,
      phone: "024 123 4567",
    });
    const receipt = {
      branchId,
      lines: [line],
      paid: "2,000",
      paidBy: "MOMO" as const,
      receiptId: newId(),
      reference: "INV-884",
      supplierId: supplier.id,
    };
    const received = await stock.receive(id, receipt);
    expect(received).toMatchObject({
      paid: "200000",
      paidBy: "MOMO",
      reference: "INV-884",
      supplier: "Kwame Wholesale",
    });
    expect((await stock.suppliers(id)).suppliers).toMatchObject([
      { deliveries: 1, name: "Kwame Wholesale" },
    ]);
    expect(
      (await stock.restock(id, branchId, "milo")).items.find(
        (one) => one.unitId === carton.id,
      ),
    ).toMatchObject({ lastCost: "100000", price: "120000" });
    expect(received.lines[0]).toMatchObject({
      averageCost: "4166667",
      onHand: "72000",
    });
    // The network dropped the answer: the phone sends it again.
    expect(await stock.receive(id, receipt)).toEqual(received);

    const adjustment = {
      branchId,
      id: newId(),
      note: null,
      quantity: "-2000",
      reason: "DAMAGE" as const,
      variantId: variant.id,
    };
    expect(await stock.adjust(id, adjustment)).toEqual({ onHand: "70000" });
    expect(await stock.adjust(id, adjustment)).toEqual({ onHand: "70000" });
    await stock.setThreshold(id, variant.id, { branchId, reorderAt: "100000" });

    const low = await stock.list(id, { branchId, low: "1" });
    expect(low.stock.map(stockLine)).toEqual([
      "70 piece on hand, low at 100 piece",
    ]);
    const ledger = await stock.movements(id, {
      branchId,
      variantId: variant.id,
    });
    expect(ledger.movements.map((move) => [move.type, move.quantity])).toEqual([
      ["ADJUSTMENT", "-2000"],
      ["RECEIPT", "72000"],
    ]);

    // And sells some of it on an invoice, paid in part.
    const customerId = newId();
    await session.request("POST", `/businesses/${id}/customers`, {
      id: customerId,
      name: "Ama Mensah",
      phone: "0209876543",
    });
    const paper = createInvoices(session);
    const offered = await paper.items(id, branchId, "milo");
    const written = {
      ...emptyInvoice("INVOICE", new Date()),
      customer: { id: customerId, name: "Ama Mensah" },
      lines: offered.items
        .filter((one) => one.unitId === carton.id)
        .reduce<ReturnType<typeof addItem>>(addItem, []),
    };
    const saved = await paper.save(id, invoiceBody(written, branchId));
    expect(saved).toMatchObject({ state: "DRAFT", total: "120000" });
    await paper.move(id, saved.id, "issue");
    const left = await paper.pay(id, saved.id, {
      amount: "20000",
      id: newId(),
      method: "CASH",
    });
    expect(left).toMatchObject({ left: "100000", state: "PART_PAID" });
    expect((await paper.list(id, { kind: "INVOICE" })).owed.total).toBe(
      "100000",
    );
  });
});

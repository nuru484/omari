import {
  type CustomerInvoiceView,
  type InvoiceInputWire,
  type InvoicePage,
  newId,
  type PublicInvoice,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { payOnPage } from "../../../test/pay";
import { caller } from "../../../test/person";
import { shopWithOwner, type TestMember } from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() =>
  Promise.all([
    opsDb.$disconnect(),
    appDb.$disconnect(),
    ownerDb.$disconnect(),
  ]),
);

const code = (response: { body: unknown }) =>
  (response.body as { code: string }).code;
const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** A shop with a hundred Milo at GHS 45.00 and a customer. */
async function shop() {
  const made = await shopWithOwner(app);
  const product = (
    await made.owner.as
      .post(`${made.path}/products`, {
        categoryId: null,
        kind: "STOCKED",
        name: "Milo 400g",
        tracksBatches: false,
        variants: [
          {
            baseUnit: "piece",
            name: null,
            units: [
              { barcode: null, factor: "1000", name: "piece", price: "4500" },
            ],
          },
        ],
      })
      .expect(201)
  ).body as { variants: { id: string; units: { id: string }[] }[] };
  const unitId = product.variants[0]?.units[0]?.id ?? "";
  await made.owner.as
    .post(`${made.path}/stock/receipts`, {
      branchId: made.branchId,
      id: newId(),
      lines: [{ cost: "3500", count: "100000", id: newId(), unitId }],
      note: null,
    })
    .expect(201);
  const customerId = newId();
  await made.owner.as
    .post(`${made.path}/customers`, {
      id: customerId,
      name: "Ama Mensah",
      phone: "0241234567",
    })
    .expect(201);
  return {
    ...made,
    customerId,
    unitId,
    variantId: product.variants[0]?.id ?? "",
  };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** Ten Milo and a delivery fee: GHS 500.00. */
const draft = (
  at: Shop,
  change: Partial<InvoiceInputWire> = {},
): InvoiceInputWire => ({
  branchId: at.branchId,
  customerAddress: "Makola, Accra",
  customerId: at.customerId,
  customerTin: null,
  dueOn: inDays(14),
  id: newId(),
  kind: "INVOICE",
  lines: [
    {
      count: "10000",
      discount: "0",
      id: newId(),
      name: "Milo 400g",
      unit: "piece",
      unitId: at.unitId,
      unitPrice: "4500",
    },
    {
      count: "1000",
      discount: "0",
      id: newId(),
      name: "Delivery to Makola",
      unit: "trip",
      unitId: null,
      unitPrice: "5000",
    },
  ],
  note: null,
  reference: null,
  terms: null,
  ...change,
});
const save = async (who: TestMember, body: InvoiceInputWire) =>
  (await who.as.put(`${who.path}/invoices`, body).expect(200))
    .body as CustomerInvoiceView;
const act = async (who: TestMember, id: string, what: string) =>
  (await who.as.post(`${who.path}/invoices/${id}/${what}`).expect(200))
    .body as CustomerInvoiceView;
const issued = async (at: Shop, change: Partial<InvoiceInputWire> = {}) => {
  const { id } = await save(at.owner, draft(at, change));
  return act(at.owner, id, "issue");
};
/** One the customer took and paid a pesewa of: the rest is their credit. */
const onCredit = async (at: Shop, change: Partial<InvoiceInputWire> = {}) => {
  const { id } = await issued(at, change);
  await pay(at.owner, id, "1").expect(201);
  return read(at.owner, id);
};
/** Gives the shop a wallet, so its customers can pay online. */
const withWallet = (at: Shop) =>
  opsDb.settlementAccount.create({
    data: {
      accountName: "ADWOA",
      activatesAt: new Date(),
      businessId: at.businessId,
      id: newId(),
      msisdn: "+233241239867",
      network: "MTN",
      provider: "memory",
      providerPayeeCode: `mem_payee_${newId().replaceAll("-", "")}`,
      status: "ACTIVE",
    },
  });
const pay = (
  who: TestMember,
  id: string,
  amount: string,
  paymentId = newId(),
) =>
  who.as.post(`${who.path}/invoices/${id}/payments`, {
    amount,
    id: paymentId,
    method: "BANK",
    reference: "GCB 123",
  });
const read = async (who: TestMember, id: string) =>
  (await who.as.get(`${who.path}/invoices/${id}`).expect(200))
    .body as CustomerInvoiceView;
const books = async (at: Shop) => ({
  onHand: (
    await opsDb.stockPosition.findFirstOrThrow({
      where: { businessId: at.businessId, variantId: at.variantId },
    })
  ).onHand,
  owes: (
    await opsDb.customer.findFirstOrThrow({ where: { id: at.customerId } })
  ).balance,
});

describe("an invoice", () => {
  it("asks to be paid and does nothing else: no stock leaves and nobody owes", async () => {
    const at = await shop();
    const body = draft(at);
    expect(await save(at.owner, body)).toMatchObject({
      number: null,
      state: "DRAFT",
      total: "50000",
    });
    expect(await books(at)).toEqual({ onHand: 100_000n, owes: 0n });

    const sent = await act(at.owner, body.id, "issue");
    expect(sent).toMatchObject({
      left: "50000",
      number: "INV-0001",
      state: "SENT",
    });
    expect(sent.saleId).toBeNull();
    expect(await books(at)).toEqual({ onHand: 100_000n, owes: 0n });
    // Pressed twice, it is issued once; and what was sent is not rewritten.
    expect(await act(at.owner, body.id, "issue")).toMatchObject({
      number: "INV-0001",
    });
    await at.owner.as.put(`${at.path}/invoices`, body).expect(409);
    await at.owner.as.post(`${at.path}/invoices/${body.id}/remove`).expect(409);
    expect(
      await opsDb.sale.count({ where: { businessId: at.businessId } }),
    ).toBe(0);
    expect((await issued(at)).number).toBe("INV-0002");
  });

  it("becomes a sale when it is paid, at its own prices, and once", async () => {
    const at = await shop();
    const { id } = await issued(at);
    // The price goes up after it was sent: what was asked is what is paid.
    await opsDb.sellingUnit.updateMany({
      data: { price: 9900n },
      where: { businessId: at.businessId, id: at.unitId },
    });
    const once = newId();
    await pay(at.owner, id, "50000", once).expect(201);
    await pay(at.owner, id, "50000", once).expect(201);
    expect(await read(at.owner, id)).toMatchObject({
      left: "0",
      paid: "50000",
      payments: [
        { amount: "50000", note: "Bank transfer, GCB 123", verified: false },
      ],
      saleId: once,
      state: "PAID",
    });
    expect(await books(at)).toEqual({ onHand: 90_000n, owes: 0n });
    const sales = await opsDb.sale.findMany({
      include: { tenders: true },
      where: { businessId: at.businessId },
    });
    expect(sales).toMatchObject([
      { flags: [], tenders: [{ method: "EXTERNAL" }], total: 50_000n },
    ]);
  });

  it("puts what was not paid on the customer's credit, never takes more than is left, and counts a payment once", async () => {
    const at = await shop();
    const { id } = await issued(at);
    const first = newId();
    await pay(at.owner, id, "20000", first).expect(201);
    await pay(at.owner, id, "20000", first).expect(201);
    expect(await books(at)).toEqual({ onHand: 90_000n, owes: 30_000n });
    expect(await read(at.owner, id)).toMatchObject({
      left: "30000",
      paid: "20000",
      payments: [{ amount: "20000", note: "Bank transfer, GCB 123" }],
      state: "PART_PAID",
    });
    expect(code(await pay(at.owner, id, "30001").expect(422))).toBe(
      "AMOUNT_MISMATCH",
    );
    // Two at once for all that is left: one of them.
    const both = await Promise.all([
      pay(at.owner, id, "30000"),
      pay(at.owner, id, "30000"),
    ]);
    expect(both.map((one) => one.status).sort()).toEqual([201, 422]);
    expect(await read(at.owner, id)).toMatchObject({
      left: "0",
      state: "PAID",
    });
    expect((await books(at)).owes).toBe(0n);
  });

  it("is paid off by what the customer pays into their credit, the one due first first, and never one that is not a sale", async () => {
    const at = await shop();
    const asked = await issued(at, { dueOn: inDays(1) });
    const later = await onCredit(at, { dueOn: inDays(30) });
    const sooner = await onCredit(at, { dueOn: inDays(3) });
    await at.owner.as
      .post(`${at.path}/customers/${at.customerId}/payments`, {
        amount: "60000",
        id: newId(),
      })
      .expect((response) => {
        expect([200, 201]).toContain(response.status);
      });
    expect((await read(at.owner, sooner.id)).state).toBe("PAID");
    expect(await read(at.owner, later.id)).toMatchObject({
      left: "39998",
      state: "PART_PAID",
    });
    expect(await read(at.owner, asked.id)).toMatchObject({
      left: "50000",
      state: "SENT",
    });
  });

  it("is past its date once its day has gone, and counted as late", async () => {
    const at = await shop();
    const { id } = await issued(at);
    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.business_id', ${at.businessId}, true)`;
      await tx.$executeRaw`ALTER TABLE invoice DISABLE TRIGGER invoice_guard`;
      await tx.$executeRaw`UPDATE invoice SET due_on = current_date - 2 WHERE id = ${id}::uuid`;
      await tx.$executeRaw`ALTER TABLE invoice ENABLE TRIGGER invoice_guard`;
    });
    await issued(at);
    const page = (
      await at.owner.as.get(`${at.path}/invoices?show=OVERDUE`).expect(200)
    ).body as InvoicePage;
    expect(page.invoices).toMatchObject([{ id, state: "OVERDUE" }]);
    expect(page.owed).toEqual({
      count: 2,
      late: "50000",
      lateCount: 1,
      total: "100000",
    });
  });

  it("is cancelled with nothing to undo, but not once paid on", async () => {
    const at = await shop();
    const { id } = await issued(at);
    const body = { reason: "Wrong customer", returnId: newId() };
    const cancel = (which: string) =>
      at.owner.as.post(`${at.path}/invoices/${which}/void`, body);
    expect((await cancel(id).expect(200)).body).toMatchObject({
      left: "0",
      number: "INV-0001",
      state: "VOID",
      voidReason: "Wrong customer",
    });
    await cancel(id).expect(200);
    expect(await books(at)).toEqual({ onHand: 100_000n, owes: 0n });
    const paid = await issued(at);
    await pay(at.owner, paid.id, "100").expect(201);
    expect(code(await cancel(paid.id).expect(409))).toBe("INVOICE_PAID");
  });

  it("is a manager's work, in their own business", async () => {
    const at = await shop();
    const other = await shop();
    const { id } = await issued(at);
    const cashier = await at.join("CASHIER");
    await cashier.as.get(`${at.path}/invoices`).expect(403);
    await cashier.as.put(`${at.path}/invoices`, draft(at)).expect(403);
    await pay(cashier, id, "100").expect(403);
    await other.owner.as.get(`${other.path}/invoices/${id}`).expect(404);
    await other.owner.as.get(`${at.path}/invoices/${id}`).expect(404);
    await pay(other.owner, id, "100").expect(404);
    // Another business's customer, and its goods.
    await at.owner.as
      .put(`${at.path}/invoices`, draft(at, { customerId: other.customerId }))
      .expect(404);
    await at.owner.as
      .put(`${at.path}/invoices`, draft(at, { lines: draft(other).lines }))
      .expect(404);
  });
});

describe("a quote", () => {
  it("is no longer written", async () => {
    const at = await shop();
    await at.owner.as
      .put(`${at.path}/invoices`, { ...draft(at), kind: "QUOTE" })
      .expect(400);
  });
});

describe("the customer's link", () => {
  it("opens what was sent, never a draft, and pays that invoice", async () => {
    const at = await shop();
    const guest = caller(app);
    const { id, path } = await save(at.owner, draft(at));
    const token = path.slice(3);
    await guest.get(`/invoices/${token}`).expect(404);
    await act(at.owner, id, "issue");
    const seen = (await guest.get(`/invoices/${token}`).expect(200))
      .body as PublicInvoice;
    expect(seen).toMatchObject({
      business: "Adwoa's Provisions",
      left: "50000",
      number: "INV-0001",
      payable: false,
    });
    // The customer's number, and whose sale it is, are the shop's to know.
    expect(JSON.stringify(seen)).not.toMatch(/customerPhone|saleId|241234567/);
    await guest.post(`/invoices/${token}/pay`).expect(409);

    await withWallet(at);
    // An older invoice is due first, but this link pays its own.
    const sooner = await onCredit(at, { dueOn: inDays(1) });
    await pay(at.owner, id, "20000").expect(201);
    const link = async () =>
      (
        (await guest.post(`/invoices/${token}/pay`).expect(201)).body as {
          payPath: string;
        }
      ).payPath;
    const payPath = await link();
    expect(await link()).toBe(payPath);
    await payOnPage(app, at.businessId, payPath.slice(5));
    expect(await read(at.owner, id)).toMatchObject({
      left: "0",
      payments: [{ verified: false }, { amount: "30000", verified: true }],
      state: "PAID",
    });
    expect((await read(at.owner, sooner.id)).left).toBe("49999");
    await guest.post(`/invoices/${token}/pay`).expect(409);
  });

  it("pays one that is not a sale yet by mobile money, and makes it one only then", async () => {
    const at = await shop();
    await withWallet(at);
    const guest = caller(app);
    const { id, path } = await issued(at);
    const token = path.slice(3);
    const open = async () =>
      (
        (await guest.post(`/invoices/${token}/pay`).expect(201)).body as {
          payPath: string;
        }
      ).payPath;
    const [payPath, again] = await Promise.all([open(), open()]);
    expect(again).toBe(payPath);
    // Opened, and nothing has happened yet.
    expect(await books(at)).toEqual({ onHand: 100_000n, owes: 0n });
    expect(await read(at.owner, id)).toMatchObject({
      saleId: null,
      state: "SENT",
    });
    await payOnPage(app, at.businessId, payPath.slice(5));
    const done = await read(at.owner, id);
    expect(done).toMatchObject({
      left: "0",
      payments: [{ amount: "50000", verified: true }],
      state: "PAID",
    });
    expect(done.saleId).not.toBeNull();
    expect(await books(at)).toEqual({ onHand: 90_000n, owes: 0n });
    expect(code(await pay(at.owner, id, "100").expect(422))).toBe(
      "AMOUNT_MISMATCH",
    );
    await guest.post(`/invoices/${token}/pay`).expect(409);
  });

  it("closes the payment page when the shop is paid another way, or cancels", async () => {
    const at = await shop();
    await withWallet(at);
    const guest = caller(app);
    const opened = async () => {
      const { id, path } = await issued(at);
      const { payPath } = (
        await guest.post(`/invoices/${path.slice(3)}/pay`).expect(201)
      ).body as { payPath: string };
      return { id, page: () => guest.get(payPath) };
    };
    const paid = await opened();
    await pay(at.owner, paid.id, "50000").expect(201);
    expect((await paid.page().expect(200)).body).toMatchObject({
      state: "EXPIRED",
    });
    const cancelled = await opened();
    await at.owner.as
      .post(`${at.path}/invoices/${cancelled.id}/void`, {
        reason: "Wrong customer",
        returnId: newId(),
      })
      .expect(200);
    expect((await cancelled.page().expect(200)).body).toMatchObject({
      state: "EXPIRED",
    });
    // One sale, for the one that was paid.
    expect(
      await opsDb.sale.count({
        where: { businessId: at.businessId, status: "COMPLETED" },
      }),
    ).toBe(1);
  });
});

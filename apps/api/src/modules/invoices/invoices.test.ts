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
  it("is only words until it is issued, and then a debt with its goods gone", async () => {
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
    expect(await books(at)).toEqual({ onHand: 90_000n, owes: 50_000n });
    // Pressed twice, it is issued once; and what was sent is not rewritten.
    expect(await act(at.owner, body.id, "issue")).toMatchObject({
      number: "INV-0001",
    });
    expect(await books(at)).toEqual({ onHand: 90_000n, owes: 50_000n });
    await at.owner.as.put(`${at.path}/invoices`, body).expect(409);
    await at.owner.as.post(`${at.path}/invoices/${body.id}/remove`).expect(409);
    const kept = await opsDb.sale.findFirstOrThrow({
      where: { businessId: at.businessId },
    });
    expect(kept).toMatchObject({ flags: [], total: 50_000n });
    expect((await issued(at)).number).toBe("INV-0002");
  });

  it("is paid in parts, never past what is left, and once however often it is sent", async () => {
    const at = await shop();
    const { id } = await issued(at);
    const first = newId();
    await pay(at.owner, id, "20000", first).expect(201);
    await pay(at.owner, id, "20000", first).expect(201);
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

  it("is paid by what the customer pays into their credit, the one due first first", async () => {
    const at = await shop();
    const later = await issued(at, { dueOn: inDays(30) });
    const sooner = await issued(at, { dueOn: inDays(3) });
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
      left: "40000",
      state: "PART_PAID",
    });
  });

  it("is overdue once its day has passed, and counted as late", async () => {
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

  it("is cancelled with its goods back and nothing owed, but not once paid on", async () => {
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
  it("moves nothing, and becomes one invoice when the customer says yes", async () => {
    const at = await shop();
    const quote = await issued(at, { kind: "QUOTE" });
    expect(quote).toMatchObject({ number: "QUO-0001", saleId: null });
    expect(await books(at)).toEqual({ onHand: 100_000n, owes: 0n });
    const invoice = await act(at.owner, quote.id, "invoice");
    expect(invoice).toMatchObject({
      kind: "INVOICE",
      linked: { id: quote.id, number: "QUO-0001" },
      state: "DRAFT",
      total: "50000",
    });
    expect((await act(at.owner, quote.id, "invoice")).id).toBe(invoice.id);
    expect(await read(at.owner, quote.id)).toMatchObject({
      linked: { id: invoice.id },
      state: "ACCEPTED",
    });
    const no = await issued(at, { kind: "QUOTE" });
    expect((await act(at.owner, no.id, "decline")).state).toBe("DECLINED");
    await at.owner.as.post(`${at.path}/invoices/${no.id}/invoice`).expect(409);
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

    await opsDb.settlementAccount.create({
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
    // An older invoice is due first, but this link pays its own.
    const sooner = await issued(at, { dueOn: inDays(1) });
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
    expect((await read(at.owner, sooner.id)).left).toBe("50000");
    await guest.post(`/invoices/${token}/pay`).expect(409);
  });
});

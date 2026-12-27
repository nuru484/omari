import {
  newId,
  type SalePaymentView,
  type SaleView,
  type SellableRow,
  type WebQuoteView,
  type WebSaleDone,
  type WebSaleWire,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import { payOnPage } from "../../../test/pay";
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

/** A shop with a hundred Milo at GHS 45.00, sold by the piece and by a barcode. */
async function shopWithMilo() {
  const shop = await shopWithOwner(app);
  const product = (
    await shop.owner.as
      .post(`${shop.path}/products`, {
        categoryId: null,
        kind: "STOCKED",
        name: "Milo 400g",
        tracksBatches: false,
        variants: [
          {
            baseUnit: "piece",
            name: null,
            units: [
              {
                barcode: "6001068627301",
                factor: "1000",
                name: "piece",
                price: "4500",
              },
            ],
          },
        ],
      })
      .expect(201)
  ).body as { variants: { id: string; units: { id: string }[] }[] };
  const unitId = product.variants[0]?.units[0]?.id ?? "";
  await shop.owner.as
    .post(`${shop.path}/stock/receipts`, {
      branchId: shop.branchId,
      id: newId(),
      lines: [{ cost: "3500", count: "100000", id: newId(), unitId }],
      note: null,
      supplier: null,
    })
    .expect(201);
  return { ...shop, unitId, variantId: product.variants[0]?.id ?? "" };
}
type Shop = Awaited<ReturnType<typeof shopWithMilo>>;

/** Two Milo for cash, unless told otherwise. */
const sale = (
  shop: Shop,
  {
    method = "CASH",
    ...change
  }: Partial<WebSaleWire> & {
    method?: WebSaleWire["tenders"][number]["method"];
  } = {},
): WebSaleWire => {
  const total = change.total ?? "9000";
  return {
    amount: null,
    branchId: shop.branchId,
    customerId: null,
    id: newId(),
    lines: [{ count: "2000", discount: "0", id: newId(), unitId: shop.unitId }],
    note: null,
    tenders: [{ amount: total, id: newId(), method, reference: null }],
    total,
    ...change,
  };
};
const sell = (who: TestMember, body: WebSaleWire) =>
  who.as.post(`${who.path}/sales`, body);
const onHand = async (shop: Shop) =>
  (
    await opsDb.stockPosition.findFirstOrThrow({
      where: { businessId: shop.businessId, variantId: shop.variantId },
    })
  ).onHand;

describe("a sale made in a browser", () => {
  it("is recorded once, numbered in turn, takes stock and names its seller", async () => {
    const shop = await shopWithMilo();
    const cashier = await shop.join("CASHIER");
    const first = sale(shop);
    const done = (await sell(cashier, first).expect(201)).body as WebSaleDone;
    expect(done).toEqual({ id: first.id, number: "W-000001", pay: null });
    // Pressed twice: the same sale, and stock leaves once.
    expect((await sell(cashier, first).expect(201)).body).toEqual(done);
    expect(await onHand(shop)).toBe(98_000n);

    const seen = (
      await shop.owner.as.get(`${shop.path}/sales/${first.id}`).expect(200)
    ).body as SaleView;
    expect(seen).toMatchObject({
      number: "W-000001",
      seller: "cashier",
      status: "COMPLETED",
      total: "9000",
    });
    expect(seen.receiptPath).not.toBeNull();
    const both = await Promise.all([
      sell(shop.owner, sale(shop)),
      sell(cashier, sale(shop)),
    ]);
    expect(both.map((one) => (one.body as WebSaleDone).number).sort()).toEqual([
      "W-000002",
      "W-000003",
    ]);
  });

  it("is priced by the server: the branch's price, and never an old one", async () => {
    const shop = await shopWithMilo();
    await shop.owner.as
      .put(
        `${shop.path}/selling-units/${shop.unitId}/branch-prices/${shop.branchId}`,
        { price: "5000" },
      )
      .expect(200);
    const { amount, branchId, lines } = sale(shop);
    const quote = (
      await shop.owner.as
        .post(`${shop.path}/sales/quote`, { amount, branchId, lines })
        .expect(200)
    ).body as WebQuoteView;
    expect(quote).toMatchObject({
      discount: "0",
      taxAdded: "0",
      total: "10000",
    });
    expect(code(await sell(shop.owner, sale(shop)).expect(422))).toBe(
      "AMOUNT_MISMATCH",
    );
    await sell(shop.owner, sale(shop, { total: "10000" })).expect(201);
  });

  it("adds the tax in force where prices do not hold it", async () => {
    const shop = await shopWithMilo();
    await shop.owner.as
      .put(`${shop.path}/tax`, {
        enabled: true,
        inclusive: false,
        tin: "C0012345679",
      })
      .expect(200);
    const body = sale(shop, { total: "10800" });
    const { amount, branchId, lines } = body;
    expect(
      (
        await shop.owner.as
          .post(`${shop.path}/sales/quote`, { amount, branchId, lines })
          .expect(200)
      ).body,
    ).toMatchObject({ taxAdded: "1800", total: "10800" });
    await sell(shop.owner, body).expect(201);
    const kept = await opsDb.sale.findFirstOrThrow({ where: { id: body.id } });
    expect(kept).toMatchObject({ flags: [], tax: 1800n });
  });

  it("can be an amount alone, and is paid in more ways than one", async () => {
    const shop = await shopWithMilo();
    const customer = { id: newId(), name: "Ama Mensah", phone: "0241234567" };
    await shop.owner.as.post(`${shop.path}/customers`, customer).expect(201);
    const body = sale(shop, {
      amount: "7000",
      customerId: customer.id,
      lines: [],
      note: "Repairs",
      tenders: [
        { amount: "2000", id: newId(), method: "CASH", reference: null },
        { amount: "5000", id: newId(), method: "CREDIT", reference: null },
      ],
      total: "7000",
    });
    await sell(shop.owner, body).expect(201);
    expect(await onHand(shop)).toBe(100_000n);
    const owing = await opsDb.customer.findFirstOrThrow({
      where: { businessId: shop.businessId, id: customer.id },
    });
    expect(owing.balance).toBe(5000n);
    // Credit is somebody's.
    expect(
      code(
        await sell(shop.owner, sale(shop, { method: "CREDIT" })).expect(422),
      ),
    ).toBe("CUSTOMER_REQUIRED");
  });

  it("refuses a cashier what a manager must approve, and records nothing", async () => {
    const shop = await shopWithMilo();
    const cashier = await shop.join("CASHIER");
    const cut = () =>
      sale(shop, {
        lines: [
          { count: "2000", discount: "4500", id: newId(), unitId: shop.unitId },
        ],
        total: "4500",
      });
    expect(code(await sell(cashier, cut()).expect(403))).toBe(
      "APPROVAL_REQUIRED",
    );
    expect(
      await opsDb.sale.count({ where: { businessId: shop.businessId } }),
    ).toBe(0);
    await sell(await shop.join("MANAGER"), cut()).expect(201);
  });

  it("is for those who sell, at their own branches, in their own business", async () => {
    const shop = await shopWithMilo();
    const other = await shopWithMilo();
    const away = newId();
    await opsDb.branch.create({
      data: { businessId: shop.businessId, id: away, name: "Second" },
    });
    const keeper = await shop.join("STOCK_KEEPER");
    const elsewhere = await shop.join("CASHIER", { branchIds: [away] });
    await sell(keeper, sale(shop)).expect(403);
    await sell(elsewhere, sale(shop)).expect(403);
    // Another business's branch, and another's goods at one's own.
    await sell(shop.owner, sale(other)).expect(400);
    await sell(shop.owner, {
      ...sale(other),
      branchId: shop.branchId,
    }).expect(404);
    await other.owner.as.post(`${shop.path}/sales`, sale(shop)).expect(404);
    expect(
      await opsDb.sale.count({ where: { businessId: shop.businessId } }),
    ).toBe(0);
  });

  it("lists what can be sold, and finds one thing by its barcode", async () => {
    const shop = await shopWithMilo();
    const look = async (search: string) =>
      (
        await shop.owner.as
          .get(
            `${shop.path}/sales/sellable?branchId=${shop.branchId}&search=${search}`,
          )
          .expect(200)
      ).body as { exact: boolean; items: SellableRow[] };
    expect(await look("6001068627301")).toMatchObject({
      exact: true,
      items: [{ name: "Milo 400g", onHand: "100000", price: "4500" }],
    });
    expect(await look("milo")).toMatchObject({ exact: false, items: [{}] });
    expect((await look("omo")).items).toEqual([]);
  });

  it("waits for mobile money: stock is held, then it is paid or cancelled", async () => {
    const shop = await shopWithMilo();
    await opsDb.settlementAccount.create({
      data: {
        accountName: "ADWOA",
        activatesAt: new Date(),
        businessId: shop.businessId,
        id: newId(),
        msisdn: "+233241239867",
        network: "MTN",
        provider: "memory",
        providerPayeeCode: `mem_payee_${newId().replaceAll("-", "")}`,
        status: "ACTIVE",
      },
    });
    const cashier = await shop.join("CASHIER");
    const body = sale(shop, { method: "QR" });
    const done = (await sell(cashier, body).expect(201)).body as WebSaleDone;
    expect(done.pay?.token).toHaveLength(22);
    expect((await sell(cashier, body).expect(201)).body).toEqual(done);
    const payment = async (who: TestMember, id = body.id) =>
      (await who.as.get(`${who.path}/sales/${id}/payment`).expect(200))
        .body as SalePaymentView;
    expect((await payment(cashier)).state).toBe("PAYABLE");
    // Another cashier's sale is not theirs to watch or to stop.
    const colleague = await shop.join("CASHIER");
    await colleague.as.get(`${shop.path}/sales/${body.id}/payment`).expect(404);
    await colleague.as.post(`${shop.path}/sales/${body.id}/cancel`).expect(404);

    await payOnPage(app, shop.businessId, done.pay?.token ?? "");
    expect((await payment(cashier)).state).toBe("PAID");
    expect(await onHand(shop)).toBe(98_000n);

    const second = sale(shop, { method: "QR" });
    await sell(cashier, second).expect(201);
    await cashier.as.post(`${shop.path}/sales/${second.id}/cancel`).expect(204);
    expect((await payment(cashier, second.id)).state).toBe("EXPIRED");
    expect(await onHand(shop)).toBe(98_000n);
  });
});

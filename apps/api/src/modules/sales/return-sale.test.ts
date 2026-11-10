import {
  type AttachInputWire,
  newId,
  type OverrideGiven,
  type ReturnInputWire,
  type ReturnView,
  type SaleRecord2Wire,
  type SaleRow,
  type SaleView,
  type SyncOpResult,
} from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { ownerDb } from "../../../test/db";
import {
  shopWithOwner,
  type TestMember,
  type TestShop,
} from "../../../test/shop";
import { createApp } from "../../app";
import { appDb, opsDb, withTenant } from "../../platform/db";
import { mountRoutes } from "../../routes";

/*
 * Returns and refunds (design 7.16, build plan 3.6): what came back never
 * exceeds what was sold, the refund is exact and of the right kind, stock
 * and the credit book follow, and the sale itself never changes.
 */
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

/** A shop with Milo at GHS 45.00 (cost 35.00), ten in stock, and a phone each for its owner and a cashier. */
async function counter() {
  const shop = await shopWithOwner(app);
  const cashier = await shop.join("CASHIER");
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
              { barcode: null, factor: "1000", name: "piece", price: "4500" },
              { barcode: null, factor: "12000", name: "dozen", price: "50000" },
            ],
          },
        ],
      })
      .expect(201)
  ).body as {
    variants: { id: string; units: { id: string; name: string }[] }[];
  };
  const variantId = product.variants[0]?.id ?? "";
  const unit = (name: string) =>
    product.variants[0]?.units.find((one) => one.name === name)?.id ?? "";
  await shop.owner.as
    .post(`${shop.path}/stock/receipts`, {
      branchId: shop.branchId,
      id: newId(),
      lines: [
        { cost: "3500", count: "10000", id: newId(), unitId: unit("piece") },
      ],
      note: null,
      supplier: null,
    })
    .expect(201);
  for (const who of [shop.owner, cashier])
    await who.as
      .post(`${shop.path}/devices`, { branchId: shop.branchId, name: "Phone" })
      .expect(201);
  const waiting = (
    (await shop.owner.as.get(`${shop.path}/devices`).expect(200)).body as {
      devices: { id: string; status: string }[];
    }
  ).devices.find((device) => device.status === "PENDING");
  await shop.owner.as
    .post(`${shop.path}/devices/${waiting?.id ?? ""}/approve`)
    .expect(200);
  const customer = (
    await shop.owner.as
      .post(`${shop.path}/customers`, {
        id: newId(),
        name: "Ama Mensah",
        phone: `024${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`,
      })
      .expect(201)
  ).body as { customer: { id: string } };
  return {
    cashier,
    customerId: customer.customer.id,
    dozen: unit("dozen"),
    piece: unit("piece"),
    shop,
    variantId,
  };
}
type Counter = Awaited<ReturnType<typeof counter>>;

let number = 0;
let seq = 0;
/** Sells Milo from someone's phone and returns the sale as recorded. */
async function sell(
  at: Counter,
  who: TestMember,
  change: Partial<SaleRecord2Wire> & {
    discount?: string;
    occurredAt?: Date;
    pieces?: number;
  } = {},
): Promise<SaleRecord2Wire> {
  const { discount = "0", occurredAt, pieces = 2, ...rest } = change;
  const total = String(pieces * 4500 - Number(discount));
  const record: SaleRecord2Wire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: String(pieces * 1000),
        discount,
        factor: "1000",
        id: newId(),
        lineTotal: total,
        name: "Milo 400g, piece",
        unitId: at.piece,
        unitPrice: "4500",
        variantId: at.variantId,
      },
    ],
    note: null,
    number: `R${String(++number).padStart(3, "0")}-000001`,
    overrideId: null,
    saleId: newId(),
    tenders: [{ amount: total, id: newId(), method: "CASH", reference: null }],
    total,
    ...rest,
  };
  const pushed = await who.as
    .post("/sync/push", {
      ops: [
        {
          occurredAt: (occurredAt ?? new Date()).toISOString(),
          opId: newId(),
          payload: record,
          schemaVersion: 2,
          seq: ++seq,
          type: "sale.record",
        },
      ],
    })
    .expect(200);
  expect((pushed.body as { results: SyncOpResult[] }).results[0]).toMatchObject(
    { status: "APPLIED" },
  );
  return record;
}

/** A return of so many thousandths of a sale's first line, refunded as given. */
const returning = (
  sale: SaleRecord2Wire,
  count: string,
  refunds: [ReturnInputWire["refunds"][number]["method"], string][],
  change: Partial<ReturnInputWire> = {},
): ReturnInputWire => ({
  id: newId(),
  lines: [
    { count, id: newId(), restock: true, saleLineId: sale.lines[0]?.id ?? "" },
  ],
  note: null,
  overrideId: null,
  reason: "CHANGED_MIND",
  refunds: refunds.map(([method, amount]) => ({ amount, id: newId(), method })),
  ...change,
});

const send = (
  who: TestMember,
  shop: TestShop,
  saleId: string,
  input: ReturnInputWire,
) => who.as.post(`${shop.path}/sales/${saleId}/returns`, input);
const atCounter = (
  who: TestMember,
  saleId: string,
  input: ReturnInputWire & { staffId?: string },
) => who.as.post(`/sales/${saleId}/returns`, input);

const book = (at: Counter) =>
  withTenant(at.shop.businessId, async (tx) => ({
    balance: (
      await tx.customer.findFirstOrThrow({ where: { id: at.customerId } })
    ).balance,
    position: await tx.stockPosition.findFirstOrThrow({
      select: { averageCost: true, onHand: true },
      where: { variantId: at.variantId },
    }),
  }));

const saleView = async (who: TestMember, shop: TestShop, saleId: string) =>
  (await who.as.get(`${shop.path}/sales/${saleId}`).expect(200))
    .body as SaleView;

describe("returning part of a sale (S12, with a cash original)", () => {
  it("puts it back on the shelf, gives the money back, and leaves the sale as it was", async () => {
    const at = await counter();
    const { shop } = at;
    const sale = await sell(at, shop.owner);
    const before = await saleView(shop.owner, shop, sale.saleId);
    expect((await book(at)).position.onHand).toBe(8_000n);

    const input = returning(sale, "1000", [["CASH", "4500"]], {
      note: " The tin was  dented ",
      reason: "DAMAGED",
    });
    const made = (await send(shop.owner, shop, sale.saleId, input).expect(201))
      .body as ReturnView;
    expect(made).toMatchObject({
      by: "Adwoa",
      lines: [
        {
          amount: "4500",
          count: "1000",
          name: "Milo 400g, piece",
          restocked: true,
        },
      ],
      note: "The tin was dented",
      reason: "DAMAGED",
      refunds: [{ amount: "4500", method: "CASH" }],
      total: "4500",
    });

    // Stock is back at what it cost, through the ledger.
    expect((await book(at)).position).toEqual({
      averageCost: 3_500_000n,
      onHand: 9_000n,
    });
    const movement = await withTenant(shop.businessId, (tx) =>
      tx.stockMovement.findFirstOrThrow({ where: { type: "RETURN" } }),
    );
    expect(movement).toMatchObject({
      quantity: 1000n,
      sourceId: input.id,
      sourceType: "sale_return",
      unitCost: 3_500_000n,
    });

    // The sale is exactly as it was, with its return beside it (INV-3).
    const after = await saleView(shop.owner, shop, sale.saleId);
    expect(after).toMatchObject({
      refundRoom: { credit: "0", paid: "4500" },
      status: "COMPLETED",
      total: "9000",
    });
    expect(after.lines).toEqual([{ ...before.lines[0], returned: "1000" }]);
    expect(after.tenders).toEqual(before.tenders);
    expect(after.returns).toEqual([made]);
    // The refund is the shop's own word, never the provider's.
    expect(
      await withTenant(shop.businessId, (tx) =>
        tx.refund.findMany({ select: { evidenceClass: true } }),
      ),
    ).toEqual([{ evidenceClass: "MERCHANT_REPORTED" }]);

    // Sent again, it is the same return: nothing moves twice.
    expect(
      (await send(shop.owner, shop, sale.saleId, input).expect(201)).body,
    ).toEqual(made);
    expect((await book(at)).position.onHand).toBe(9_000n);

    // The day's figures show it.
    const day = (
      await shop.owner.as.get(`${shop.path}/sales/summary`).expect(200)
    ).body as { returned: unknown; total: string };
    expect(day).toMatchObject({
      returned: { amount: "4500", returns: 1 },
      total: "9000",
    });
    const trail = await opsDb.auditEvent.findFirstOrThrow({
      where: { action: "sale.returned", businessId: shop.businessId },
    });
    expect(trail).toMatchObject({
      reason: "The tin was dented",
      resourceId: sale.saleId,
    });
  });

  it("never takes back more than was sold, however the returns arrive", async () => {
    const at = await counter();
    const { shop } = at;
    // Three for 100.00 after a discount: each is worth a third.
    const sale = await sell(at, shop.owner, { discount: "3500", pieces: 3 });
    const one = (refund: string) => returning(sale, "1000", [["CASH", refund]]);

    await send(shop.owner, shop, sale.saleId, one("3333")).expect(201);
    // The refund must be the part's exact worth.
    expect(
      code(await send(shop.owner, shop, sale.saleId, one("3333")).expect(422)),
    ).toBe("AMOUNT_MISMATCH");
    await send(shop.owner, shop, sale.saleId, one("3334")).expect(201);
    // Two at once: only one of them is the last piece.
    const answers = await Promise.all([
      send(shop.owner, shop, sale.saleId, one("3333")),
      send(shop.owner, shop, sale.saleId, one("3333")),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(
      code(answers.find((answer) => answer.status === 409) ?? { body: {} }),
    ).toBe("RETURN_EXCEEDS_SALE");

    const view = await saleView(shop.owner, shop, sale.saleId);
    expect(view.lines[0]?.returned).toBe("3000");
    expect(view.refundRoom).toEqual({ credit: "0", paid: "0" });
    // Everything given back is everything paid, to the pesewa.
    expect(view.returns.reduce((sum, one) => sum + BigInt(one.total), 0n)).toBe(
      10_000n,
    );
    expect((await book(at)).position.onHand).toBe(10_000n);
    expect(
      code(
        await send(
          shop.owner,
          shop,
          sale.saleId,
          returning(sale, "1", [["CASH", "0"]]),
        ),
      ),
    ).toBe("RETURN_EXCEEDS_SALE");

    // The database refuses it too, whoever writes the row.
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.saleReturnLine.create({
          data: {
            amount: 1n,
            baseQuantity: 1n,
            businessId: shop.businessId,
            count: 1n,
            id: newId(),
            restocked: true,
            returnId: view.returns[0]?.id ?? "",
            saleLineId: sale.lines[0]?.id ?? "",
          },
        }),
      ),
    ).rejects.toThrow(/more returned than sold/);
  });

  it("moves no stock for what came back damaged, or was sold by a larger unit in part", async () => {
    const at = await counter();
    const { shop } = at;
    const dozen = await sell(at, shop.owner, {
      lines: [
        {
          count: "500",
          discount: "0",
          factor: "12000",
          id: newId(),
          lineTotal: "25000",
          name: "Milo 400g, dozen",
          unitId: at.dozen,
          unitPrice: "50000",
          variantId: at.variantId,
        },
      ],
      tenders: [
        { amount: "25000", id: newId(), method: "CASH", reference: null },
      ],
      total: "25000",
    });
    // Half a dozen left the shelf: six pieces.
    expect((await book(at)).position.onHand).toBe(4_000n);
    // A quarter of a dozen comes back, damaged: nothing returns to stock.
    await send(
      shop.owner,
      shop,
      dozen.saleId,
      returning(dozen, "250", [["CASH", "12500"]], {
        lines: [
          {
            count: "250",
            id: newId(),
            restock: false,
            saleLineId: dozen.lines[0]?.id ?? "",
          },
        ],
      }),
    ).expect(201);
    expect((await book(at)).position.onHand).toBe(4_000n);
    // The other quarter comes back good: three pieces.
    await send(
      shop.owner,
      shop,
      dozen.saleId,
      returning(dozen, "250", [["MOMO_SENT", "12500"]]),
    ).expect(201);
    expect((await book(at)).position.onHand).toBe(7_000n);
  });
});

describe("returning a sale on credit", () => {
  it("takes it off what the customer owes first, and never hands back money that was not paid", async () => {
    const at = await counter();
    const { shop } = at;
    // Four Milo, GHS 180.00: 50.00 in cash, 130.00 on credit.
    const sale = await sell(at, shop.owner, {
      customerId: at.customerId,
      pieces: 4,
      tenders: [
        { amount: "5000", id: newId(), method: "CASH", reference: null },
        { amount: "13000", id: newId(), method: "CREDIT", reference: null },
      ],
    });
    expect((await book(at)).balance).toBe(13_000n);
    expect((await saleView(shop.owner, shop, sale.saleId)).refundRoom).toEqual({
      credit: "13000",
      paid: "5000",
    });

    // Cash for goods bought on credit is refused.
    const three = (refunds: Parameters<typeof returning>[2]) =>
      returning(sale, "3000", refunds);
    expect(
      code(
        await send(
          shop.owner,
          shop,
          sale.saleId,
          three([["CASH", "13500"]]),
        ).expect(422),
      ),
    ).toBe("AMOUNT_MISMATCH");
    // Three come back, GHS 135.00: 130.00 off the credit, 5.00 in cash.
    await send(
      shop.owner,
      shop,
      sale.saleId,
      three([
        ["CREDIT_REDUCTION", "13000"],
        ["CASH", "500"],
      ]),
    ).expect(201);
    expect((await book(at)).balance).toBe(0n);
    const entries = await withTenant(shop.businessId, (tx) =>
      tx.creditEntry.findMany({
        orderBy: { id: "asc" },
        select: { amount: true, saleId: true, type: true },
      }),
    );
    expect(entries).toEqual([
      { amount: 13_000n, saleId: sale.saleId, type: "CHARGE" },
      { amount: -13_000n, saleId: sale.saleId, type: "RETURN" },
    ]);

    // The last one: nothing is owed any more, so it is cash, and no more
    // than the 45.00 still unreturned of the 50.00 paid.
    expect(
      code(
        await send(
          shop.owner,
          shop,
          sale.saleId,
          returning(sale, "1000", [["CREDIT_REDUCTION", "4500"]]),
        ).expect(422),
      ),
    ).toBe("AMOUNT_MISMATCH");
    await send(
      shop.owner,
      shop,
      sale.saleId,
      returning(sale, "1000", [["CASH", "4500"]]),
    ).expect(201);
    expect((await book(at)).balance).toBe(0n);
    expect((await saleView(shop.owner, shop, sale.saleId)).refundRoom).toEqual({
      credit: "0",
      paid: "0",
    });
  });
});

describe("a mistaken sale", () => {
  it("is corrected by returning all of it, and a quick sale comes back whole, once", async () => {
    const at = await counter();
    const { shop } = at;
    const quick = await sell(at, shop.owner, {
      kind: "AMOUNT_ONLY",
      lines: [],
      note: "Repairs",
      tenders: [
        { amount: "2500", id: newId(), method: "CASH", reference: null },
      ],
      total: "2500",
    });
    const whole = (): ReturnInputWire => ({
      id: newId(),
      lines: [],
      note: "Rang up twice",
      overrideId: null,
      reason: "MISTAKE",
      refunds: [{ amount: "2500", id: newId(), method: "CASH" }],
    });
    const made = (
      await send(shop.owner, shop, quick.saleId, whole()).expect(201)
    ).body as ReturnView;
    expect(made).toMatchObject({ lines: [], reason: "MISTAKE", total: "2500" });
    expect(
      code(await send(shop.owner, shop, quick.saleId, whole()).expect(409)),
    ).toBe("RETURN_EXCEEDS_SALE");
    // A sale with lines names them; a quick sale names none.
    const basket = await sell(at, shop.owner);
    expect(
      code(await send(shop.owner, shop, basket.saleId, whole()).expect(400)),
    ).toBe("VALIDATION_FAILED");
    // No stock moved for the quick sale either way.
    expect((await book(at)).position.onHand).toBe(8_000n);
  });
});

describe("who may take a return", () => {
  it("lets a cashier return within the window and the limit at the counter, and asks a manager past them", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    const recent = await sell(at, cashier);
    // Sold eight days ago: past the week a seller may take it back alone.
    const old = await sell(at, cashier, {
      occurredAt: new Date(Date.now() - 8 * 24 * 60 * 60_000),
    });
    const big = await sell(at, cashier, { pieces: 5 });

    // Within both: no manager needed, and the phone's sale read shows it.
    await atCounter(
      cashier,
      recent.saleId,
      returning(recent, "1000", [["CASH", "4500"]]),
    ).expect(201);
    const seen = (await cashier.as.get(`/sales/${recent.saleId}`).expect(200))
      .body as SaleView;
    expect(seen.lines[0]).toMatchObject({ returned: "1000" });
    expect(seen.lines[0]).not.toHaveProperty("costSnapshot");

    // Past the window, however small: a manager.
    expect(
      code(
        await atCounter(
          cashier,
          old.saleId,
          returning(old, "1000", [["CASH", "4500"]]),
        ).expect(403),
      ),
    ).toBe("APPROVAL_REQUIRED");

    // Over the limit of GHS 200.00: a manager's PIN.
    const over = returning(big, "5000", [["CASH", "22500"]]);
    expect(code(await atCounter(cashier, big.saleId, over).expect(403))).toBe(
      "APPROVAL_REQUIRED",
    );
    await shop.owner.as.put(`${shop.path}/pin`, { pin: "482915" }).expect(204);
    const given = (
      await cashier.as.post("/sales/overrides", { pin: "482915" }).expect(201)
    ).body as OverrideGiven;
    await atCounter(cashier, big.saleId, {
      ...over,
      overrideId: given.overrideId,
    }).expect(201);
    // An approval is used once.
    const again = returning(recent, "1000", [["CASH", "4500"]], {
      overrideId: given.overrideId,
    });
    await atCounter(cashier, recent.saleId, again).expect(201);
    const used = await withTenant(shop.businessId, (tx) =>
      tx.saleOverride.findMany({ select: { usedBy: true } }),
    );
    expect(used).toEqual([{ usedBy: over.id }]);
    const kept = await withTenant(shop.businessId, (tx) =>
      tx.saleReturn.findFirstOrThrow({
        select: { approvedBy: true },
        where: { id: over.id },
      }),
    );
    expect(kept.approvedBy).toBe(shop.owner.membershipId);

    // A manager on the web needs nobody's approval, whatever the size.
    const large = await sell(at, shop.owner, { pieces: 5 });
    await send(
      shop.owner,
      shop,
      large.saleId,
      returning(large, "5000", [["CASH", "22500"]]),
    ).expect(201);
  });

  it("is for those who sell, in their own business and branch", async () => {
    const at = await counter();
    const { shop } = at;
    const other = await counter();
    const keeper = await shop.join("STOCK_KEEPER");
    const sale = await sell(at, shop.owner);
    const input = returning(sale, "1000", [["CASH", "4500"]]);

    expect(code(await send(keeper, shop, sale.saleId, input).expect(403))).toBe(
      "FORBIDDEN",
    );
    await send(other.shop.owner, shop, sale.saleId, input).expect(404);
    // Another business cannot reach the sale by its own path or phone.
    expect(
      code(
        await send(other.shop.owner, other.shop, sale.saleId, input).expect(
          404,
        ),
      ),
    ).toBe("NOT_FOUND");
    expect(
      code(await atCounter(other.shop.owner, sale.saleId, input).expect(404)),
    ).toBe("NOT_FOUND");
    await other.shop.owner.as.get(`/sales/${sale.saleId}`).expect(404);
    // A line of another sale is not a line of this one.
    const second = await sell(at, shop.owner);
    expect(
      code(await send(shop.owner, shop, second.saleId, input).expect(404)),
    ).toBe("NOT_FOUND");
    await shop.owner.as
      .post(`${shop.path}/sales/${sale.saleId}/returns`, { ...input, extra: 1 })
      .expect(400);
    expect((await book(at)).position.onHand).toBe(6_000n);
  });
});

describe("attaching products to a sale recorded as an amount (S7)", () => {
  const quickSale = (
    at: Counter,
    occurredAt = new Date(Date.now() - 86_400_000),
  ) =>
    sell(at, at.shop.owner, {
      kind: "AMOUNT_ONLY",
      lines: [],
      note: "Paid at the door",
      occurredAt,
      tenders: [
        { amount: "9000", id: newId(), method: "CASH", reference: null },
      ],
      total: "9000",
    });
  const products = (
    at: Counter,
    pieces: number,
    discount = "0",
  ): AttachInputWire => ({
    id: newId(),
    lines: [
      {
        count: String(pieces * 1000),
        discount,
        factor: "1000",
        id: newId(),
        lineTotal: String(pieces * 4500 - Number(discount)),
        name: "Milo 400g, piece",
        unitId: at.piece,
        unitPrice: "4500",
        variantId: at.variantId,
      },
    ],
  });
  const attach = (
    who: TestMember,
    shop: TestShop,
    saleId: string,
    input: AttachInputWire,
  ) => who.as.post(`${shop.path}/sales/${saleId}/details`, input);
  const needing = async (who: TestMember, shop: TestShop) =>
    (
      (await who.as.get(`${shop.path}/sales?needsDetails=1`).expect(200))
        .body as { sales: SaleRow[] }
    ).sales.map((row) => row.id);

  it("adds lines that come to the sale exactly, moves stock at the sale's date, and leaves its money alone", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    const soldAt = new Date(Date.now() - 86_400_000);
    const sale = await quickSale(at, soldAt);
    const before = await saleView(shop.owner, shop, sale.saleId);
    expect(before).toMatchObject({ details: null, needsDetails: true });
    expect(await needing(shop.owner, shop)).toEqual([sale.saleId]);
    expect((await book(at)).position.onHand).toBe(10_000n);

    // The lines must come to GHS 90.00: one piece does not, three do not.
    for (const pieces of [1, 3])
      expect(
        code(
          await attach(
            shop.owner,
            shop,
            sale.saleId,
            products(at, pieces),
          ).expect(422),
        ),
      ).toBe("AMOUNT_MISMATCH");
    // Three at 45.00 less 45.00 does.
    const input = products(at, 3, "4500");
    await attach(shop.owner, shop, sale.saleId, input).expect(204);

    // Stock left on the day of the sale, not today.
    expect((await book(at)).position.onHand).toBe(7_000n);
    const movement = await withTenant(shop.businessId, (tx) =>
      tx.stockMovement.findFirstOrThrow({ where: { type: "SALE" } }),
    );
    expect(movement).toMatchObject({
      occurredAt: soldAt,
      quantity: -3000n,
      sourceId: sale.saleId,
      sourceLineId: input.lines[0]?.id,
    });

    // The sale's money, tenders, time and number are what they were.
    const after = await saleView(shop.owner, shop, sale.saleId);
    expect(after).toMatchObject({
      details: { by: "Adwoa" },
      kind: "AMOUNT_ONLY",
      needsDetails: false,
      note: "Paid at the door",
      number: before.number,
      occurredAt: before.occurredAt,
      total: "9000",
    });
    expect(after.tenders).toEqual(before.tenders);
    expect(after.lines).toMatchObject([
      {
        costSnapshot: "3500000",
        count: "3000",
        discount: "4500",
        lineTotal: "9000",
        returned: "0",
      },
    ]);
    expect(await needing(shop.owner, shop)).toEqual([]);

    // Once: the same attachment again changes nothing, another is refused.
    await attach(shop.owner, shop, sale.saleId, input).expect(204);
    expect(
      code(
        await attach(shop.owner, shop, sale.saleId, products(at, 2)).expect(
          409,
        ),
      ),
    ).toBe("CONFLICT");
    expect((await book(at)).position.onHand).toBe(7_000n);

    // With its products, the sale is returned by line like any other.
    await send(
      cashier,
      shop,
      sale.saleId,
      returning({ ...sale, lines: input.lines }, "1000", [["CASH", "3000"]]),
    ).expect(201);
    expect((await book(at)).position.onHand).toBe(8_000n);
    const trail = await opsDb.auditEvent.count({
      where: { action: "sale.details_attached", businessId: shop.businessId },
    });
    expect(trail).toBe(1);
  });

  it("is refused for a sale that has lines, was returned, is too old, or is another business's", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    const other = await counter();
    const keeper = await shop.join("STOCK_KEEPER");

    const basket = await sell(at, shop.owner);
    expect(
      code(
        await attach(shop.owner, shop, basket.saleId, products(at, 2)).expect(
          409,
        ),
      ),
    ).toBe("CONFLICT");

    const returned = await quickSale(at);
    await send(shop.owner, shop, returned.saleId, {
      id: newId(),
      lines: [],
      note: null,
      overrideId: null,
      reason: "MISTAKE",
      refunds: [{ amount: "9000", id: newId(), method: "CASH" }],
    }).expect(201);
    expect(
      code(
        await attach(shop.owner, shop, returned.saleId, products(at, 2)).expect(
          409,
        ),
      ),
    ).toBe("CONFLICT");

    // Sold six days ago: still in the week. Eight days ago: too late.
    const DAY = 86_400_000;
    const recent = await quickSale(at, new Date(Date.now() - 6 * DAY));
    const old = await quickSale(at, new Date(Date.now() - 8 * DAY));
    expect(
      code(
        await attach(shop.owner, shop, old.saleId, products(at, 2)).expect(409),
      ),
    ).toBe("ATTACH_WINDOW_CLOSED");

    // A cashier attaches at the counter; a stock keeper may not.
    expect(
      code(
        await attach(keeper, shop, recent.saleId, products(at, 2)).expect(403),
      ),
    ).toBe("FORBIDDEN");
    await attach(other.shop.owner, shop, recent.saleId, products(at, 2)).expect(
      404,
    );
    expect(
      code(
        await attach(
          other.shop.owner,
          other.shop,
          recent.saleId,
          products(other, 2),
        ).expect(404),
      ),
    ).toBe("NOT_FOUND");
    // Another business's product is not this one's to attach.
    expect(
      code(
        await attach(
          shop.owner,
          shop,
          recent.saleId,
          products(other, 2),
        ).expect(404),
      ),
    ).toBe("NOT_FOUND");
    await cashier.as
      .post(`/sales/${recent.saleId}/details`, products(at, 2))
      .expect(204);
    // Nothing but the cashier's attachment moved stock: 2 + 2 pieces sold.
    expect((await book(at)).position.onHand).toBe(6_000n);
    expect(await needing(shop.owner, shop)).toEqual([old.saleId]);
  });

  it("lets stock go below nothing, with an exception for a manager and the sale's row untouched", async () => {
    const at = await counter();
    const { shop } = at;
    const big = await sell(at, shop.owner, {
      kind: "AMOUNT_ONLY",
      lines: [],
      tenders: [
        { amount: "54000", id: newId(), method: "CASH", reference: null },
      ],
      total: "54000",
    });
    await attach(shop.owner, shop, big.saleId, products(at, 12)).expect(204);
    expect((await book(at)).position.onHand).toBe(-2_000n);
    expect(
      await withTenant(shop.businessId, (tx) =>
        tx.stockException.findMany({ select: { kind: true } }),
      ),
    ).toEqual([{ kind: "NEGATIVE_STOCK" }]);
    // A completed sale's own row never changes, not even its flags (INV-3).
    expect((await saleView(shop.owner, shop, big.saleId)).flags).toEqual([]);
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.sale.update({
          data: { flags: ["NEGATIVE_STOCK"] },
          where: {
            businessId_id: { businessId: shop.businessId, id: big.saleId },
          },
        }),
      ),
    ).rejects.toThrow(/cannot change/);
  });
});

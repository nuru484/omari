import {
  type AttentionRow,
  newId,
  type SaleRecord2Wire,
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
 * Design 7.10 and scenario S21: what a phone sends after it was revoked,
 * or what someone since suspended sold, is held for a manager, who accepts
 * or rejects it. Nothing the phone accepted is ever dropped.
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

/** A shop with Milo in stock, and a phone each for its owner and a cashier. */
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
            ],
          },
        ],
      })
      .expect(201)
  ).body as { variants: { id: string; units: { id: string }[] }[] };
  const variantId = product.variants[0]?.id ?? "";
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
  const phoneOf = async (who: TestMember) =>
    (
      await who.as
        .post(`${shop.path}/devices`, {
          branchId: shop.branchId,
          name: "Phone",
        })
        .expect(201)
    ).body as { id: string };
  await phoneOf(shop.owner);
  const cashierPhone = (await phoneOf(cashier)).id;
  return { cashier, cashierPhone, shop, unitId, variantId };
}
type Counter = Awaited<ReturnType<typeof counter>>;

let number = 0;
let seq = 0;
/** A sale of two Milo for cash, as an operation ready to push. */
function saleOp(at: Counter, change: Partial<SaleRecord2Wire> = {}) {
  const payload: SaleRecord2Wire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: "2000",
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: "9000",
        name: "Milo 400g, piece",
        unitId: at.unitId,
        unitPrice: "4500",
        variantId: at.variantId,
      },
    ],
    note: null,
    number: `H${String(++number).padStart(3, "0")}-000001`,
    overrideId: null,
    saleId: newId(),
    tenders: [{ amount: "9000", id: newId(), method: "CASH", reference: null }],
    total: "9000",
    ...change,
  };
  return {
    occurredAt: new Date(Date.now() - 60_000).toISOString(),
    opId: newId(),
    payload,
    schemaVersion: 2,
    seq: ++seq,
    type: "sale.record",
  };
}

const push = async (who: TestMember, ops: unknown[]) =>
  (
    (await who.as.post("/sync/push", { ops }).expect(200)).body as {
      results: SyncOpResult[];
    }
  ).results;

const attention = async (who: TestMember, shop: TestShop) =>
  (
    (await who.as.get(`${shop.path}/sync/attention`).expect(200)).body as {
      ops: AttentionRow[];
    }
  ).ops;

const review = (
  who: TestMember,
  shop: TestShop,
  opId: string,
  action: "ACCEPT" | "DISMISS" | "REJECT",
  note: null | string = null,
) => who.as.post(`${shop.path}/sync/attention/${opId}`, { action, note });

const onHand = (at: Counter) =>
  withTenant(at.shop.businessId, async (tx) => {
    const position = await tx.stockPosition.findFirstOrThrow({
      where: { variantId: at.variantId },
    });
    return position.onHand;
  });

describe("a revoked phone (S21)", () => {
  it("has its sales held, and a manager accepts one and rejects another", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    await shop.owner.as
      .post(`${shop.path}/devices/${at.cashierPhone}/revoke`)
      .expect(200);

    const [kept, refused] = [saleOp(at), saleOp(at)];
    expect(await push(cashier, [kept, refused])).toEqual([
      { code: "DEVICE_REVOKED", opId: kept.opId, status: "HELD" },
      { code: "DEVICE_REVOKED", opId: refused.opId, status: "HELD" },
    ]);
    expect(await onHand(at)).toBe(100_000n);

    // The manager's list says what each is, from which phone, by whom.
    const waiting = await attention(shop.owner, shop);
    expect(waiting.map((row) => row.opId).sort()).toEqual(
      [kept.opId, refused.opId].sort(),
    );
    expect(waiting.find((row) => row.opId === kept.opId)).toMatchObject({
      about: kept.payload.number,
      amount: "9000",
      code: "DEVICE_REVOKED",
      items: [{ total: "9000" }],
      member: "cashier",
      occurredAt: kept.occurredAt,
      status: "HELD",
      type: "sale.record",
    });
    expect(waiting[0]?.device).toContain("Phone");
    const rejected = await shop.owner.as
      .get(`${shop.path}/sync/attention?status=REJECTED`)
      .expect(200);
    expect(rejected.body).toMatchObject({ ops: [] });

    // Accepted: the sale stands as the phone made it, under who made it.
    expect(
      (await review(shop.owner, shop, kept.opId, "ACCEPT").expect(200)).body,
    ).toEqual({ status: "APPLIED" });
    expect(await onHand(at)).toBe(98_000n);
    const sale = await withTenant(shop.businessId, (tx) =>
      tx.sale.findFirstOrThrow({
        select: { createdBy: true, deviceId: true, occurredAt: true },
        where: { id: kept.payload.saleId },
      }),
    );
    expect(sale).toEqual({
      createdBy: cashier.membershipId,
      deviceId: at.cashierPhone,
      occurredAt: new Date(kept.occurredAt),
    });

    // Rejected: it needs the reason, and nothing is sold.
    expect(
      code(await review(shop.owner, shop, refused.opId, "REJECT").expect(400)),
    ).toBe("VALIDATION_FAILED");
    expect(
      (
        await review(
          shop.owner,
          shop,
          refused.opId,
          "REJECT",
          " The phone was stolen  on Monday ",
        ).expect(200)
      ).body,
    ).toEqual({ status: "REJECTED" });
    expect(await onHand(at)).toBe(98_000n);

    // Decided once: neither can be decided again, and the list is clear.
    for (const op of [kept, refused])
      expect(
        code(await review(shop.owner, shop, op.opId, "ACCEPT").expect(409)),
      ).toBe("CONFLICT");
    expect(await attention(shop.owner, shop)).toEqual([]);

    // The phone, asking again, hears what was decided.
    expect(await push(cashier, [kept, refused])).toEqual([
      { opId: kept.opId, status: "DUPLICATE" },
      { code: "DEVICE_REVOKED", opId: refused.opId, status: "REJECTED" },
    ]);

    const trail = await opsDb.auditEvent.findMany({
      orderBy: { id: "asc" },
      select: { action: true, reason: true, resourceId: true },
      where: {
        action: { startsWith: "sync.op_" },
        businessId: shop.businessId,
      },
    });
    expect(trail).toEqual([
      { action: "sync.op_accepted", reason: null, resourceId: kept.opId },
      {
        action: "sync.op_rejected",
        reason: "The phone was stolen on Monday",
        resourceId: refused.opId,
      },
    ]);
  });

  it("is reviewed by managers of the business only", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    const other = await shopWithOwner(app);
    await shop.owner.as
      .post(`${shop.path}/devices/${at.cashierPhone}/revoke`)
      .expect(200);
    const op = saleOp(at);
    await push(cashier, [op]);

    expect(code(await cashier.as.get(`${shop.path}/sync/attention`))).toBe(
      "FORBIDDEN",
    );
    expect(
      code(await review(cashier, shop, op.opId, "ACCEPT").expect(403)),
    ).toBe("FORBIDDEN");
    // To a stranger the business is not there at all.
    await other.owner.as.get(`${shop.path}/sync/attention`).expect(404);
    await review(other.owner, shop, op.opId, "ACCEPT").expect(404);
    // Under the other business's own path the operation does not exist.
    expect(
      code(await review(other.owner, other, op.opId, "ACCEPT").expect(404)),
    ).toBe("NOT_FOUND");
    expect(await attention(other.owner, other)).toEqual([]);
    await review(shop.owner, shop, op.opId, "RESTORE" as "ACCEPT").expect(400);
  });
});

describe("someone since suspended", () => {
  it("has what they sold held, and it stands under them once accepted", async () => {
    const at = await counter();
    const { cashier, shop } = at;
    await shop.owner.as
      .put(`${shop.path}/staff/${cashier.membershipId}/standing`, {
        status: "SUSPENDED",
      })
      .expect(204);
    // On the owner's shared phone, sold under the cashier's PIN.
    const shared = saleOp(at, { staffId: cashier.membershipId });
    // On the cashier's own phone.
    const own = saleOp(at);
    expect(await push(shop.owner, [shared])).toEqual([
      { code: "FORBIDDEN", opId: shared.opId, status: "HELD" },
    ]);
    expect(await push(cashier, [own])).toEqual([
      { code: "FORBIDDEN", opId: own.opId, status: "HELD" },
    ]);
    expect(await onHand(at)).toBe(100_000n);

    for (const op of [shared, own])
      await review(shop.owner, shop, op.opId, "ACCEPT").expect(200);
    expect(await onHand(at)).toBe(96_000n);
    const sellers = await withTenant(shop.businessId, (tx) =>
      tx.sale.findMany({ select: { createdBy: true } }),
    );
    expect(sellers).toEqual([
      { createdBy: cashier.membershipId },
      { createdBy: cashier.membershipId },
    ]);
  });
});

describe("what could not be applied", () => {
  it("stays held when it still cannot be applied, and can then be rejected", async () => {
    const at = await counter();
    const { shop } = at;
    const future = { ...saleOp(at), schemaVersion: 99 };
    expect(await push(shop.owner, [future])).toEqual([
      { code: "OPERATION_UNKNOWN", opId: future.opId, status: "HELD" },
    ]);
    expect(
      code(await review(shop.owner, shop, future.opId, "ACCEPT").expect(422)),
    ).toBe("OPERATION_UNKNOWN");
    expect(
      (await attention(shop.owner, shop)).map((row) => row.status),
    ).toEqual(["HELD"]);
    await review(shop.owner, shop, future.opId, "REJECT", "Too old").expect(
      200,
    );
  });

  it("shows a rejected sale until someone has seen it", async () => {
    const at = await counter();
    const { shop } = at;
    const wrong = saleOp(at, { total: "9001" });
    expect(await push(shop.owner, [wrong])).toMatchObject([
      { code: "AMOUNT_MISMATCH", status: "REJECTED" },
    ]);
    expect(await attention(shop.owner, shop)).toMatchObject([
      {
        about: wrong.payload.number,
        amount: "9001",
        code: "AMOUNT_MISMATCH",
        opId: wrong.opId,
        status: "REJECTED",
      },
    ]);
    // Rejected is final: it cannot be accepted, only marked as seen.
    for (const action of ["ACCEPT", "REJECT"] as const)
      expect(
        code(
          await review(shop.owner, shop, wrong.opId, action, "why").expect(409),
        ),
      ).toBe("CONFLICT");
    await review(shop.owner, shop, wrong.opId, "DISMISS").expect(200);
    expect(await attention(shop.owner, shop)).toEqual([]);
    expect(await onHand(at)).toBe(100_000n);
  });

  it("holds a decision at the database: an applied operation is never changed", async () => {
    const at = await counter();
    const { shop } = at;
    const applied = saleOp(at);
    const wrong = saleOp(at, { total: "9001" });
    await push(shop.owner, [applied, wrong]);
    const change = (opId: string, status: "APPLIED" | "HELD" | "REJECTED") =>
      withTenant(shop.businessId, (tx) =>
        tx.syncOp.updateMany({ data: { status }, where: { opId } }),
      );
    await expect(change(applied.opId, "REJECTED")).rejects.toThrow(
      /applied operation cannot be changed/,
    );
    await expect(change(wrong.opId, "APPLIED")).rejects.toThrow(
      /rejected operation stays rejected/,
    );
    // What the phone sent can never be rewritten by the application.
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.syncOp.updateMany({
          data: { payload: {} },
          where: { opId: wrong.opId },
        }),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

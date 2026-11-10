import { newId } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { createDemoShop } from "../../dev/demo-shop";
import { opsDb, withTenant } from "../../platform/db";
import { recordSale } from "./index";

afterAll(() => opsDb.$disconnect());

// The rules the database itself holds, whatever the code above it does.
async function soldShop() {
  const shop = await createDemoShop(opsDb);
  const saleId = newId();
  await withTenant(shop.businessId, (tx) =>
    recordSale(
      tx,
      { ...shop, code: "K7" },
      {
        saleId,
        number: "K7-000001",
        lines: [
          {
            id: newId(),
            variantId: shop.variantId,
            name: "Milo 400g",
            quantity: 1000n as never,
            unitPrice: 4500n as never,
            lineTotal: 4500n as never,
          },
        ],
        tenders: [{ id: newId(), method: "CASH", amount: 4500n as never }],
        total: 4500n as never,
      },
      new Date(),
    ),
  );
  return { ...shop, saleId };
}

describe("what the schema refuses", () => {
  it("a completed sale cannot change status (INV-3)", async () => {
    const shop = await soldShop();
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.sale.updateMany({
          data: { status: "CANCELLED" },
          where: { id: shop.saleId },
        }),
      ),
    ).rejects.toThrow(/cannot change/);
  });

  it("the app cannot rewrite a sale's total, a line or a movement (INV-3, INV-4)", async () => {
    const shop = await soldShop();
    const denied = /permission denied/;
    await expect(
      withTenant(
        shop.businessId,
        (tx) =>
          tx.$executeRaw`UPDATE sale SET total = 1 WHERE id = ${shop.saleId}::uuid`,
      ),
    ).rejects.toThrow(denied);
    await expect(
      withTenant(
        shop.businessId,
        (tx) => tx.$executeRaw`UPDATE sale_line SET line_total = 1`,
      ),
    ).rejects.toThrow(denied);
    await expect(
      withTenant(
        shop.businessId,
        (tx) => tx.$executeRaw`UPDATE stock_movement SET quantity = 1`,
      ),
    ).rejects.toThrow(denied);
    await expect(
      withTenant(
        shop.businessId,
        (tx) => tx.$executeRaw`DELETE FROM sale_tender`,
      ),
    ).rejects.toThrow(denied);
  });

  it("cash can never be provider-verified (INV-9)", async () => {
    const shop = await soldShop();
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.saleTender.create({
          data: {
            amount: 100n,
            businessId: shop.businessId,
            evidenceClass: "PROVIDER_VERIFIED",
            id: newId(),
            method: "CASH",
            saleId: shop.saleId,
            status: "CONFIRMED",
          },
        }),
      ),
    ).rejects.toThrow(/sale_tender_evidence_check/);
  });

  it("one business cannot write a sale into another (INV-2)", async () => {
    const [mine, theirs] = await Promise.all([soldShop(), soldShop()]);
    await expect(
      withTenant(mine.businessId, (tx) =>
        tx.saleTender.create({
          data: {
            amount: 100n,
            businessId: theirs.businessId,
            evidenceClass: "MERCHANT_REPORTED",
            id: newId(),
            method: "CASH",
            saleId: theirs.saleId,
            status: "CONFIRMED",
          },
        }),
      ),
    ).rejects.toThrow(/row-level security/);
    const seen = await withTenant(mine.businessId, (tx) => tx.sale.count());
    expect(seen).toBe(1);
  });

  it("the same sale line cannot deduct stock twice (INV-5)", async () => {
    const shop = await soldShop();
    await expect(
      withTenant(shop.businessId, async (tx) => {
        const movement = await tx.stockMovement.findFirstOrThrow({
          where: { sourceId: shop.saleId },
        });
        await tx.stockMovement.create({
          data: { ...movement, id: newId() },
        });
      }),
    ).rejects.toThrow(/Unique constraint/);
  });
});

import { newId } from "@omari/core";
import { afterAll, describe, expect, it } from "vitest";

import { createDemoShop } from "../../dev/demo-shop";
import { opsDb, type Tx, withTenant } from "../../platform/db";

afterAll(() => opsDb.$disconnect());

// The rules the database itself holds, whatever the code above it does.
async function tenderedShop() {
  const shop = await createDemoShop(opsDb);
  const [saleId, tenderId] = [newId(), newId()];
  await withTenant(shop.businessId, async (tx) => {
    await tx.sale.create({
      data: {
        branchId: shop.branchId,
        businessDate: new Date(),
        businessId: shop.businessId,
        deviceId: shop.deviceId,
        id: saleId,
        kind: "AMOUNT_ONLY",
        number: "K7-000001",
        occurredAt: new Date(),
        status: "AWAITING_PAYMENT",
        total: 4500n,
      },
    });
    await tx.saleTender.create({
      data: {
        amount: 4500n,
        businessId: shop.businessId,
        evidenceClass: "PROVIDER_VERIFIED",
        id: tenderId,
        method: "QR",
        saleId,
        status: "PENDING",
      },
    });
  });
  // Every attempt says where its money goes (INV-8).
  const wallet = await opsDb.settlementAccount.findFirstOrThrow({
    where: { businessId: shop.businessId, status: "ACTIVE" },
  });
  const attempt = (tx: Tx, status: "PENDING" | "SUCCEEDED" = "PENDING") => {
    const id = newId();
    return tx.paymentAttempt.create({
      data: {
        amount: 4500n,
        businessId: shop.businessId,
        channel: "QR_DYNAMIC",
        id,
        payerMsisdn: "+233241234567",
        payerNetwork: "MTN",
        provider: "memory",
        providerPayeeCode: wallet.providerPayeeCode,
        requestReference: `omr_${id}`,
        settlementAccountId: wallet.id,
        status,
        tenderId,
      },
    });
  };
  return { ...shop, attempt };
}

describe("what the schema refuses for payments", () => {
  it("a second live attempt on one tender (INV-6)", async () => {
    const shop = await tenderedShop();
    await withTenant(shop.businessId, (tx) => shop.attempt(tx));
    await expect(
      withTenant(shop.businessId, (tx) => shop.attempt(tx)),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("a succeeded attempt going back to failed", async () => {
    const shop = await tenderedShop();
    const { id } = await withTenant(shop.businessId, (tx) =>
      shop.attempt(tx, "SUCCEEDED"),
    );
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.paymentAttempt.updateMany({
          data: { status: "FAILED" },
          where: { id },
        }),
      ),
    ).rejects.toThrow(/cannot become/);
  });

  it("the app role rewriting what was asked of the provider", async () => {
    const shop = await tenderedShop();
    const { id } = await withTenant(shop.businessId, (tx) => shop.attempt(tx));
    await expect(
      withTenant(shop.businessId, (tx) =>
        tx.paymentAttempt.updateMany({ data: { amount: 1n }, where: { id } }),
      ),
    ).rejects.toThrow(/permission denied/);
  });
});

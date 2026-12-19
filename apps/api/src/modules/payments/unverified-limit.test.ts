import { newId } from "@omari/core";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../../app";
import { createDemoShop, type DemoShop } from "../../dev/demo-shop";
import { appDb, opsDb } from "../../platform/db";
import { mountRoutes } from "../../routes";

// A cap of GHS 100, so three sales of GHS 45 cross it.
vi.mock("../../platform/settings", async (original) => {
  const actual = await original<typeof import("../../platform/settings")>();
  return {
    ...actual,
    setting: (key: Parameters<typeof actual.setting>[0]) =>
      key === "verification.unverified_limit_ghs"
        ? Promise.resolve(100)
        : actual.setting(key),
  };
});

const app = createApp({
  mount: mountRoutes,
  ready: () => Promise.resolve(true),
});

afterAll(() => Promise.all([opsDb.$disconnect(), appDb.$disconnect()]));

let counter = 0;

/** A sale of GHS 45 waiting to be paid by mobile money; its pay token. */
async function sale(shop: DemoShop): Promise<string> {
  const created = await request(app)
    .post("/v1/sales/digital")
    .set("Authorization", `Bearer ${shop.deviceToken}`)
    .set("X-App-Version", "1.0.0")
    .send({
      lines: [
        {
          id: newId(),
          lineTotal: "4500",
          name: "Milo 400g",
          quantity: "1000",
          unitPrice: "4500",
          variantId: shop.variantId,
        },
      ],
      number: `L9-${String(++counter).padStart(6, "0")}`,
      saleId: newId(),
      tenders: [{ amount: "4500", id: newId(), method: "QR" }],
      total: "4500",
    })
    .expect(201);
  return (created.body as { payToken: string }).payToken;
}

let payer = 0;
// Numbers ending 00, 01 and 02 are the memory provider's scripts for a
// payment that fails; these end in 5 and are approved.
const pay = (payToken: string) =>
  request(app)
    .post(`/v1/pay/${payToken}/attempts`)
    .send({
      msisdn: `02416${String(++payer).padStart(4, "0")}5`,
      network: "MTN",
    });

describe("the mobile money an unverified business may take", () => {
  it("stops at the cap, counting what is still being asked for, until Omari verifies the business", async () => {
    const shop = await createDemoShop(opsDb, { businessStatus: "DRAFT" });

    await pay(await sale(shop)).expect(202);
    await pay(await sale(shop)).expect(202);
    const third = await sale(shop);
    const refused = await pay(third).expect(409);

    expect((refused.body as { code: string }).code).toBe("UNVERIFIED_LIMIT");
    await opsDb.business.update({
      data: { status: "SUBMITTED" },
      where: { id: shop.businessId },
    });
    await pay(third).expect(409);
    await opsDb.business.update({
      data: { status: "IN_REVIEW" },
      where: { id: shop.businessId },
    });
    await opsDb.business.update({
      data: { status: "APPROVED" },
      where: { id: shop.businessId },
    });
    await pay(third).expect(202);
  });

  it("does not cap a verified business", async () => {
    const shop = await createDemoShop(opsDb);

    for (let made = 0; made < 3; made += 1)
      await pay(await sale(shop)).expect(202);
  });
});

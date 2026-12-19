import { Money, newId } from "@omari/core";

import { opsDb } from "../src/platform/db";

/*
 * Local only. Puts one demo product with opening stock into each open
 * branch of the business started most recently, so its phones have
 * something to sell before the catalogue screens exist (build plan 2.1).
 * Safe to run again: a branch that already has the product is left alone.
 */
if (process.env.NODE_ENV === "production")
  throw new Error("The demo seed never runs in production");

const PRODUCT = "Milo 400g";
const PRICE = 4500n;
const OPENING = 20_000n;
const say = (text: string) => process.stdout.write(`${text}\n`);

const business = await opsDb.business.findFirst({
  orderBy: { verificationCase: { decidedAt: "desc" } },
  select: {
    branches: { select: { id: true, name: true }, where: { status: "OPEN" } },
    id: true,
    name: true,
  },
  // Every business that may trade, verified or not (design 7.2).
  where: { status: { notIn: ["CLOSED", "REJECTED"] } },
});

if (!business) {
  say(
    "No approved business yet. Apply in the app, then: npm run review -w @omari/api -- approve",
  );
} else {
  const businessId = business.id;
  const existing = await opsDb.variant.findFirst({
    select: { id: true },
    where: { businessId, product: { name: PRODUCT } },
  });
  const variantId = existing?.id ?? newId();
  if (!existing) {
    const productId = newId();
    await opsDb.$transaction([
      opsDb.product.create({
        data: { businessId, id: productId, name: PRODUCT },
      }),
      opsDb.variant.create({ data: { businessId, id: variantId, productId } }),
      opsDb.sellingUnit.create({
        data: {
          businessId,
          factor: 1000n,
          id: variantId,
          name: "piece",
          price: PRICE,
          variantId,
        },
      }),
    ]);
  }
  for (const branch of business.branches) {
    const stocked = await opsDb.stockPosition.count({
      where: { branchId: branch.id, businessId, variantId },
    });
    if (stocked > 0) continue;
    await opsDb.$transaction([
      opsDb.stockMovement.create({
        data: {
          branchId: branch.id,
          businessId,
          id: newId(),
          occurredAt: new Date(),
          quantity: OPENING,
          sourceId: variantId,
          // One opening per branch: the branch is the line that caused it.
          sourceLineId: branch.id,
          sourceType: "opening",
          type: "OPENING",
          variantId,
        },
      }),
      opsDb.stockPosition.create({
        data: { branchId: branch.id, businessId, onHand: OPENING, variantId },
      }),
    ]);
    say(`Stocked ${branch.name} with 20 ${PRODUCT}.`);
  }
  say(
    `${business.name}: ${PRODUCT} at ${Money.format(Money.of(PRICE))}. Pull down on the phone's Home to fetch it.`,
  );
}
await opsDb.$disconnect();

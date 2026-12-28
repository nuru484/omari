import {
  Money,
  newId,
  newToken,
  type SaleRecord2Wire,
  zDigitalSaleRecord,
  zPhone,
} from "@omari/core";
import { randomInt } from "node:crypto";

import { markEveryDay, recomputeRollups } from "../src/modules/reports";
import { createDigitalSale } from "../src/modules/sales/create-digital-sale.usecase";
import { applyOps } from "../src/modules/sync/apply-ops.usecase";
import { env } from "../src/platform/config";
import { appDb, opsDb } from "../src/platform/db";

/*
 * Local only. Gives the demo supermarket a day's trading up to now, through
 * the same code its phones use, so today's screens have something on them:
 *
 *   npm run demo:today -w @omari/api
 *
 * Run it on any day after `npm run demo`, with the API running, which
 * confirms the mobile money sales. Each run adds another day's sales. Given
 * an owner's number and their shop's id, as demo-shop.ts does, it is that
 * shop that sells, and over the two weeks before as well.
 */
const host = new URL(env.DATABASE_URL).hostname;
if (
  process.env.NODE_ENV === "production" ||
  !/^(localhost|127\.|::1)/.test(host)
)
  throw new Error("The demo data is for a database on this machine only");

const API = `http://localhost:${String(env.PORT)}`;
const pick = <T>(list: readonly T[]): T => {
  const one = list[randomInt(list.length)];
  if (one === undefined) throw new Error("nothing to choose from");
  return one;
};

const owner = await opsDb.person.findFirstOrThrow({
  include: { memberships: true },
  where: {
    deletedAt: null,
    phone: process.argv[2] ? zPhone.parse(process.argv[2]) : "+233245001001",
  },
});
const businessId = process.argv[3] ?? owner.memberships[0]?.businessId ?? "";
const [devices, sellers, units, customers] = await Promise.all([
  opsDb.device.findMany({ where: { businessId, status: "ACTIVE" } }),
  opsDb.membership.findMany({
    include: { branches: true },
    where: {
      businessId,
      role: { in: ["OWNER", "MANAGER", "CASHIER"] },
      status: "ACTIVE",
    },
  }),
  opsDb.sellingUnit.findMany({
    include: { variant: { include: { product: true } } },
    where: {
      businessId,
      status: "ACTIVE",
      variant: {
        product: {
          kind: "STOCKED",
          // What the load test left behind has numbers for names.
          name: { not: { startsWith: "Product " } },
          status: "ACTIVE",
        },
      },
    },
  }),
  opsDb.customer.findMany({
    take: 20,
    where: { anonymisedAt: null, businessId },
  }),
]);

/** What each branch has plenty of: a mobile money sale holds its stock first. */
const plenty = new Set(
  (
    await opsDb.stockPosition.findMany({
      where: { businessId, onHand: { gt: 20_000n } },
    })
  ).map((held) => `${held.branchId}:${held.variantId}`),
);

const opening = new Date();
opening.setUTCHours(7, 30, 0, 0);
const start = Math.min(opening.getTime(), Date.now() - 3 * 3_600_000);
const DAY = 86_400_000;
const times = [
  ...Array.from(
    { length: 46 },
    () => start + randomInt(Math.max(1, Date.now() - 60_000 - start)),
  ),
  // Two weeks before it, between eight and six.
  ...(process.argv[2]
    ? Array.from({ length: 14 * 18 }, (_, at) => {
        const opened = new Date(Date.now() - (1 + (at % 14)) * DAY);
        opened.setUTCHours(8, 0, 0, 0);
        return opened.getTime() + randomInt(10 * 3_600_000);
      })
    : []),
].sort((a, b) => a - b);
const counters = new Map<string, number>();
let done = 0;

for (const [index, time] of times.entries()) {
  const device = pick(devices);
  const seller = pick(
    sellers.filter(
      (one) =>
        one.allBranches ||
        one.role === "OWNER" ||
        one.branches.some((at) => at.branchId === device.branchId),
    ),
  );
  const context = {
    branchId: device.branchId,
    businessId,
    code: device.code,
    deviceId: device.id,
    membershipId: seller.id,
    personId: seller.personId,
  };
  // Mobile money is confirmed as it is paid, so only today's sales have it.
  const method = pick([
    "CASH",
    "CASH",
    "CASH",
    ...(time >= start ? (["QR", "QR"] as const) : []),
    "EXTERNAL",
    "CREDIT",
  ] as const);
  const chosen = new Map(
    Array.from({ length: randomInt(1, 5) }, () => {
      const unit = pick(
        method === "QR"
          ? units.filter((one) =>
              plenty.has(`${device.branchId}:${one.variantId}`),
            )
          : units,
      );
      return [unit.id, unit] as const;
    }),
  );
  const lines = [...chosen.values()].map((unit) => {
    const count = BigInt(randomInt(1, 4));
    return {
      count: (count * 1000n).toString(),
      discount: "0",
      factor: unit.factor.toString(),
      id: newId(time),
      lineTotal: (count * unit.price).toString(),
      name: `${unit.variant.product.name}${unit.variant.name ? ` ${unit.variant.name}` : ""}, ${unit.name}`,
      unitId: unit.id,
      unitPrice: unit.price.toString(),
      variantId: unit.variantId,
    };
  });
  const total = Money.toWire(
    Money.sum(lines.map((line) => Money.fromWire(line.lineTotal))),
  );
  // Clear of the numbers the phones themselves count up from one.
  const next = (counters.get(device.code) ?? 500_000 + randomInt(400_000)) + 1;
  counters.set(device.code, next);
  const record: SaleRecord2Wire = {
    customerId:
      method === "CREDIT" || index % 5 === 0 ? pick(customers).id : null,
    kind: "BASKET",
    lines,
    note: null,
    number: `${device.code}-${String(next)}`,
    overrideId: null,
    saleId: newId(time),
    tenders: [],
    total,
  };
  const tender = { amount: total, id: newId(time), reference: null };
  try {
    if (method === "QR") {
      const { payToken } = await createDigitalSale(
        context,
        zDigitalSaleRecord.parse({
          ...record,
          sellAnyway: true,
          tenders: [{ ...tender, method }],
        }),
        // Paid for as it is made: one from this morning would have run out.
      );
      // A number ending in 5 is approved by the test provider.
      const paid = await fetch(`${API}/v1/pay/${payToken}/attempts`, {
        body: JSON.stringify({
          msisdn: `024${String(randomInt(1e6)).padStart(6, "0")}5`,
          network: "MTN",
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!paid.ok) throw new Error(await paid.text());
    } else {
      const [result] = await applyOps(context, [
        {
          occurredAt: new Date(time).toISOString(),
          opId: newId(time),
          payload: {
            ...record,
            receiptToken: newToken(),
            tenders: [{ ...tender, method }],
          },
          schemaVersion: 2,
          seq: 1_000_000 + randomInt(1_000_000_000),
          type: "sale.record",
        },
      ]);
      if (result?.status !== "APPLIED")
        throw new Error(result?.code ?? result?.status);
    }
    done += 1;
  } catch (error) {
    process.stdout.write(`${method}: ${String(error)}\n`);
  }
}

// The test provider takes a few seconds over each.
await new Promise((resolve) => setTimeout(resolve, 8000));
await markEveryDay();
for (let days = 1; days > 0;) ({ days } = await recomputeRollups(200));
process.stdout.write(`${String(done)} sales made.\n`);
await Promise.all([opsDb.$disconnect(), appDb.$disconnect()]);

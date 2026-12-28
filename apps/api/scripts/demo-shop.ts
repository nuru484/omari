import {
  Money,
  newId,
  STARTER_PRODUCTS,
  zCustomerInput,
  zExpenseInput,
  zProductInput,
  zReceiptInput,
} from "@omari/core";
import { randomInt } from "node:crypto";

import { createProduct } from "../src/modules/catalogue/products.usecase";
import { createCustomer } from "../src/modules/customers/customers.usecase";
import {
  listExpenseCategories,
  recordExpense,
} from "../src/modules/expenses/expenses.usecase";
import { receiveStock } from "../src/modules/stock/change-stock.usecase";
import { env } from "../src/platform/config";
import { opsDb } from "../src/platform/db";

/*
 * Local only. Fills any shop on this machine, named by its owner's number,
 * through the same code the app uses: real products with stock and costs, a
 * wallet, a plan paid for a month, customers, expenses, two weeks of sales and a busy day today.
 *
 *   npm run demo:shop -w @omari/api -- 0246147027 "Busy Mart"
 *
 * The name is needed where the owner has more than one shop.
 *
 * Run it with the API running, which confirms the mobile money sales. The
 * shop's own records are left as they are. Run again, it only sells more.
 */
const host = new URL(env.DATABASE_URL).hostname;
if (
  process.env.NODE_ENV === "production" ||
  !/^(localhost|127\.|::1)/.test(host)
)
  throw new Error("The demo data is for a database on this machine only");

const phone = zCustomerInput.shape.phone.parse(process.argv[2]);
const owner = await opsDb.person.findFirstOrThrow({
  include: {
    memberships: { include: { business: true }, where: { role: "OWNER" } },
  },
  where: { deletedAt: null, phone },
});
const named = process.argv[3];
const shops = owner.memberships
  .map(({ business }) => business)
  .filter(({ name }) => !named || name === named);
const [shop] = shops;
if (!shop || shops.length > 1)
  throw new Error(
    `Name one of their shops: ${owner.memberships.map(({ business }) => `"${business.name}"`).join(", ")}`,
  );
const businessId = shop.id;
const session = { personId: owner.id, via: "WEB" as const };
const day = (back: number) =>
  new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const branches = await opsDb.branch.findMany({
  orderBy: { id: "asc" },
  where: { businessId, status: "OPEN" },
});

if (
  !(await opsDb.settlementAccount.count({
    where: { businessId, status: "ACTIVE" },
  }))
)
  await opsDb.settlementAccount.create({
    data: {
      accountName: "SAMPLE WALLET",
      activatesAt: new Date(),
      businessId,
      id: newId(),
      msisdn: phone,
      network: "MTN",
      provider: "memory",
      providerPayeeCode: `mem_payee_${newId()}`,
      status: "ACTIVE",
    },
  });

// A plan that ran out stops mobile money, and so the shop's QR.
await opsDb.subscription.updateMany({
  data: {
    paidThrough: new Date(Date.now() + 30 * 86_400_000),
    status: "ACTIVE",
  },
  where: { businessId, status: { not: "ACTIVE" } },
});

/** Every so many of Omari's own list, so each kind of thing is there. */
const wanted = [
  ...STARTER_PRODUCTS.filter(({ kind }) => kind === "STOCKED")
    .filter((_, at) => at % 9 === 0)
    .slice(0, 45)
    .map(({ baseUnit, name }) => ({ baseUnit, name })),
  { baseUnit: "pair", name: "Green shoes" },
  { baseUnit: "tin", name: "Shoeler shoe polish" },
  // As long as a name may be, to see what every page does with one.
  {
    baseUnit: "piece",
    name: "Extra large stainless steel cooking pot with a glass lid and two heat resistant handles, for home and catering use, 24cm",
  },
];
const held = new Set(
  (
    await opsDb.product.findMany({
      select: { name: true },
      where: { businessId },
    })
  ).map(({ name }) => name),
);
for (const { baseUnit, name } of wanted) {
  if (held.has(name)) continue;
  const price = BigInt(randomInt(4, 160)) * 50n;
  await createProduct(
    session,
    businessId,
    zProductInput.parse({
      categoryId: null,
      kind: "STOCKED",
      name,
      tracksBatches: false,
      variants: [
        {
          baseUnit,
          name: null,
          units: [
            {
              barcode: null,
              factor: "1000",
              name: baseUnit,
              price: price.toString(),
            },
          ],
        },
      ],
    }),
  );
}
// Whatever of these has never come in, from this run or one cut short.
const unstocked = await opsDb.sellingUnit.findMany({
  where: {
    businessId,
    receiptLines: { none: {} },
    variant: { product: { name: { in: wanted.map(({ name }) => name) } } },
  },
});
const lines = unstocked.map(({ id, price }) => ({
  cost: (price * 72n) / 100n,
  unitId: id,
}));
if (lines.length > 0)
  for (const branch of branches)
    for (const [back, supplier] of [
      [13, "Makola Wholesale"],
      [5, "Kwesi Wholesale Depot"],
    ] as const)
      await receiveStock(
        session,
        businessId,
        zReceiptInput.parse({
          branchId: branch.id,
          id: newId(),
          lines: lines.map(({ cost, unitId }) => ({
            cost: Money.toWire(Money.of(cost)),
            count: String(randomInt(40, 90) * 1000),
            id: newId(),
            unitId,
          })),
          note: null,
          receivedOn: day(back),
          reference: `WB-${String(randomInt(1000, 9999))}`,
          supplier,
        }),
      );

const NAMES =
  "Ama Mensah,Kofi Boateng,Efua Addo,Yaw Darko,Abena Osei,Kwame Asante,Adjoa Tetteh,Ibrahim Alhassan,Akua Frimpong,Selorm Agbeko".split(
    ",",
  );
if ((await opsDb.customer.count({ where: { businessId } })) < 5)
  for (const [at, name] of NAMES.entries())
    await createCustomer(session, businessId, {
      id: newId(),
      name,
      // Believed unused: a message to one reaches nobody.
      phone: `+23322${String(2_010_000 + at)}`,
    });

const categories = await listExpenseCategories(session, businessId);
if ((await opsDb.expense.count({ where: { businessId } })) === 0)
  for (let at = 0; at < 12; at++)
    await recordExpense(
      session,
      businessId,
      zExpenseInput.parse({
        amount: String(randomInt(20, 400) * 100),
        branchId: branches[at % branches.length]?.id,
        categoryId: categories[at % categories.length]?.id,
        id: newId(),
        note: null,
        spentOn: day(at),
      }),
    );
process.stdout.write(
  `${String(lines.length)} products stocked at ${shop.name}.\n`,
);
// The sales themselves, today's and the days' before it.
process.argv[3] = businessId;
await import("./demo-today");

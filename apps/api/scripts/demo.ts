import {
  isMerchantCode,
  merchantCode,
  Money,
  newId,
  newToken,
  sumTaxParts,
  type TaxPart,
  taxOf,
} from "@omari/core";
import { createHash, randomBytes } from "node:crypto";

import type { Prisma } from "../generated/prisma/client";
import { markEveryDay, recomputeRollups } from "../src/modules/reports";
import { env } from "../src/platform/config";
import { appDb, opsDb, type Tx, withTenant } from "../src/platform/db";
import { sealField } from "../src/platform/field-crypto";
import { hashPassword } from "../src/platform/password";
import { putPrivate } from "../src/platform/storage";

/*
 * Local only. Fills the database so that every screen has something on it:
 * one supermarket with a quarter's trading, three smaller shops, a business
 * at each stage of review, and work in every queue of the console. It also
 * makes a second owner whose approved shop has nothing in it at all.
 *
 *   npm run demo -w @omari/api            # everything, once
 *   npm run demo -w @omari/api -- empty   # only the owner with an empty shop
 *
 * It keeps the same books the app does: a sale moves stock, a credit sale
 * moves a balance, a payment is settled into a payout. It runs once; the
 * people it makes are how it knows it has run.
 */
const host = new URL(env.DATABASE_URL).hostname;
if (
  process.env.NODE_ENV === "production" ||
  !/^(localhost|127\.|::1)/.test(host)
)
  throw new Error("The demo data is for a database on this machine only");

const DAY = 86_400_000;
const NOW = Date.now();
const DAYS = 90;
export const DEMO = {
  empty: { password: "omari-empty-2026", phone: "+233245001002" },
  full: { password: "omari-demo-2026", phone: "+233245001001" },
};
const say = (text: string) => process.stdout.write(`${text}\n`);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

// The same figures every time: a small generator with a fixed start.
let state = 20261225;
const rnd = () => {
  state = (state * 1664525 + 1013904223) % 4294967296;
  return state / 4294967296;
};
const int = (from: number, to: number) =>
  from + Math.floor(rnd() * (to - from + 1));
function pick<T>(list: readonly T[]): T {
  const one = list[int(0, list.length - 1)];
  if (one === undefined) throw new Error("Nothing to pick from");
  return one;
}
const at = (daysAgo: number, hour = int(8, 19), minute = int(0, 59)) => {
  const day = new Date(NOW - daysAgo * DAY);
  day.setUTCHours(hour, minute, int(0, 59), 0);
  // Nothing has happened yet that is later than now.
  return new Date(Math.min(day.getTime(), NOW - int(1, 50) * 60_000));
};
const dateOf = (when: Date) =>
  new Date(`${when.toISOString().slice(0, 10)}T00:00:00Z`);
const phone = () => `+23324${String(int(1_000_000, 9_999_999))}`;
const json = (value: unknown) =>
  JSON.parse(
    JSON.stringify(value, (_key, one: unknown) =>
      typeof one === "bigint" ? one.toString() : one,
    ),
  ) as Prisma.InputJsonValue;

/** Rows of many kinds, written in the order their keys need. */
async function insert<T>(
  data: readonly T[],
  write: (part: T[]) => Promise<unknown>,
) {
  for (let from = 0; from < data.length; from += 1000)
    await write(data.slice(from, from + 1000));
}

async function person(number: string, password: string): Promise<string> {
  const id = newId();
  await appDb.person.create({
    data: {
      credential: { create: { passwordHash: await hashPassword(password) } },
      id,
      phone: number,
    },
  });
  return id;
}

const asPerson = (tx: Tx, id: string) =>
  tx.$executeRaw`SELECT set_config('app.person_id', ${id}, true)`;

async function code(): Promise<string> {
  for (;;) {
    const one = merchantCode();
    if (
      isMerchantCode(one) &&
      (await opsDb.business.count({ where: { merchantCode: one } })) === 0
    )
      return one;
  }
}

/* ---------- What the shops sell ---------- */

interface Item {
  /** What a carton holds, and what it sells for. */
  carton?: [number, number];
  category: string;
  cost: number;
  days?: number;
  kind?: "RECIPE" | "UNTRACKED";
  name: string;
  price: number;
  unit?: string;
}
const ITEMS: Item[] = [
  {
    carton: [24, 178],
    category: "Drinks",
    cost: 5.8,
    name: "Coca-Cola 500ml",
    price: 8,
  },
  {
    carton: [24, 178],
    category: "Drinks",
    cost: 5.8,
    name: "Fanta Orange 500ml",
    price: 8,
  },
  {
    carton: [24, 218],
    category: "Drinks",
    cost: 7.2,
    name: "Malta Guinness 330ml",
    price: 10,
  },
  {
    carton: [12, 66],
    category: "Drinks",
    cost: 4.1,
    name: "Voltic Water 1.5L",
    price: 6,
  },
  {
    carton: [30, 11],
    category: "Drinks",
    cost: 0.3,
    name: "Sachet Water 500ml",
    price: 0.5,
  },
  {
    category: "Drinks",
    cost: 14,
    name: "Kalyppo Pineapple, pack of 6",
    price: 18,
  },
  { category: "Milk and cocoa", cost: 38, name: "Nestle Milo 400g", price: 46 },
  {
    category: "Milk and cocoa",
    cost: 43,
    name: "Peak Milk Powder 400g",
    price: 52,
  },
  {
    carton: [48, 420],
    category: "Milk and cocoa",
    cost: 8,
    name: "Ideal Milk 170g",
    price: 9.5,
  },
  {
    category: "Milk and cocoa",
    cost: 40,
    name: "Cerelac Wheat 400g",
    price: 48,
  },
  {
    category: "Milk and cocoa",
    cost: 6,
    days: 21,
    name: "Fan Yogo Strawberry",
    price: 8.5,
  },
  {
    category: "Milk and cocoa",
    cost: 19,
    days: 30,
    name: "Fresh Yoghurt 500ml",
    price: 26,
  },
  {
    category: "Rice and grains",
    cost: 82,
    name: "Royal Aroma Rice 5kg",
    price: 98,
  },
  {
    category: "Rice and grains",
    cost: 385,
    name: "Royal Aroma Rice 25kg",
    price: 440,
  },
  {
    category: "Rice and grains",
    cost: 19,
    name: "Black-eyed Beans 1kg",
    price: 25,
  },
  { category: "Rice and grains", cost: 11, name: "Gari 1kg", price: 15 },
  {
    carton: [40, 156],
    category: "Rice and grains",
    cost: 3.2,
    name: "Indomie Onion Chicken 70g",
    price: 4.5,
  },
  {
    category: "Rice and grains",
    cost: 11.5,
    name: "Golden Penny Macaroni 500g",
    price: 15,
  },
  { category: "Cooking", cost: 31, name: "Frytol Cooking Oil 1L", price: 38 },
  { category: "Cooking", cost: 22, name: "Palm Oil 1L", price: 30 },
  {
    carton: [50, 125],
    category: "Cooking",
    cost: 2.1,
    name: "Gino Tomato Paste 70g",
    price: 3,
  },
  { category: "Cooking", cost: 11, name: "Gino Tomato Paste 400g", price: 15 },
  { category: "Cooking", cost: 0.32, name: "Maggi Cube", price: 0.5 },
  { category: "Cooking", cost: 9.4, name: "Titus Sardines 125g", price: 13 },
  { category: "Cooking", cost: 27, name: "Exeter Corned Beef 340g", price: 38 },
  {
    category: "Home and laundry",
    cost: 11,
    name: "Klin Detergent 500g",
    price: 15,
  },
  { category: "Home and laundry", cost: 4.2, name: "Key Soap Bar", price: 6 },
  {
    category: "Home and laundry",
    cost: 13,
    name: "Parazone Bleach 1L",
    price: 18,
  },
  {
    category: "Home and laundry",
    cost: 16,
    name: "T-Roll Tissue, pack of 10",
    price: 22,
  },
  { category: "Personal care", cost: 5, name: "Geisha Soap 150g", price: 7 },
  {
    category: "Personal care",
    cost: 10.5,
    name: "Pepsodent Toothpaste 140g",
    price: 14,
  },
  {
    category: "Personal care",
    cost: 94,
    name: "Pampers Size 4, pack of 30",
    price: 120,
  },
  {
    category: "Personal care",
    cost: 21,
    name: "Nivea Body Lotion 400ml",
    price: 29,
  },
  { category: "Snacks", cost: 6.4, name: "Cream Crackers 200g", price: 9 },
  { category: "Snacks", cost: 3.3, name: "Plantain Chips 100g", price: 5 },
  { category: "Snacks", cost: 1.4, name: "Digestive Biscuit", price: 2 },
  {
    category: "Hot food",
    cost: 0,
    kind: "RECIPE",
    name: "Jollof Rice with Chicken",
    price: 35,
    unit: "plate",
  },
  {
    category: "Hot food",
    cost: 0,
    kind: "UNTRACKED",
    name: "Home Delivery",
    price: 15,
    unit: "trip",
  },
];
const PEOPLE = [
  "Abena Serwaa",
  "Kwame Asante",
  "Efua Mensah",
  "Yaw Boakye",
  "Adjoa Owusu",
  "Kofi Amponsah",
  "Ama Darko",
  "Kwesi Appiah",
  "Akua Sarpong",
  "Nana Yaa Osei",
  "Fiifi Coleman",
  "Esi Quansah",
  "Kojo Antwi",
  "Maame Dokono",
  "Kwabena Frimpong",
  "Afia Nyarko",
  "Selorm Agbeko",
  "Dela Kpodo",
  "Fatima Iddrisu",
  "Alhassan Yakubu",
  "Rashida Mohammed",
  "Emmanuel Tetteh",
  "Naa Lamiley Lamptey",
  "Joseph Quaye",
];
const pesewas = (cedis: number) => BigInt(Math.round(cedis * 100));

interface Unit {
  factor: bigint;
  id: string;
  name: string;
  price: bigint;
}
interface Stocked {
  batched: boolean;
  /** Pesewas for one, in thousandths. */
  cost: bigint;
  item: Item;
  productId: string;
  recipe?: string;
  units: Unit[];
  variantId: string;
}
interface ShopPlan {
  branches: [name: string, place: string, lat: number, lng: number][];
  category: "FOOD" | "MARKET" | "PHARMACY" | "RETAIL";
  /** Hundredths of a percent Omari keeps of a mobile money payment. */
  feeBp: number;
  /** Everything a business can have, not only its trade. */
  full: boolean;
  items: Item[];
  name: string;
  owner: string;
  ownerId: string;
  ownerPhone: string;
  planId: string;
  /** Sales on an ordinary day in one branch. */
  rate: number;
  tax: boolean;
}

/* ---------- One shop and its quarter ---------- */

async function shop(plan: ShopPlan, operatorId: string) {
  const businessId = newId(NOW - 120 * DAY);
  const opened = new Date(NOW - 110 * DAY);
  const own = { businessId };
  const branches = plan.branches.map(
    ([name, location, latitude, longitude]) => ({
      ...own,
      digitalAddress: `GA-${String(int(100, 999))}-${String(int(1000, 9999))}`,
      id: newId(),
      latitude,
      location,
      longitude,
      name,
    }),
  );
  const main = branches[0];
  if (!main) throw new Error("A shop needs a branch");

  const pin = (digits: string) => {
    const pinSalt = randomBytes(16).toString("hex");
    return { pinSalt, pinVerifier: hash(`${pinSalt}:${digits}`) };
  };
  const owner = {
    ...own,
    ...pin("482913"),
    createdAt: opened,
    id: newId(),
    name: plan.owner,
    personId: plan.ownerId,
    role: "OWNER" as const,
  };
  const team: Prisma.MembershipCreateManyInput[] = [owner];
  const others = plan.full
    ? ([
        ["Kwame Mensah", "MANAGER", "ACTIVE"],
        ["Efua Addo", "CASHIER", "ACTIVE"],
        ["Yaw Ofori", "CASHIER", "ACTIVE"],
        ["Adjoa Bediako", "CASHIER", "ACTIVE"],
        ["Ibrahim Sule", "STOCK_KEEPER", "ACTIVE"],
        ["Kojo Badu", "CASHIER", "SUSPENDED"],
      ] as const)
    : ([["Comfort Agyei", "CASHIER", "ACTIVE"]] as const);
  for (const [name, role, status] of others) {
    const personId = await person(phone(), DEMO.full.password);
    team.push({
      ...own,
      ...pin(String(int(100_000, 999_999))),
      createdAt: at(100),
      id: newId(),
      name,
      personId,
      role,
      status,
    });
  }
  const sellers = team
    .filter((one) => one.role !== "STOCK_KEEPER" && one.status !== "SUSPENDED")
    .map((one) => one.id);
  const keeper =
    team.find((one) => one.role === "STOCK_KEEPER")?.id ?? owner.id;
  const manager = team.find((one) => one.role === "MANAGER")?.id ?? owner.id;

  const devices: Prisma.DeviceCreateManyInput[] = branches.flatMap(
    (branch, b) =>
      (plan.full ? [1, 2] : [1]).map((n) => ({
        ...own,
        appVersion: n === 2 && b === 1 ? "0.0.9" : "0.1.0",
        branchId: branch.id,
        code: `${String.fromCharCode(65 + b)}${String(n)}`,
        createdAt: at(100),
        id: newId(),
        installationHash: hash(newToken()),
        lastSeenAt: new Date(NOW - int(1, 90) * 60_000),
        name: n === 1 ? "Counter phone" : "Second till",
        queueLength: 0,
        registeredBy: owner.id,
        status: "ACTIVE" as const,
      })),
  );
  const stale = plan.full ? devices.at(-1) : undefined;
  if (stale)
    Object.assign(stale, {
      lastSeenAt: new Date(NOW - 3 * DAY),
      oldestQueuedAt: new Date(NOW - 3 * DAY),
      queueLength: 7,
    });

  const wallet = {
    ...own,
    accountName: plan.owner.toUpperCase(),
    activatedAt: at(108),
    activatesAt: at(108),
    codeConfirmedAt: at(109),
    createdAt: at(109),
    id: newId(),
    msisdn: plan.ownerPhone,
    network: "MTN" as const,
    provider: "memory",
    providerPayeeCode: `mem_payee_${businessId.replaceAll("-", "")}`,
    status: "ACTIVE" as const,
  };

  await withTenant(businessId, async (tx) => {
    await asPerson(tx, plan.ownerId);
    await tx.business.create({
      data: {
        category: plan.category,
        createdAt: opened,
        id: businessId,
        merchantCode: await code(),
        name: plan.name,
        registration: "REGISTERED",
        status: "APPROVED",
        tin: "C0012345678",
        verificationDueAt: new Date(opened.getTime() + 3 * DAY),
      },
    });
    await tx.membership.createMany({ data: team });
    await tx.branch.createMany({ data: branches });
    await tx.device.createMany({ data: devices });
    await tx.businessSettings.create({
      data: {
        ...own,
        receiptFooter:
          "Thank you for shopping with us. Goods can be returned within 7 days.",
        receiptSms: plan.full,
        taxEnabled: plan.tax,
      },
    });
    await tx.verificationCase.create({
      data: {
        ...own,
        decidedAt: at(108),
        ghanaCardEnc: sealField("GHA-712345678-9", businessId),
        submissions: 1,
        submittedAt: at(109),
        termsAcceptedAt: opened,
        termsVersion: "draft-1",
        walletMsisdn: plan.ownerPhone,
        walletNetwork: "MTN",
        walletVerifiedAt: at(109),
      },
    });
    await tx.settlementAccount.create({ data: wallet });
    await tx.staticPayCode.createMany({
      data: branches.map((branch) => ({
        ...own,
        branchId: branch.id,
        createdBy: owner.id,
        id: newId(),
        serial: newToken().slice(0, 6).toUpperCase(),
        token: newToken(),
      })),
    });
    await tx.subscription.create({
      data: {
        ...own,
        createdAt: opened,
        paidThrough: new Date(NOW + 21 * DAY),
        planId: plan.planId,
        status: "ACTIVE",
      },
    });
  });

  /* The catalogue. */
  const taxDefault = newId();
  const rules = [
    { id: newId(), name: "VAT", rateBp: 1500 },
    { id: newId(), name: "GETFund Levy", rateBp: 250 },
    { id: newId(), name: "NHIL", rateBp: 250 },
  ];
  const categoryIds = new Map(
    [...new Set(plan.items.map((one) => one.category))].map((name) => [
      name,
      newId(),
    ]),
  );
  const stocked: Stocked[] = plan.items.map((item) => {
    const variantId = newId();
    return {
      batched: item.days !== undefined,
      cost: pesewas(item.cost) * 1000n,
      item,
      productId: newId(),
      units: [
        {
          factor: 1000n,
          id: newId(),
          name: item.unit ?? "piece",
          price: pesewas(item.price),
        },
        ...(item.carton
          ? [
              {
                factor: BigInt(item.carton[0]) * 1000n,
                id: newId(),
                name: "carton",
                price: pesewas(item.carton[1]),
              },
            ]
          : []),
      ],
      variantId,
    };
  });
  const dish = stocked.find((one) => one.item.kind === "RECIPE");
  const parts = [
    "Royal Aroma Rice 5kg",
    "Frytol Cooking Oil 1L",
    "Gino Tomato Paste 70g",
  ]
    .map((name) => stocked.find((one) => one.item.name === name))
    .filter((one) => one !== undefined);
  const amounts = [60n, 30n, 1000n];
  if (dish) {
    dish.recipe = newId();
    dish.cost = parts.reduce(
      (sum, part, i) => sum + (part.cost * (amounts[i] ?? 0n)) / 1000n,
      0n,
    );
  }
  await withTenant(businessId, async (tx) => {
    await tx.taxCategory.createMany({
      data: [
        { ...own, id: taxDefault, isDefault: true, name: "Standard" },
        { ...own, id: newId(), name: "Exempt" },
      ],
    });
    if (plan.tax)
      await tx.taxRule.createMany({
        data: rules.map((rule) => ({
          ...own,
          ...rule,
          categoryId: taxDefault,
          createdBy: owner.id,
          effectiveFrom: new Date("2026-01-01"),
        })),
      });
    await tx.category.createMany({
      data: [...categoryIds].map(([name, id], position) => ({
        ...own,
        id,
        name,
        position,
      })),
    });
    await tx.product.createMany({
      data: stocked.map((one) => ({
        ...own,
        categoryId: categoryIds.get(one.item.category) ?? null,
        createdAt: at(105),
        id: one.productId,
        kind: one.item.kind ?? "STOCKED",
        name: one.item.name,
        tracksBatches: one.batched,
      })),
    });
    await tx.variant.createMany({
      data: stocked.map((one) => ({
        ...own,
        baseUnit: one.item.unit ?? "piece",
        id: one.variantId,
        productId: one.productId,
      })),
    });
    await tx.sellingUnit.createMany({
      data: stocked.flatMap((one, i) =>
        one.units.map((unit, u) => ({
          ...own,
          ...unit,
          barcode: one.item.kind
            ? null
            : `603${String(1_000_000_000 + i * 10 + u)}`,
          variantId: one.variantId,
        })),
      ),
    });
    await tx.sellingUnitPrice.createMany({
      data: stocked.slice(0, 12).flatMap((one) =>
        one.units.slice(0, 1).flatMap((unit) => [
          {
            ...own,
            id: newId(),
            price: (unit.price * 92n) / 100n,
            sellingUnitId: unit.id,
            setAt: at(100),
            setBy: owner.id,
          },
          {
            ...own,
            id: newId(),
            price: unit.price,
            sellingUnitId: unit.id,
            setAt: at(40),
            setBy: owner.id,
          },
        ]),
      ),
    });
    if (dish?.recipe) {
      await tx.recipeVersion.create({
        data: {
          ...own,
          createdBy: owner.id,
          id: dish.recipe,
          number: 1,
          variantId: dish.variantId,
        },
      });
      await tx.recipeComponent.createMany({
        data: parts.map((part, i) => ({
          ...own,
          id: newId(),
          quantity: amounts[i] ?? 1n,
          recipeVersionId: dish.recipe ?? "",
          variantId: part.variantId,
        })),
      });
    }
    if (plan.full) {
      const gone = newId();
      const old = newId();
      await tx.product.create({
        data: {
          ...own,
          id: gone,
          name: "Blue Band Margarine 250g",
          status: "ARCHIVED",
        },
      });
      await tx.variant.create({ data: { ...own, id: old, productId: gone } });
      await tx.sellingUnit.create({
        data: {
          ...own,
          factor: 1000n,
          id: newId(),
          name: "piece",
          price: 1900n,
          variantId: old,
        },
      });
      const cola = stocked[0]?.units[0];
      const second = branches[1];
      if (cola && second)
        await tx.branchPriceOverride.create({
          data: {
            ...own,
            branchId: second.id,
            price: 850n,
            sellingUnitId: cola.id,
          },
        });
    }
  });

  /* The stock book, kept as the days go by. */
  const movements: Prisma.StockMovementCreateManyInput[] = [];
  const onHand = new Map<string, bigint>();
  const key = (branchId: string, variantId: string) =>
    `${branchId}:${variantId}`;
  const held = (branchId: string, one: Stocked) =>
    onHand.get(key(branchId, one.variantId)) ?? 0n;
  const batches: Prisma.BatchCreateManyInput[] = [];
  const shelf: {
    branchId: string;
    id: string;
    left: bigint;
    variantId: string;
  }[] = [];
  function move(
    branchId: string,
    one: Stocked,
    type: Prisma.StockMovementCreateManyInput["type"],
    quantity: bigint,
    when: Date,
    source: { id: string; line: string; type: string },
    batchId: null | string = null,
    deviceId: null | string = null,
  ) {
    if (quantity === 0n) return;
    onHand.set(key(branchId, one.variantId), held(branchId, one) + quantity);
    movements.push({
      ...own,
      batchId,
      branchId,
      deviceId,
      id: newId(),
      occurredAt: when,
      quantity,
      recordedAt: when,
      sourceId: source.id,
      sourceLineId: source.line,
      sourceType: source.type,
      type,
      unitCost: one.cost,
      variantId: one.variantId,
    });
  }
  /** Takes from the batch that expires first, as the app does. */
  function fromBatches(branchId: string, one: Stocked, quantity: bigint) {
    const taken: { batchId: string; quantity: bigint }[] = [];
    let need = quantity;
    for (const batch of shelf) {
      if (need === 0n) break;
      if (
        batch.branchId !== branchId ||
        batch.variantId !== one.variantId ||
        batch.left === 0n
      )
        continue;
      const part = batch.left < need ? batch.left : need;
      batch.left -= part;
      need -= part;
      taken.push({ batchId: batch.id, quantity: part });
    }
    return taken;
  }
  const counted = stocked.filter((one) => !one.item.kind);
  const receipts: Prisma.StockReceiptCreateManyInput[] = [];
  const receiptLines: Prisma.StockReceiptLineCreateManyInput[] = [];
  const SUPPLIERS = [
    "Kasapreko Distributors",
    "Melcom Wholesale, Adabraka",
    "Unilever Ghana depot",
    "Makola Rice Traders",
    "Nestle van sales",
  ];
  function receive(
    branchId: string,
    when: Date,
    goods: { count: number; one: Stocked }[],
  ) {
    const id = newId();
    receipts.push({
      ...own,
      branchId,
      id,
      note:
        rnd() < 0.3
          ? "Two cartons came open; the driver took them back."
          : null,
      receivedAt: when,
      receivedBy: keeper,
      supplier: pick(SUPPLIERS),
    });
    goods.forEach(({ count, one }, position) => {
      const unit = one.units.at(-1);
      if (!unit) return;
      const line = newId();
      const base = BigInt(count) * unit.factor;
      let batchId: null | string = null;
      if (one.item.days !== undefined) {
        batchId = newId();
        batches.push({
          ...own,
          createdAt: when,
          expiresOn: dateOf(new Date(when.getTime() + one.item.days * DAY)),
          id: batchId,
          number: `LOT-${String(int(1000, 9999))}`,
          unitCost: one.cost,
          variantId: one.variantId,
        });
        shelf.push({
          branchId,
          id: batchId,
          left: base,
          variantId: one.variantId,
        });
      }
      move(
        branchId,
        one,
        "RECEIPT",
        base,
        when,
        { id, line, type: "receipt" },
        batchId,
      );
      receiptLines.push({
        ...own,
        averageAfter: one.cost,
        baseQuantity: base,
        batchId,
        cost: (one.cost * base) / 1_000_000n,
        count: BigInt(count) * 1000n,
        id: line,
        onHandAfter: held(branchId, one),
        position,
        receiptId: id,
        sellingUnitId: unit.id,
        unitCost: one.cost,
        variantId: one.variantId,
      });
    });
  }
  const cartonsFor = (one: Stocked, pieces: number) =>
    Math.max(
      1,
      Math.ceil(pieces / Number((one.units.at(-1)?.factor ?? 1000n) / 1000n)),
    );
  for (const branch of branches)
    for (const one of counted.filter((other) => !other.batched))
      move(
        branch.id,
        one,
        "OPENING",
        BigInt(cartonsFor(one, 60)) * (one.units.at(-1)?.factor ?? 1000n),
        at(DAYS + 2, 7),
        { id: one.variantId, line: branch.id, type: "opening" },
      );

  /* The customers, and what they owe. */
  const customers = (plan.full ? PEOPLE : PEOPLE.slice(0, 6)).map(
    (name, i) => ({
      ...own,
      balance: 0n,
      consent:
        i % 4 === 3
          ? ("NONE" as const)
          : i % 11 === 10
            ? ("WITHDRAWN" as const)
            : ("GRANTED" as const),
      consentAt: i % 4 === 3 ? null : at(80),
      createdAt: at(95 - i),
      createdBy: owner.id,
      creditDueOn:
        i % 3 === 0 ? dateOf(new Date(NOW + (i % 2 ? 9 : -6) * DAY)) : null,
      creditLimit: i % 3 === 0 ? 100_000n : null,
      id: newId(),
      name,
      phone: phone(),
      stopToken: newToken(),
    }),
  );
  const credit: Prisma.CreditEntryCreateManyInput[] = [];
  const owe = (
    customer: (typeof customers)[number],
    type: "CHARGE" | "OPENING" | "PAYMENT" | "RETURN" | "WRITE_OFF",
    amount: bigint,
    when: Date,
    more: Partial<Prisma.CreditEntryCreateManyInput> = {},
  ) => {
    customer.balance += amount;
    credit.push({
      ...own,
      amount,
      createdBy: owner.id,
      customerId: customer.id,
      id: newId(),
      occurredAt: when,
      type,
      ...more,
    });
  };

  /* The days. */
  const sales: Prisma.SaleCreateManyInput[] = [];
  const lines: Prisma.SaleLineCreateManyInput[] = [];
  const tenders: Prisma.SaleTenderCreateManyInput[] = [];
  const attempts: Prisma.PaymentAttemptCreateManyInput[] = [];
  const allocations: Prisma.SaleLineAllocationCreateManyInput[] = [];
  const slips: Prisma.ReceiptCreateManyInput[] = [];
  const returns: Prisma.SaleReturnCreateManyInput[] = [];
  const returnLines: Prisma.SaleReturnLineCreateManyInput[] = [];
  const refunds: Prisma.RefundCreateManyInput[] = [];
  const paid = new Map<string, Prisma.PaymentAttemptCreateManyInput[]>();
  const numbers = new Map<string, number>();
  const sellable = stocked.filter(
    (one) => plan.full || one.item.kind !== "RECIPE",
  );
  const popular = [
    ...sellable,
    ...sellable.slice(0, 10),
    ...sellable.slice(0, 5),
  ];
  const attemptOf = (
    tenderId: string,
    amount: bigint,
    when: Date,
    channel: "QR_DYNAMIC" | "QR_STATIC" | "USSD",
  ): Prisma.PaymentAttemptCreateManyInput => {
    const id = newId();
    const platformFee = (amount * BigInt(plan.feeBp)) / 10_000n;
    const providerFee = (amount * 195n) / 10_000n;
    return {
      ...own,
      amount,
      channel,
      confirmedAt: new Date(when.getTime() + 25_000),
      confirmedVia: "EVENT",
      id,
      initiatedAt: when,
      netAmount: amount - platformFee - providerFee,
      payerMsisdn: phone(),
      payerNetwork: pick(["MTN", "MTN", "MTN", "TELECEL", "AT"] as const),
      platformFee,
      provider: "memory",
      providerFee,
      providerPayeeCode: wallet.providerPayeeCode,
      providerReference: `mem_omr_${id}`,
      requestReference: `omr_${id}`,
      settlementAccountId: wallet.id,
      status: "SUCCEEDED",
      tenderId,
      version: 3,
    };
  };
  const failed = (
    from: Prisma.PaymentAttemptCreateManyInput,
    status: "FAILED" | "PENDING" | "UNKNOWN",
    failureCode: null | string,
  ) => ({
    ...from,
    confirmedAt: null,
    confirmedVia: null,
    failureCode,
    netAmount: null,
    providerFee: null,
    status,
  });

  for (let ago = DAYS; ago >= 0; ago--) {
    const weekday = new Date(NOW - ago * DAY).getUTCDay();
    for (const branch of branches) {
      // Whatever has run low is bought in, as a keeper would.
      if (ago % 7 === 3 || ago === DAYS) {
        const low = counted.filter(
          (one) =>
            held(branch.id, one) < (one.batched ? 6_000n : 40_000n) &&
            !(ago < 8 && one.item.name.length % 5 === 0),
        );
        if (low.length > 0)
          receive(
            branch.id,
            at(ago, 7),
            low.map((one) => ({
              count: cartonsFor(one, one.batched ? 14 : 110),
              one,
            })),
          );
      }
      const busy =
        plan.rate *
        (weekday === 6 ? 1.6 : weekday === 0 ? 0.5 : 1) *
        (1.25 - ago / 360) *
        (branch === main ? 1 : 0.65);
      const hour = new Date(NOW).getUTCHours();
      const count = Math.max(
        1,
        Math.round(
          busy *
            (0.75 + rnd() * 0.5) *
            (ago === 0 ? Math.min(1, Math.max(0.25, (hour - 7) / 12)) : 1),
        ),
      );
      const tills = devices.filter((one) => one.branchId === branch.id);
      for (let n = 0; n < count; n++) {
        const when = at(ago);
        const till = pick(tills);
        const id = newId(when.getTime());
        const seq = (numbers.get(till.id) ?? 0) + 1;
        numbers.set(till.id, seq);
        const number = `${till.code}-${String(seq).padStart(6, "0")}`;
        const roll = rnd();
        const quick = rnd() < 0.03;
        const chosen = quick
          ? []
          : [
              ...new Set(
                Array.from({ length: pick([1, 1, 2, 2, 3, 3, 4, 6]) }, () =>
                  pick(popular),
                ),
              ),
            ];
        const discounted = !quick && rnd() < 0.05;
        const flags = new Set<string>();
        let total = quick ? BigInt(int(5, 80)) * 100n : 0n;
        const allParts: TaxPart[][] = [];
        const mine: {
          line: Prisma.SaleLineCreateManyInput;
          one: Stocked;
          quantity: bigint;
        }[] = [];
        chosen.forEach((one, i) => {
          const unit =
            rnd() < 0.06 ? (one.units.at(-1) ?? one.units[0]) : one.units[0];
          if (!unit) return;
          const many =
            BigInt(
              unit.factor > 1000n || unit.price > 5000n
                ? 1
                : pick([1, 1, 1, 2, 2, 3, 5]),
            ) * 1000n;
          const quantity = (many * unit.factor) / 1000n;
          if (one.batched && held(branch.id, one) < quantity) return;
          const full = (unit.price * many + 500n) / 1000n;
          const discount = discounted && i === 0 ? full / 10n : 0n;
          const lineTotal = full - discount;
          const tax = plan.tax ? taxOf(Money.of(lineTotal), rules, true) : null;
          if (tax && tax.tax > 0n) allParts.push(tax.parts);
          total += lineTotal;
          mine.push({
            line: {
              ...own,
              costSnapshot: one.item.kind === "UNTRACKED" ? null : one.cost,
              count: many,
              discount,
              factor: unit.factor,
              id: newId(),
              lineTotal,
              nameSnapshot: `${one.item.name}, ${unit.name}`,
              quantity,
              recipeVersionId: one.recipe ?? null,
              saleId: id,
              sellingUnitId: unit.id,
              tax: tax?.tax ?? 0n,
              ...(tax && tax.tax > 0n ? { taxParts: json(tax.parts) } : {}),
              unitPrice: unit.price,
              variantId: one.variantId,
            },
            one,
            quantity,
          });
        });
        if (total === 0n) {
          numbers.set(till.id, seq - 1);
          continue;
        }
        if (discounted && rnd() < 0.4) flags.add("DISCOUNT_UNAPPROVED");
        const parts = sumTaxParts(allParts);
        const customer =
          roll > 0.9 || rnd() < 0.22 ? pick(customers) : undefined;
        const seller = pick(sellers);
        const sale: Prisma.SaleCreateManyInput = {
          ...own,
          branchId: branch.id,
          businessDate: dateOf(when),
          completedAt: when,
          createdBy: seller,
          customerId: customer?.id ?? null,
          deviceId: till.id,
          id,
          kind: quick ? "AMOUNT_ONLY" : "BASKET",
          note: quick
            ? pick(["Phone charging", "Photocopies", "Repairs"])
            : null,
          number,
          occurredAt: when,
          receivedAt: when,
          status: "COMPLETED",
          tax: parts.reduce((sum, part) => sum + part.amount, 0n),
          ...(parts.length > 0 ? { taxParts: json(parts) } : {}),
          total,
        };
        const tender = {
          ...own,
          amount: total,
          evidenceClass: "MERCHANT_REPORTED" as const,
          id: newId(),
          reference: null,
          saleId: id,
          status: "CONFIRMED" as const,
        };
        let done = true;
        if (roll < 0.47) tenders.push({ ...tender, method: "CASH" });
        else if (roll < 0.85) {
          const ussd = rnd() < 0.35;
          sale.payToken = newToken();
          sale.expiresAt = new Date(when.getTime() + 15 * 60_000);
          const attempt = attemptOf(
            tender.id,
            total,
            when,
            ussd ? "USSD" : "QR_DYNAMIC",
          );
          const fate = rnd();
          if (fate < 0.93) {
            tenders.push({
              ...tender,
              evidenceClass: "PROVIDER_VERIFIED",
              method: ussd ? "USSD" : "QR",
            });
            if (fate < 0.05)
              attempts.push({
                ...failed(
                  attemptOf(
                    tender.id,
                    total,
                    new Date(when.getTime() - 60_000),
                    "QR_DYNAMIC",
                  ),
                  "FAILED",
                  "INSUFFICIENT_FUNDS",
                ),
              });
            const day = when.toISOString().slice(0, 10);
            paid.set(day, [...(paid.get(day) ?? []), attempt]);
            attempts.push(attempt);
          } else {
            done = false;
            sale.status = fate < 0.97 ? "EXPIRED" : "CANCELLED";
            sale.completedAt = null;
            tenders.push({
              ...tender,
              evidenceClass: "PROVIDER_VERIFIED",
              method: ussd ? "USSD" : "QR",
              status: "ABANDONED",
            });
            attempts.push(
              failed(
                attempt,
                "FAILED",
                pick(["INSUFFICIENT_FUNDS", "PAYER_DECLINED", "TIMED_OUT"]),
              ),
            );
          }
        } else if (roll < 0.9 || !customer)
          tenders.push({
            ...tender,
            method: "EXTERNAL",
            reference: `MP${String(int(100_000, 999_999))}.${String(int(1000, 9999))}`,
          });
        else {
          tenders.push({ ...tender, method: "CREDIT" });
          owe(customer, "CHARGE", total, when, { saleId: id });
          if (
            customer.creditLimit !== null &&
            customer.balance > customer.creditLimit
          )
            flags.add("CREDIT_OVER_LIMIT");
          // Most pay some of it back a few days on.
          if (rnd() < 0.72 && ago > 6)
            owe(
              customer,
              "PAYMENT",
              rnd() < 0.6 ? -total : -(total / 2n),
              at(ago - int(2, 6)),
              { note: "Paid at the counter" },
            );
        }
        if (done) {
          for (const { line, one, quantity } of mine) {
            const source = { id, line: line.id, type: "sale" };
            if (one.recipe)
              for (const { amount, part } of partsOf(quantity))
                move(
                  branch.id,
                  part,
                  "RECIPE_CONSUMPTION",
                  -amount,
                  when,
                  source,
                  null,
                  till.id,
                );
            else if (one.batched)
              for (const taken of fromBatches(branch.id, one, quantity)) {
                move(
                  branch.id,
                  one,
                  "SALE",
                  -taken.quantity,
                  when,
                  source,
                  taken.batchId,
                  till.id,
                );
                allocations.push({
                  ...own,
                  ...taken,
                  id: newId(),
                  saleLineId: line.id,
                });
              }
            else if (one.item.kind !== "UNTRACKED") {
              move(
                branch.id,
                one,
                "SALE",
                -quantity,
                when,
                source,
                null,
                till.id,
              );
              if (held(branch.id, one) < 0n) flags.add("NEGATIVE_STOCK");
            }
          }
          slips.push({
            ...own,
            createdAt: when,
            saleId: id,
            sms: customer && plan.full && rnd() < 0.5 ? "QUEUED" : null,
            token: newToken(),
          });
        }
        sale.flags = [...flags].sort();
        sales.push(sale);
        lines.push(...mine.map((one) => one.line));
        // Now and then something comes back.
        const first = mine[0];
        if (
          done &&
          first &&
          !first.one.item.kind &&
          !first.one.batched &&
          first.line.tax === 0n &&
          rnd() < 0.025 &&
          ago > 1
        ) {
          const returnId = newId();
          const back = new Date(
            Math.min(when.getTime() + int(1, 20) * 3_600_000, NOW - 60_000),
          );
          const restocked = rnd() < 0.7;
          const backLine = newId();
          const amount = first.line.lineTotal as bigint;
          returns.push({
            ...own,
            approvedBy: manager,
            branchId: branch.id,
            createdAt: back,
            createdBy: seller,
            id: returnId,
            note: null,
            reason: pick(["DAMAGED", "WRONG_ITEM", "CHANGED_MIND"] as const),
            saleId: id,
            total: amount,
          });
          returnLines.push({
            ...own,
            amount,
            baseQuantity: first.quantity,
            count: first.line.count as bigint,
            id: backLine,
            restocked,
            returnId,
            saleLineId: first.line.id,
          });
          refunds.push({
            ...own,
            amount,
            id: newId(),
            method: pick(["CASH", "MOMO_SENT"] as const),
            returnId,
          });
          if (restocked)
            move(branch.id, first.one, "RETURN", first.quantity, back, {
              id: returnId,
              line: backLine,
              type: "sale_return",
            });
        }
      }
    }
  }
  function partsOf(quantity: bigint) {
    return parts.map((part, i) => ({
      amount: ((amounts[i] ?? 0n) * quantity) / 1000n,
      part,
    }));
  }

  /* Payouts: each day's mobile money reaches the wallet the next morning. */
  const payouts: Prisma.SettlementBatchCreateManyInput[] = [];
  const payoutItems: Prisma.SettlementItemCreateManyInput[] = [];
  for (const [day, group] of paid) {
    const paidAt = new Date(Date.parse(`${day}T06:30:00Z`) + DAY);
    if (paidAt.getTime() > NOW - DAY) continue;
    const id = newId();
    const amount = group.reduce(
      (sum, one) => sum + (one.netAmount as bigint),
      0n,
    );
    payouts.push({
      ...own,
      amount,
      createdAt: paidAt,
      expected: amount,
      id,
      paidAt,
      provider: "memory",
      providerBatchId: `mem_set_${id}`,
      settlementAccountId: wallet.id,
    });
    for (const one of group) {
      one.settledAt = paidAt;
      one.settlementStatus = "SETTLED";
      payoutItems.push({
        ...own,
        amount: one.netAmount as bigint,
        attemptId: one.id,
        batchId: id,
        id: newId(),
      });
    }
  }

  /* What a keeper does besides: adjust, move, count, write off. */
  const adjustments: Prisma.StockAdjustmentCreateManyInput[] = [];
  const adjust = (
    branchId: string,
    one: Stocked,
    quantity: bigint,
    reason: "CORRECTION" | "DAMAGE" | "THEFT",
    note: string,
    when: Date,
  ) => {
    const id = newId();
    adjustments.push({
      ...own,
      adjustedAt: when,
      adjustedBy: keeper,
      branchId,
      id,
      note,
      quantity,
      reason,
      variantId: one.variantId,
    });
    move(branchId, one, "ADJUSTMENT", quantity, when, {
      id,
      line: id,
      type: "adjustment",
    });
  };
  const plain = counted.filter((one) => !one.batched);
  adjust(
    main.id,
    pick(plain),
    -2000n,
    "DAMAGE",
    "Dropped while packing the shelf",
    at(18),
  );
  adjust(
    main.id,
    pick(plain),
    3000n,
    "CORRECTION",
    "Found behind the freezer",
    at(9),
  );
  const transfers: Prisma.StockTransferCreateManyInput[] = [];
  const transferLines: Prisma.StockTransferLineCreateManyInput[] = [];
  const counts: Prisma.StocktakeCreateManyInput[] = [];
  const countLines: Prisma.StocktakeLineCreateManyInput[] = [];
  const second = branches[1];
  if (plan.full && second) {
    adjust(
      second.id,
      pick(plain),
      -4000n,
      "THEFT",
      "Missing at the evening count",
      at(4),
    );
    (["RECEIVED", "RECEIVED", "CANCELLED", "SENT"] as const).forEach(
      (status, i) => {
        const id = newId();
        const sentAt = at(24 - i * 7);
        const closedAt =
          status === "SENT" ? null : new Date(sentAt.getTime() + 5 * 3_600_000);
        transfers.push({
          ...own,
          cancelReason: status === "CANCELLED" ? "The van did not come" : null,
          closedAt,
          closedBy: closedAt ? manager : null,
          fromBranchId: main.id,
          id,
          note: i === 0 ? "For the weekend" : null,
          number: `T-${String(104_201 + i * 37)}`,
          sentAt,
          sentBy: keeper,
          status,
          toBranchId: second.id,
        });
        plain.slice(i * 3, i * 3 + 3).forEach((one, position) => {
          const line = newId();
          const unit = one.units[0];
          if (!unit) return;
          const sent = 12_000n;
          const got =
            status === "RECEIVED"
              ? i === 1 && position === 0
                ? 10_000n
                : sent
              : null;
          transferLines.push({
            ...own,
            baseQuantity: sent,
            count: sent,
            factor: unit.factor,
            id: line,
            position,
            receivedQuantity: got,
            sellingUnitId: unit.id,
            transferId: id,
            unitCost: one.cost,
            varianceReason: got !== null && got < sent ? "DAMAGE" : null,
            variantId: one.variantId,
          });
          move(main.id, one, "TRANSFER_OUT", -sent, sentAt, {
            id,
            line,
            type: "transfer",
          });
          if (got !== null && closedAt)
            move(second.id, one, "TRANSFER_IN", got, closedAt, {
              id,
              line,
              type: "transfer",
            });
          if (status === "CANCELLED" && closedAt)
            move(main.id, one, "TRANSFER_IN", sent, closedAt, {
              id,
              line,
              type: "transfer_cancel",
            });
        });
      },
    );
    (["POSTED", "CANCELLED", "IN_REVIEW", "COUNTING"] as const).forEach(
      (status, i) => {
        const id = newId();
        const startedAt = at(20 - i * 6);
        const ended = new Date(
          Math.min(startedAt.getTime() + 3 * 3_600_000, NOW - 60_000),
        );
        const closed = status === "POSTED" || status === "CANCELLED";
        const branchId = i % 2 ? second.id : main.id;
        counts.push({
          ...own,
          branchId,
          cancelReason:
            status === "CANCELLED" ? "Started at the wrong branch" : null,
          categoryIds: [],
          closedAt: closed ? ended : null,
          closedBy: closed ? manager : null,
          id,
          note: i === 0 ? "Month end" : null,
          number: `C-${String(302_110 + i * 53)}`,
          startedAt,
          startedBy: keeper,
          status,
          submittedAt:
            status === "POSTED" || status === "IN_REVIEW" ? ended : null,
        });
        plain.slice(4, status === "COUNTING" ? 9 : 16).forEach((one, n) => {
          const book = held(branchId, one) < 0n ? 0n : held(branchId, one);
          const off = n % 4 === 1 ? -2000n : n % 7 === 3 ? 1000n : 0n;
          const line = newId();
          const really = book + off < 0n ? 0n : book + off;
          countLines.push({
            ...own,
            book,
            counted: really,
            countedAt: ended,
            countedBy: keeper,
            id: line,
            stocktakeId: id,
            unitCost: one.cost,
            variantId: one.variantId,
          });
          if (status === "POSTED")
            move(branchId, one, "STOCKTAKE", really - book, ended, {
              id,
              line,
              type: "stocktake",
            });
        });
      },
    );
    // One shelf sold past what the book held.
    const sold = plain[8];
    if (sold)
      adjust(
        second.id,
        sold,
        -(held(second.id, sold) + 3000n),
        "CORRECTION",
        "Counted again after the busy Saturday",
        at(1),
      );
  }

  await withTenant(
    businessId,
    async (tx) => {
      await tx.customer.createMany({ data: customers });
      await tx.stockPosition.createMany({
        data: branches.flatMap((branch) =>
          counted.map((one) => ({
            ...own,
            averageCost: one.cost,
            branchId: branch.id,
            onHand: held(branch.id, one),
            reorderAt: one.batched ? 6000n : 45_000n,
            variantId: one.variantId,
          })),
        ),
      });
      await tx.batch.createMany({ data: batches });
      await tx.stockBatchPosition.createMany({
        data: shelf.map(({ branchId, id, left, variantId }) => ({
          ...own,
          batchId: id,
          branchId,
          onHand: left,
          variantId,
        })),
      });
      await tx.stockReceipt.createMany({ data: receipts });
      await insert(receiptLines, (data) =>
        tx.stockReceiptLine.createMany({ data }),
      );
      await insert(sales, (data) => tx.sale.createMany({ data }));
      await insert(lines, (data) => tx.saleLine.createMany({ data }));
      await insert(tenders, (data) => tx.saleTender.createMany({ data }));
      await insert(attempts, (data) => tx.paymentAttempt.createMany({ data }));
      await insert(allocations, (data) =>
        tx.saleLineAllocation.createMany({ data }),
      );
      await insert(slips, (data) => tx.receipt.createMany({ data }));
      await tx.saleReturn.createMany({ data: returns });
      await tx.saleReturnLine.createMany({ data: returnLines });
      await tx.refund.createMany({ data: refunds });
      await insert(movements, (data) => tx.stockMovement.createMany({ data }));
      await tx.stockAdjustment.createMany({ data: adjustments });
      await tx.stockTransfer.createMany({ data: transfers });
      await tx.stockTransferLine.createMany({ data: transferLines });
      // Counted first and closed after, one at a time, as the database insists.
      for (const {
        cancelReason,
        closedAt,
        closedBy,
        status,
        submittedAt,
        ...count
      } of counts) {
        await tx.stocktake.create({ data: { ...count, status: "COUNTING" } });
        await tx.stocktakeLine.createMany({
          data: countLines.filter((one) => one.stocktakeId === count.id),
        });
        const where = { businessId_id: { businessId, id: count.id } };
        if (submittedAt)
          await tx.stocktake.update({
            data: { status: "IN_REVIEW", submittedAt },
            where,
          });
        if (closedAt && status)
          await tx.stocktake.update({
            data: {
              cancelReason: cancelReason ?? null,
              closedAt,
              closedBy: closedBy ?? null,
              status,
            },
            where,
          });
      }
      await tx.settlementBatch.createMany({ data: payouts });
      await insert(payoutItems, (data) =>
        tx.settlementItem.createMany({ data }),
      );
    },
    appDb,
    120_000,
  );

  /* What it spends, says and argues about. */
  const expenseKinds = [
    "Rent",
    "Wages",
    "Electricity",
    "Transport",
    "Packaging",
    "Repairs",
  ].map((name) => ({ ...own, id: newId(), name }));
  const NOTES: Record<string, string> = {
    Electricity: "ECG prepaid units",
    Packaging: "Polythene bags from Makola",
    Rent: "Shop rent for the month",
    Repairs: "Freezer gas and labour",
    Transport: "Van from Tema",
    Wages: "Cashiers, end of month",
  };
  await withTenant(
    businessId,
    async (tx) => {
      await tx.expenseCategory.createMany({ data: expenseKinds });
      await tx.expense.createMany({
        data: Array.from({ length: plan.full ? 48 : 10 }, (_, i) => {
          const kind =
            expenseKinds[i % expenseKinds.length] ?? pick(expenseKinds);
          const when = at(i % 2 ? Math.floor(i * 1.7) : int(0, 24));
          const gone = i % 19 === 7;
          return {
            ...own,
            amount:
              BigInt(
                int(
                  30,
                  kind.name === "Rent" || kind.name === "Wages" ? 1800 : 260,
                ),
              ) * 100n,
            branchId: pick(branches).id,
            categoryId: kind.id,
            createdAt: when,
            createdBy: pick([owner.id, manager]),
            ...(gone
              ? {
                  deletedAt: at(1),
                  deletedBy: owner.id,
                  deleteReason: "Recorded twice",
                }
              : {}),
            id: newId(),
            note: NOTES[kind.name] ?? null,
            spentOn: dateOf(when),
          };
        }),
      });
      const debtor = customers[1];
      const slow = customers[4];
      if (debtor && slow) {
        owe(debtor, "OPENING", 24_000n, at(94), {
          note: "Carried over from the old book",
        });
        owe(
          slow,
          "WRITE_OFF",
          slow.balance > 0n ? -slow.balance : -1n,
          at(12),
          { note: "Moved away; agreed with the owner" },
        );
        if (slow.balance < 0n)
          owe(slow, "OPENING", -slow.balance, at(94), { note: "Carried over" });
      }
      await insert(credit, (data) => tx.creditEntry.createMany({ data }));
      for (const one of customers)
        await tx.customer.update({
          data: { balance: one.balance },
          where: { businessId_id: { businessId, id: one.id } },
        });
      await tx.consentEvent.createMany({
        data: customers
          .filter((one) => one.consent !== "NONE")
          .map((one) => ({
            ...own,
            customerId: one.id,
            granted: one.consent === "GRANTED",
            id: newId(),
            occurredAt: one.consentAt ?? opened,
            source:
              one.consent === "GRANTED"
                ? ("STAFF" as const)
                : ("STOP_LINK" as const),
            wordingVersion: 1,
          })),
      });
      await tx.customerNote.createMany({
        data: customers.slice(0, 5).map((one, i) => ({
          ...own,
          createdBy: owner.id,
          customerId: one.id,
          id: newId(),
          text:
            [
              "Buys for a chop bar in Adenta. Prefers cartons.",
              "Pays at the end of the month, after salary.",
              "Ask for the husband, Mr Mensah, about deliveries.",
              "Allergic to groundnuts: check before suggesting snacks.",
              "Likes to be called before a delivery.",
            ][i] ?? "",
        })),
      });
    },
    appDb,
    60_000,
  );

  const event = (
    daysAgo: number,
    action: string,
    type: string,
    id: string,
    after: unknown,
    by = plan.ownerId,
  ): Prisma.AuditEventCreateManyInput => ({
    action,
    actorId: by,
    actorType: "PERSON",
    after: json(after),
    businessId,
    id: newId(),
    occurredAt: at(daysAgo),
    realm: rnd() < 0.6 ? "APP" : "WEB",
    resourceId: id,
    resourceType: type,
  });
  await withTenant(businessId, async (tx) => {
    const some = (n: number) => stocked[n % stocked.length] ?? pick(stocked);
    await tx.auditEvent.createMany({
      data: [
        event(110, "business.created", "business", businessId, {
          name: plan.name,
        }),
        ...branches.map((branch) =>
          event(109, "branch.created", "branch", branch.id, {
            name: branch.name,
          }),
        ),
        ...team
          .slice(1)
          .map((one) =>
            event(99, "staff.joined", "membership", one.id, { role: one.role }),
          ),
        ...Array.from({ length: 14 }, (_, i) =>
          event(
            i * 3,
            i % 2 ? "product.changed" : "product.created",
            "product",
            some(i * 5).productId,
            { name: some(i * 5).item.name },
          ),
        ),
        ...receipts.slice(-8).map((one, i) =>
          event(i, "stock.received", "stock_receipt", one.id, {
            supplier: one.supplier,
          }),
        ),
        ...adjustments.map((one) =>
          event(4, "stock.adjusted", "stock_adjustment", one.id, {
            quantity: one.quantity,
            reason: one.reason,
          }),
        ),
        ...returns
          .slice(-6)
          .map((one, i) =>
            event(i, "sale.returned", "sale", one.saleId, { total: one.total }),
          ),
        ...sales.slice(-20).map((one) =>
          event(0, "sale.recorded", "sale", one.id, {
            number: one.number,
            total: one.total,
          }),
        ),
        event(2, "report.exported", "report", businessId, {
          format: "CSV",
          name: "sales",
        }),
        event(
          6,
          "credit.terms_set",
          "customer",
          customers[0]?.id ?? businessId,
          { limit: 100_000 },
        ),
      ],
    });
  });

  if (plan.full) await extras();
  await opsDb.auditEvent.createMany({
    data: [
      {
        action: "business.approved",
        actorId: operatorId,
        actorType: "OPERATOR",
        after: json({ status: "APPROVED" }),
        businessId,
        id: newId(),
        occurredAt: at(108),
        realm: "CONSOLE",
        resourceId: businessId,
        resourceType: "business",
      },
    ],
  });
  say(`${plan.name}: ${String(sales.length)} sales over ${String(DAYS)} days.`);
  return { businessId, owner, wallet };

  /** The corners only a large shop gets to. */
  async function extras() {
    const expired = sales.filter((one) => one.status === "EXPIRED").slice(-6);
    const done = attempts
      .filter((one) => one.status === "SUCCEEDED")
      .slice(-60);
    const late = expired.slice(0, 2).map((sale, i) => {
      const tender = tenders.find((one) => one.saleId === sale.id);
      const attempt = attemptOf(
        tender?.id ?? "",
        sale.total as bigint,
        new Date((sale.occurredAt as Date).getTime() + 60_000),
        "QR_DYNAMIC",
      );
      return { attempt, resolved: i === 1, sale };
    });
    const stuck = expired[2];
    const stuckTender = tenders.find((one) => one.saleId === stuck?.id);
    const waiting = stuck
      ? failed(
          attemptOf(
            stuckTender?.id ?? "",
            stuck.total as bigint,
            at(1),
            "USSD",
          ),
          "UNKNOWN",
          null,
        )
      : undefined;
    const exception = (
      kind: Prisma.PaymentExceptionCreateManyInput["kind"],
      daysAgo: number,
      attempt: Prisma.PaymentAttemptCreateManyInput | undefined,
      detail: unknown,
      end?: [string, string],
    ): Prisma.PaymentExceptionCreateManyInput => ({
      ...own,
      attemptId: attempt?.id ?? null,
      createdAt: at(daysAgo),
      detail: json(detail),
      id: newId(),
      kind,
      saleId:
        tenders.find((one) => one.id === attempt?.tenderId)?.saleId ?? null,
      ...(end
        ? {
            note: end[1],
            resolution: end[0],
            resolvedAt: at(Math.max(0, daysAgo - 1)),
            resolvedBy: kind === "LATE_SUCCESS" ? owner.id : operatorId,
            status: "RESOLVED" as const,
          }
        : {}),
    });
    const sender = {
      ...own,
      decidedAt: at(70),
      decidedBy: operatorId,
      id: newId(),
      name: "AkosuaMart",
      requestedAt: at(72),
      requestedBy: owner.id,
      status: "APPROVED" as const,
    };
    const texts = customers.filter((one) => one.consent === "GRANTED");
    const sms = (
      kind: "CAMPAIGN" | "RECEIPT" | "REMINDER",
      to: (typeof customers)[number],
      body: string,
      daysAgo: number,
      i: number,
    ): Prisma.SmsMessageCreateManyInput => {
      const when = at(daysAgo);
      const status =
        i % 9 === 4 ? "FAILED" : i % 5 === 0 ? "SENT" : "DELIVERED";
      return {
        ...own,
        body,
        createdAt: when,
        customerId: to.id,
        deliveredAt: status === "DELIVERED" ? when : null,
        error: status === "FAILED" ? "The number is switched off" : null,
        id: newId(),
        kind,
        provider: "log",
        providerMessageId: newToken(),
        segments: 1,
        senderId: sender.name,
        sentAt: status === "FAILED" ? null : when,
        status,
        to: to.phone,
      };
    };
    const messages = [
      ...texts.map((one, i) =>
        sms(
          "CAMPAIGN",
          one,
          `Hello ${one.name}, Christmas hampers are ready at Akosua's Supermarket. Come before the 24th.`,
          9,
          i,
        ),
      ),
      ...customers
        .filter((one) => one.balance > 0n)
        .map((one, i) =>
          sms(
            "REMINDER",
            one,
            `Reminder from Akosua's Supermarket: you owe ${Money.format(Money.of(one.balance))}.`,
            5,
            i,
          ),
        ),
      ...sales
        .filter((one) => one.customerId && one.status === "COMPLETED")
        .slice(-30)
        .flatMap((sale, i) => {
          const to = customers.find((one) => one.id === sale.customerId);
          return to
            ? [
                sms(
                  "RECEIPT",
                  to,
                  `Receipt from Akosua's Supermarket: ${Money.format(Money.of(sale.total as bigint))}, sale ${sale.number}.`,
                  i % 12,
                  i,
                ),
              ]
            : [];
        }),
    ];
    const spent = BigInt(messages.length);
    const pack = await opsDb.smsCreditPack.findFirst({
      orderBy: { position: "asc" },
      where: { active: true },
    });
    const charge = (
      kind: "SMS_CREDITS" | "SUBSCRIPTION",
      number: string,
      amount: bigint,
      daysAgo: number,
      status: "CANCELLED" | "OPEN" | "PAID",
    ): Prisma.PlatformChargeCreateManyInput => {
      const createdAt = at(daysAgo);
      return {
        ...own,
        amount,
        createdAt,
        createdBy: owner.id,
        credits: kind === "SMS_CREDITS" ? 500 : null,
        expiresAt: new Date(createdAt.getTime() + 7 * DAY),
        id: newId(),
        kind,
        number,
        packId: kind === "SMS_CREDITS" ? (pack?.id ?? null) : null,
        paidAt:
          status === "PAID" ? new Date(createdAt.getTime() + 120_000) : null,
        payToken: newToken(),
        planId: kind === "SUBSCRIPTION" ? plan.planId : null,
        status,
      };
    };
    const charges = [
      charge("SUBSCRIPTION", "P-410021", 49_900n, 98, "PAID"),
      charge("SUBSCRIPTION", "P-410498", 49_900n, 68, "PAID"),
      charge("SUBSCRIPTION", "P-411327", 49_900n, 38, "PAID"),
      charge("SUBSCRIPTION", "P-412655", 49_900n, 8, "PAID"),
      charge("SMS_CREDITS", "P-411902", pack?.price ?? 2500n, 30, "PAID"),
      charge("SMS_CREDITS", "P-412011", pack?.price ?? 2500n, 26, "CANCELLED"),
    ];
    const bought = charges
      .filter((one) => one.status === "PAID")
      .map((one) => {
        const id = newId();
        const amount = one.amount as bigint;
        const providerFee = (amount * 195n) / 10_000n;
        return {
          ...own,
          amount,
          channel: "LINK" as const,
          confirmedAt: one.paidAt ?? null,
          confirmedVia: "EVENT" as const,
          id,
          initiatedAt: one.createdAt as Date,
          netAmount: amount - providerFee,
          payerMsisdn: plan.ownerPhone,
          payerNetwork: "MTN" as const,
          platformChargeId: one.id,
          provider: "memory",
          providerFee,
          providerPayeeCode: "omari_platform",
          providerReference: `mem_omr_${id}`,
          purpose: "PLATFORM" as const,
          requestReference: `omr_${id}`,
          status: "SUCCEEDED" as const,
          version: 3,
        };
      });
    const link = customers.find((one) => one.balance > 2000n) ?? customers[0];
    const done30 = { id: newId(), sendAt: at(9, 9) };
    await withTenant(
      businessId,
      async (tx) => {
        await tx.paymentAttempt.createMany({
          data: [
            ...late.map((one) => one.attempt),
            ...(waiting ? [waiting] : []),
          ],
        });
        await tx.paymentException.createMany({
          data: [
            ...late.map(({ attempt, resolved }) =>
              exception(
                "LATE_SUCCESS",
                resolved ? 11 : 2,
                attempt,
                { amount: attempt.amount, saleStatus: "EXPIRED" },
                resolved
                  ? ["REFUND_RECORDED", "Gave the money back at the counter."]
                  : undefined,
              ),
            ),
            ...(waiting
              ? [
                  exception("UNRESOLVED_PENDING", 1, waiting, {
                    amount: waiting.amount,
                  }),
                ]
              : []),
            exception("AMOUNT_MISMATCH", 3, done[3], {
              asked: "5000",
              confirmed: "4000",
              currency: "GHS",
            }),
            exception("DUPLICATE_PAYMENT", 6, done[9], {
              amount: done[9]?.amount,
            }),
            exception("ORPHAN_PROVIDER_TXN", 4, undefined, {
              amount: "3300",
              payee: wallet.providerPayeeCode,
              providerReference: "mem_omr_stray_1",
              reference: "omr_stray_1",
            }),
            exception(
              "SETTLEMENT_MISMATCH",
              20,
              done[14],
              {
                batch: "mem_set_demo",
                due: "7403",
                expected: "66723",
                paid: "63022",
              },
              ["SETTLED_WITH_PROVIDER", "The rest was paid the next day."],
            ),
            exception(
              "AMOUNT_MISMATCH",
              33,
              done[20],
              { asked: "2500", confirmed: "2000", currency: "GHS" },
              ["PROVIDER_REFUND", "Charged less than the sale; sent back."],
            ),
          ],
        });
        await tx.stockException.createMany({
          data:
            movements.length > 0
              ? plain
                  .filter((one) => second && held(second.id, one) < 0n)
                  .map((one) => ({
                    ...own,
                    branchId: second?.id ?? main?.id ?? "",
                    detail: json({
                      onHand: second ? held(second.id, one) : 0n,
                      sourceType: "sale",
                    }),
                    id: newId(),
                    kind: "NEGATIVE_STOCK" as const,
                    raisedAt: at(1),
                    variantId: one.variantId,
                  }))
              : [],
        });
        await tx.syncOp.createMany({
          data: sales
            .filter(
              (one) => one.status === "COMPLETED" && one.kind === "BASKET",
            )
            .slice(-3)
            .map((sale, i) => {
              const till = devices[0];
              const mine = lines.filter((one) => one.saleId === sale.id);
              return {
                ...own,
                code: "DEVICE_REVOKED",
                deviceId: till?.id ?? "",
                membershipId: sellers[1] ?? owner.id,
                occurredAt: at(2),
                opId: newId(),
                payload: json({
                  customerId: null,
                  kind: "BASKET",
                  lines: mine.map((one) => ({
                    count: one.count,
                    discount: one.discount,
                    factor: one.factor,
                    id: newId(),
                    lineTotal: one.lineTotal,
                    name: one.nameSnapshot,
                    quantity: one.quantity,
                    unitId: one.sellingUnitId,
                    unitPrice: one.unitPrice,
                    variantId: one.variantId,
                  })),
                  note: null,
                  number: `A1-9${String(i).padStart(5, "0")}`,
                  overrideId: null,
                  saleId: newId(),
                  tenders: [
                    {
                      amount: sale.total,
                      id: newId(),
                      method: "CASH",
                      reference: null,
                    },
                  ],
                  total: sale.total,
                }),
                receivedAt: at(1),
                schemaVersion: 1,
                seq: 900_000 + i,
                status: "HELD" as const,
                type: "sale.record",
              };
            }),
        });
        await tx.device.create({
          data: {
            ...own,
            branchId: main?.id ?? "",
            code: "Z9",
            createdAt: at(90),
            id: newId(),
            lastSeenAt: at(30),
            name: "Lost phone",
            registeredBy: owner.id,
            status: "REVOKED",
          },
        });
        await tx.invitation.createMany({
          data: (["Prince Osei", "Linda Asare"] as const).map((name, i) => ({
            ...own,
            businessName: plan.name,
            createdAt: at(2),
            expiresAt: new Date(NOW + 5 * DAY),
            id: newId(),
            invitedBy: owner.id,
            inviterName: plan.owner,
            name,
            phone: phone(),
            role: i ? ("STOCK_KEEPER" as const) : ("CASHIER" as const),
          })),
        });
        await tx.senderId.create({ data: sender });
        await tx.platformCharge.createMany({ data: charges });
        await tx.paymentAttempt.createMany({ data: bought });
        await tx.smsCreditAccount.create({
          data: { ...own, balance: 1240n - spent, held: 0n },
        });
        await tx.smsCreditEntry.createMany({
          data: [
            {
              ...own,
              actorId: operatorId,
              balanceAfter: 740n,
              createdAt: at(75),
              credits: 740n,
              heldAfter: 0n,
              id: newId(),
              note: "Welcome credits",
              type: "GRANT",
            },
            {
              ...own,
              actorId: owner.id,
              balanceAfter: 1240n,
              createdAt: at(30),
              credits: 500n,
              heldAfter: 0n,
              id: newId(),
              note: "Bought, P-411902",
              type: "PURCHASE",
            },
            {
              ...own,
              balanceAfter: 1240n - spent,
              createdAt: at(1),
              credits: spent,
              heldAfter: 0n,
              id: newId(),
              note: "Messages sent",
              type: "CONSUME",
            },
          ],
        });
        await insert(messages, (data) => tx.smsMessage.createMany({ data }));
        await tx.campaign.createMany({
          data: [
            {
              ...own,
              audience: json({ kind: "ALL" }),
              body: "Hello {name}, Christmas hampers are ready at Akosua's Supermarket. Come before the 24th.",
              createdAt: at(10),
              createdBy: owner.id,
              finishedAt: done30.sendAt,
              held: 0n,
              id: done30.id,
              recipients: texts.length,
              sendAt: done30.sendAt,
              senderId: sender.name,
              startedAt: done30.sendAt,
              status: "DONE",
            },
            {
              ...own,
              audience: json({
                bought: false,
                days: 30,
                kind: "LAST_PURCHASE",
              }),
              body: "Hello {name}, we have missed you. Rice is back at the old price this week.",
              createdAt: at(21),
              createdBy: owner.id,
              finishedAt: at(20),
              held: 0n,
              id: newId(),
              recipients: 6,
              sendAt: at(20),
              senderId: sender.name,
              status: "CANCELLED",
            },
          ],
        });
        await tx.campaignRecipient.createMany({
          data: texts.map((one, i) => ({
            ...own,
            body: `Hello ${one.name}, Christmas hampers are ready.`,
            campaignId: done30.id,
            customerId: one.id,
            doneAt: done30.sendAt,
            id: newId(),
            segments: 1,
            ...(i % 8 === 7
              ? { skipped: "CONSENT" as const, status: "SKIPPED" as const }
              : { status: "SENT" as const }),
          })),
        });
        if (link && link.balance > 0n)
          await tx.creditRepayment.create({
            data: {
              ...own,
              amount: link.balance,
              createdAt: at(1),
              createdBy: owner.id,
              customerId: link.id,
              expiresAt: new Date(NOW + 6 * DAY),
              id: newId(),
              number: "R-482913",
              payToken: newToken(),
            },
          });
      },
      appDb,
      60_000,
    );
    await opsDb.smsComplaint.create({
      data: {
        ...own,
        createdAt: at(7),
        id: newId(),
        note: "A customer in Adenta says she did not agree to messages. The shop has removed her.",
        recordedBy: operatorId,
      },
    });
  }
}

/* ---------- Businesses that are not yet, or no longer, trading ---------- */

// A one-pixel picture: a document can be opened, and shows nobody.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIAAAy0gH/0L0y3wAAAABJRU5ErkJggg==",
  "base64",
);

async function applicant(
  name: string,
  owner: string,
  status:
    | "CLOSED"
    | "DRAFT"
    | "IN_REVIEW"
    | "NEEDS_INFO"
    | "REJECTED"
    | "SUBMITTED"
    | "SUSPENDED",
  daysAgo: number,
  operatorId: string,
) {
  const number = phone();
  const personId = await person(number, DEMO.full.password);
  const businessId = newId(NOW - daysAgo * DAY);
  const own = { businessId };
  const memberId = newId();
  const sent = status !== "DRAFT";
  const documents = sent
    ? (
        [
          "GHANA_CARD_FRONT",
          "GHANA_CARD_BACK",
          "SELFIE",
          "TRADING_PLACE",
        ] as const
      ).map((kind) => {
        const id = newId();
        return {
          ...own,
          contentType: "image/png",
          id,
          kind,
          sha256: hash(id),
          size: PIXEL.length,
          storageKey: `${businessId}/verification/${id}.png`,
          uploadedAt: at(daysAgo),
          uploadedBy: personId,
        };
      })
    : [];
  for (const one of documents) await putPrivate(one.storageKey, PIXEL);
  const plan = await opsDb.plan.findFirstOrThrow({
    where: { isDefault: true },
  });
  await withTenant(businessId, async (tx) => {
    await asPerson(tx, personId);
    await tx.business.create({
      data: {
        category: pick(["RETAIL", "MARKET", "FOOD", "PHARMACY"] as const),
        createdAt: at(daysAgo),
        id: businessId,
        merchantCode: await code(),
        name,
        status,
        verificationDueAt: new Date(NOW + 2 * DAY),
      },
    });
    await tx.membership.create({
      data: { ...own, id: memberId, name: owner, personId, role: "OWNER" },
    });
    await tx.branch.create({
      data: {
        ...own,
        id: newId(),
        location: pick([
          "Kaneshie Market, first floor",
          "Osu, Oxford Street",
          "Tema Community 1",
          "Kumasi, Adum",
        ]),
        name: "Main branch",
      },
    });
    await tx.businessSettings.create({ data: own });
    await tx.subscription.create({
      data: {
        ...own,
        planId: plan.id,
        status: status === "SUSPENDED" ? "SUSPENDED" : "TRIAL",
        paidThrough: new Date(NOW + (status === "SUSPENDED" ? -9 : 11) * DAY),
      },
    });
    await tx.verificationCase.create({
      data: {
        ...own,
        ...(sent
          ? {
              ghanaCardEnc: sealField("GHA-712345678-9", businessId),
              submissions: 1,
              submittedAt: at(daysAgo),
            }
          : {}),
        decidedAt:
          status === "REJECTED" || status === "SUSPENDED" || status === "CLOSED"
            ? at(1)
            : null,
        reopenedSteps: status === "NEEDS_INFO" ? ["SELFIE"] : [],
        reviewNote:
          status === "NEEDS_INFO"
            ? "The selfie does not match the card. Take it again in daylight, without a hat."
            : status === "REJECTED"
              ? "The Ghana Card has expired, and no other identity was sent."
              : null,
        termsAcceptedAt: at(daysAgo),
        termsVersion: "draft-1",
        walletMsisdn: number,
        walletNetwork: "MTN",
        walletVerifiedAt: at(daysAgo),
      },
    });
    if (documents.length > 0)
      await tx.verificationDocument.createMany({ data: documents });
    await tx.verificationCheck.createMany({
      data: [
        {
          ...own,
          checkedAt: at(daysAgo),
          detail: "The code texted to the wallet's number came back.",
          id: newId(),
          kind: "WALLET_OTP",
          passed: true,
        },
        {
          ...own,
          checkedAt: at(daysAgo),
          detail: `The network holds this wallet in the name ${owner.toUpperCase()}.`,
          id: newId(),
          kind: "WALLET_NAME",
          passed: true,
        },
        {
          ...own,
          checkedAt: at(daysAgo),
          detail: "The owner owns no other business on Omari.",
          id: newId(),
          kind: "OWNER_OTHER_BUSINESSES",
          passed: true,
        },
      ],
    });
    await tx.senderId.create({
      data: {
        ...own,
        id: newId(),
        name: name.replace(/[^A-Za-z]/g, "").slice(0, 11),
        requestedAt: at(daysAgo),
        requestedBy: memberId,
        status:
          status === "SUBMITTED" || status === "IN_REVIEW"
            ? "REQUESTED"
            : "REJECTED",
        ...(status === "SUBMITTED" || status === "IN_REVIEW"
          ? {}
          : {
              decidedAt: at(1),
              decidedBy: operatorId,
              reason: "Too close to another business's name",
            }),
      },
    });
  });
}

async function emptyShop() {
  if (await appDb.person.findFirst({ where: { phone: DEMO.empty.phone } }))
    return;
  const personId = await person(DEMO.empty.phone, DEMO.empty.password);
  const businessId = newId();
  const own = { businessId };
  const plan = await opsDb.plan.findFirstOrThrow({
    where: { name: "Business Plus" },
  });
  await withTenant(businessId, async (tx) => {
    await asPerson(tx, personId);
    await tx.business.create({
      data: {
        category: "RETAIL",
        id: businessId,
        merchantCode: await code(),
        name: "Brand New Shop",
        status: "APPROVED",
        verificationDueAt: new Date(NOW + 3 * DAY),
      },
    });
    await tx.membership.create({
      data: { ...own, id: newId(), personId, role: "OWNER" },
    });
    await tx.branch.create({
      data: { ...own, id: newId(), name: "Main branch" },
    });
    await tx.businessSettings.create({ data: own });
    await tx.subscription.create({
      data: {
        ...own,
        paidThrough: new Date(NOW + 14 * DAY),
        planId: plan.id,
        status: "TRIAL",
      },
    });
    await tx.verificationCase.create({
      data: {
        ...own,
        decidedAt: new Date(NOW),
        submissions: 1,
        submittedAt: new Date(NOW),
        termsAcceptedAt: new Date(NOW),
        termsVersion: "draft-1",
        walletMsisdn: DEMO.empty.phone,
        walletNetwork: "MTN",
        walletVerifiedAt: new Date(NOW),
      },
    });
    await tx.settlementAccount.create({
      data: {
        ...own,
        activatedAt: new Date(NOW),
        activatesAt: new Date(NOW),
        codeConfirmedAt: new Date(NOW),
        id: newId(),
        msisdn: DEMO.empty.phone,
        network: "MTN",
        provider: "memory",
        providerPayeeCode: `mem_payee_${businessId.replaceAll("-", "")}`,
        status: "ACTIVE",
      },
    });
  });
  say("Brand New Shop: an approved shop with nothing in it.");
}

/* ---------- Everything ---------- */

async function full() {
  if (await appDb.person.findFirst({ where: { phone: DEMO.full.phone } })) {
    say("The demo data is already here.");
    return;
  }
  const operator = await opsDb.operator.findFirst({
    orderBy: { createdAt: "asc" },
    where: { status: "ACTIVE" },
  });
  if (!operator) throw new Error("Make an operator first: npm run operator");
  const roles = await opsDb.operatorRole.findMany();
  await opsDb.operator.createMany({
    data: (["Verification", "Finance", "Support"] as const).flatMap(
      (name, i) => {
        const role = roles.find((one) => one.name === name);
        return role
          ? [
              {
                email: `${name.toLowerCase()}@omari.test`,
                id: newId(),
                name:
                  ["Abigail Owusu", "Daniel Tetteh", "Mariam Issah"][i] ?? name,
                roleId: role.id,
                status: i === 2 ? ("INVITED" as const) : ("ACTIVE" as const),
              },
            ]
          : [];
      },
    ),
    skipDuplicates: true,
  });
  const planned = async (name: string) =>
    (await opsDb.plan.findFirstOrThrow({ where: { name } })).id;
  const trade = async (
    more: Partial<ShopPlan> & Pick<ShopPlan, "branches" | "name" | "owner">,
  ) => {
    const ownerPhone = more.ownerPhone ?? phone();
    const ownerId = await person(ownerPhone, DEMO.full.password);
    return shop(
      {
        category: "RETAIL",
        feeBp: 100,
        full: false,
        items: ITEMS.filter((one) => !one.kind),
        ownerId,
        ownerPhone,
        planId: await planned("Starter"),
        rate: 5,
        tax: false,
        ...more,
      },
      operator.id,
    );
  };
  await trade({
    branches: [
      ["Madina", "Zongo Junction, Madina", 5.6837, -0.1669],
      ["Adenta", "Adenta Barrier, beside the station", 5.7089, -0.1558],
    ],
    feeBp: 0,
    full: true,
    items: ITEMS,
    name: "Akosua's Supermarket",
    owner: "Akosua Boateng",
    ownerPhone: DEMO.full.phone,
    planId: await planned("Business Plus"),
    rate: 13,
  });
  const small = [
    await trade({
      branches: [
        [
          "Kumasi Adum",
          "Adum, near the Prempeh Assembly Hall",
          6.6885,
          -1.6244,
        ],
      ],
      category: "PHARMACY",
      items: ITEMS.filter((one) =>
        ["Drinks", "Milk and cocoa", "Personal care"].includes(one.category),
      ),
      name: "Good Health Pharmacy",
      owner: "Kwabena Ansah",
      tax: true,
    }),
    await trade({
      branches: [
        ["Takoradi Market Circle", "Market Circle, Takoradi", 4.8976, -1.7603],
      ],
      category: "MARKET",
      items: ITEMS.filter((one) =>
        ["Cooking", "Rice and grains"].includes(one.category),
      ),
      name: "Maame Esi Provisions",
      owner: "Esi Eshun",
      rate: 4,
    }),
    await trade({
      branches: [["Tamale", "Central Market, Tamale", 9.4034, -0.8424]],
      items: ITEMS.slice(0, 20).filter((one) => !one.kind),
      name: "Yakubu Trading",
      owner: "Alhassan Yakubu",
      rate: 3,
    }),
  ];
  // Two of them asked to be paid into another wallet, and wait for a person.
  for (const [i, one] of small.slice(0, 2).entries())
    await withTenant(one.businessId, async (tx) => {
      const id = newId();
      await tx.settlementAccount.create({
        data: {
          accountName: i ? "ESI ESHUN" : "ANSAH PHARMACY LTD",
          businessId: one.businessId,
          codeConfirmedAt: at(i + 1),
          createdAt: at(i + 1),
          id,
          msisdn: phone(),
          network: i ? "TELECEL" : "MTN",
          provider: "memory",
          requestedBy: one.owner.id,
          status: "PENDING_REVIEW",
        },
      });
      await tx.settlementAccountCheck.createMany({
        data: [
          {
            accountId: id,
            businessId: one.businessId,
            detail: "The code texted to the wallet's number came back.",
            id: newId(),
            kind: "OTP",
            passed: true,
          },
          {
            accountId: id,
            businessId: one.businessId,
            detail: i
              ? "The network holds this wallet in the owner's name."
              : "The network holds this wallet in another name.",
            id: newId(),
            kind: "NAME_CHECK",
            passed: i === 1,
          },
        ],
      });
    });
  const waiting = [
    ["Blessed Hands Fashion", "Gifty Amoah", "SUBMITTED", 1],
    ["Nii's Phone Accessories", "Nii Armah", "SUBMITTED", 2],
    ["Mama Lit Chop Bar", "Litisha Akoto", "IN_REVIEW", 3],
    ["Volta Fresh Fish", "Dela Agbenu", "NEEDS_INFO", 5],
    ["Quick Cash Electronics", "Felix Danso", "REJECTED", 12],
    ["Sunrise Cosmetics", "Priscilla Nartey", "SUSPENDED", 40],
    ["Old Town Bakery", "Joseph Quaye", "CLOSED", 60],
    ["Hajia Memuna Fabrics", "Memuna Seidu", "DRAFT", 1],
  ] as const;
  for (const [name, owner, status, ago] of waiting)
    await applicant(name, owner, status, ago, operator.id);

  /* The console's own records. */
  for (let i = 0; i < 10; i++) {
    const startedAt = at(i, 2, 10);
    // Lists read newest first by id, which carries the time.
    const id = newId(startedAt.getTime());
    const bad = i === 4;
    await opsDb.reconciliationRun.create({
      data: {
        counts: {
          applied: i % 3,
          exceptions: i % 4 === 1 ? 1 : 0,
          mismatched: 0,
          orphans: i === 4 ? 1 : 0,
          settled: int(30, 70),
          settlements: 4,
          transactions: int(40, 90),
        },
        error: bad ? "The provider did not answer in time" : null,
        finishedAt: new Date(startedAt.getTime() + int(4, 40) * 1000),
        id,
        items: {
          create: bad
            ? []
            : Array.from({ length: (i % 3) + 1 }, () => ({
                detail: { exception: null, was: "PENDING" },
                finding: "APPLIED_SUCCESS",
                id: newId(),
                reference: `omr_${newId()}`,
              })),
        },
        provider: "memory",
        startedAt,
        startedBy: i === 2 ? operator.id : null,
        status: bad ? "FAILED" : "COMPLETED",
        trigger: i === 2 ? "ON_DEMAND" : "SCHEDULED",
        windowFrom: new Date(startedAt.getTime() - 7 * DAY),
        windowTo: startedAt,
      },
    });
  }
  await opsDb.platformPayout.createMany({
    data: Array.from({ length: 6 }, (_, i) => {
      const id = newId();
      const amount = BigInt(int(400, 1900)) * 100n;
      return {
        amount,
        expected: i === 2 ? amount + 1500n : amount,
        id,
        paidAt: at(i * 14 + 3, 7),
        payments: int(4, 19),
        provider: "memory",
        providerBatchId: `mem_own_${id}`,
      };
    }),
  });
  await opsDb.auditEvent.createMany({
    data: Array.from({ length: 24 }, (_, i) => ({
      action:
        [
          "operator.signed_in",
          "verification.case_viewed",
          "platform_setting.changed",
          "merchant.record_opened",
          "payment.exception_read",
          "wallet.case_read",
        ][i % 6] ?? "operator.signed_in",
      actorId: operator.id,
      actorType: "OPERATOR" as const,
      id: newId(),
      occurredAt: at(Math.floor(i / 3)),
      realm: "CONSOLE" as const,
      reason: i % 6 === 3 ? "The owner called about a missing payout" : null,
      resourceId: operator.id,
      resourceType: "operator",
    })),
  });
  await emptyShop();
  await markEveryDay();
  for (let days = 1; days > 0;) ({ days } = await recomputeRollups(200));
}

try {
  await (process.argv[2] === "empty" ? emptyShop() : full());
  const local = (number: string) => number.replace("+233", "0");
  say(
    `Full shop:  ${local(DEMO.full.phone)}  ${DEMO.full.password}  (PIN 482913)`,
  );
  say(`Empty shop: ${local(DEMO.empty.phone)}  ${DEMO.empty.password}`);
} finally {
  await Promise.all([opsDb.$disconnect(), appDb.$disconnect()]);
}

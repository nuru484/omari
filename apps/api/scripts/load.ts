import { type DigitalSaleRecordWire, newId } from "@omari/core";
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";

/*
 * Local only. Plays the busiest moment the design allows for (1.4) against
 * one real API process on the test database: 25 sales a second, four in
 * ten of them paid by mobile money through the memory provider, and the
 * phones' sync pulls beside them. It then checks the design's targets
 * (12.1: p95 under 300 ms for reads and 600 ms for sale writes) and that
 * no sale, payment or unit of stock went missing.
 *
 *   npm run load -w @omari/api                # 60 seconds
 *   npm run load -w @omari/api -- 20          # 20 seconds
 */
if (process.env.NODE_ENV === "production")
  throw new Error("The load test never runs in production");

const SECONDS = Number(process.argv[2] ?? 60);
const SHOPS = 60;
const CASH_PER_SECOND = 15;
const DIGITAL_PER_SECOND = 10;
const PULLS_PER_SECOND = 5;
const PORT = "4010";
const API = `http://127.0.0.1:${PORT}/v1`;
const OPENING = 1_000_000_000n;
const TARGET_MS = { read: 300, write: 600 };
const say = (text: string) => process.stdout.write(`${text}\n`);

// The test database and its Redis, for this process and the API it starts.
const env = {
  ...process.env,
  DATABASE_URL: process.env.TEST_DATABASE_URL,
  LOG_LEVEL: "warn",
  MEMORY_PROVIDER_CONFIRM_MS: "200",
  MEMORY_PROVIDER_SECRET: "memory-provider-load-secret",
  OPS_DATABASE_URL: process.env.TEST_OPS_DATABASE_URL,
  PORT,
  REDIS_URL: process.env.TEST_REDIS_URL,
  // Each customer pays from their own address, as they would.
  TRUST_PROXY: "1",
};
Object.assign(process.env, env);
const { createDemoShop } = await import("../src/dev/demo-shop");
const { opsDb, appDb } = await import("../src/platform/db");

const api = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], {
  env,
  stdio: ["ignore", "inherit", "inherit"],
});
const stop = () => api.kill("SIGTERM");
process.on("exit", stop);

for (let tries = 0; ; tries++) {
  const up = await fetch(`http://127.0.0.1:${PORT}/ready`)
    .then((response) => response.ok)
    .catch(() => false);
  if (up) break;
  if (tries > 100) throw new Error("The API did not start");
  await new Promise((done) => setTimeout(done, 200));
}

say(`Making ${String(SHOPS)} shops...`);
type Shop = Awaited<ReturnType<typeof createDemoShop>>;
const shops: Shop[] = [];
for (let made = 0; made < SHOPS; made++)
  shops.push(await createDemoShop(opsDb, { onHand: OPENING }));
function anyShop(): Shop {
  const shop = shops[randomInt(shops.length)];
  if (!shop) throw new Error("No shop was made");
  return shop;
}

const timings: Record<string, number[]> = {};
const failures: Record<string, number> = {};
async function call(
  name: string,
  path: string,
  init: { body?: unknown; headers?: Record<string, string>; method?: string },
): Promise<unknown> {
  const started = performance.now();
  const response = await fetch(`${API}${path}`, {
    headers: { "Content-Type": "application/json", ...init.headers },
    method: init.method ?? "GET",
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  const body: unknown = await response.json().catch(() => null);
  (timings[name] ??= []).push(performance.now() - started);
  if (!response.ok) {
    failures[name] = (failures[name] ?? 0) + 1;
    if (failures[name] <= 3)
      say(
        `${name} answered ${String(response.status)}: ${JSON.stringify(body)}`,
      );
    return null;
  }
  return body;
}
const phone = (shop: Shop) => ({
  Authorization: `Bearer ${shop.deviceToken}`,
  "X-App-Version": "1.0.0",
});

let counter = 0;
const sold = new Map<string, bigint>();
const paidIn: number[] = [];
let unpaid = 0;

/** A cash sale of two or three lines, sent as a phone sends it. */
async function cashSale() {
  const shop = anyShop();
  const number = `K7-${String(++counter).padStart(6, "0")}`;
  const lines = Array.from({ length: randomInt(2, 4) }, () => ({
    id: newId(),
    lineTotal: "4500",
    name: "Milo 400g",
    quantity: "1000",
    unitPrice: "4500",
    variantId: shop.variantId,
  }));
  const total = String(4500 * lines.length);
  const answer = (await call("cash sale (sync push)", "/sync/push", {
    body: {
      ops: [
        {
          occurredAt: new Date().toISOString(),
          opId: newId(),
          payload: {
            lines,
            number,
            saleId: newId(),
            tenders: [{ amount: total, id: newId(), method: "CASH" }],
            total,
          },
          schemaVersion: 1,
          seq: counter,
          type: "sale.record",
        },
      ],
    },
    headers: phone(shop),
    method: "POST",
  })) as { results: { status: string }[] } | null;
  if (answer?.results[0]?.status === "APPLIED")
    sold.set(
      shop.businessId,
      (sold.get(shop.businessId) ?? 0n) + BigInt(lines.length) * 1000n,
    );
  else if (answer) {
    failures["cash sale not applied"] =
      (failures["cash sale not applied"] ?? 0) + 1;
    if (failures["cash sale not applied"] <= 3) say(JSON.stringify(answer));
  }
}

/** A sale paid by mobile money: made, started on the pay page, then watched until it is paid. */
async function digitalSale() {
  const shop = anyShop();
  const record: DigitalSaleRecordWire = {
    customerId: null,
    kind: "BASKET",
    lines: [
      {
        count: "1000",
        discount: "0",
        factor: "1000",
        id: newId(),
        lineTotal: "4500",
        name: "Milo 400g, piece",
        unitId: shop.variantId,
        unitPrice: "4500",
        variantId: shop.variantId,
      },
    ],
    note: null,
    number: `K7-${String(++counter).padStart(6, "0")}`,
    overrideId: null,
    saleId: newId(),
    sellAnyway: false,
    tenders: [{ amount: "4500", id: newId(), method: "QR", reference: null }],
    total: "4500",
  };
  const made = (await call("digital sale made", "/sales/digital", {
    body: record,
    headers: phone(shop),
    method: "POST",
  })) as { payToken: string } | null;
  if (!made) return;
  const started = await call(
    "payment started",
    `/pay/${made.payToken}/attempts`,
    {
      body: {
        // Never one of the endings the memory provider reads as a script.
        msisdn: `024${String(randomInt(100_000)).padStart(5, "0")}67`,
        network: "MTN",
      },
      headers: {
        "X-Forwarded-For": `10.${String(randomInt(256))}.${String(randomInt(256))}.${String(randomInt(1, 255))}`,
      },
      method: "POST",
    },
  );
  if (!started) return;
  const asked = performance.now();
  // The cashier's phone asks until the sale is paid (design 7.25).
  for (let asks = 0; asks < 20; asks++) {
    await new Promise((done) => setTimeout(done, 500));
    const view = (await call(
      "payment watched",
      `/sales/${record.saleId}/payment`,
      { headers: phone(shop) },
    )) as { state: string } | null;
    if (view?.state === "PAID") {
      paidIn.push(performance.now() - asked);
      sold.set(shop.businessId, (sold.get(shop.businessId) ?? 0n) + 1000n);
      return;
    }
  }
  unpaid++;
}

const pull = () =>
  call("sync pull", "/sync/pull", { headers: phone(anyShop()) });

say(
  `Running ${String(SECONDS)} seconds: ${String(CASH_PER_SECOND)} cash sales, ${String(DIGITAL_PER_SECOND)} mobile money sales and ${String(PULLS_PER_SECOND)} sync pulls a second...`,
);
const inFlight: Promise<unknown>[] = [];
// Arrivals do not wait for answers: a slow API meets the same crowd.
const every = (perSecond: number, work: () => Promise<unknown>) =>
  setInterval(() => inFlight.push(work()), 1000 / perSecond);
const timers = [
  every(CASH_PER_SECOND, cashSale),
  every(DIGITAL_PER_SECOND, digitalSale),
  every(PULLS_PER_SECOND, pull),
];
await new Promise((done) => setTimeout(done, SECONDS * 1000));
timers.forEach(clearInterval);
await Promise.all(inFlight);

const at = (sorted: number[], share: number) =>
  Math.round(
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0,
  );
const READS = new Set(["sync pull", "payment watched"]);
let missed = false;
say("");
say(
  "request                    count    p50    p95    p99    max  target  failed",
);
for (const [name, list] of Object.entries(timings)) {
  const sorted = [...list].sort((a, b) => a - b);
  const target = READS.has(name) ? TARGET_MS.read : TARGET_MS.write;
  const p95 = at(sorted, 0.95);
  if (p95 > target || (failures[name] ?? 0) > 0) missed = true;
  say(
    [
      name.padEnd(24),
      String(sorted.length).padStart(7),
      String(at(sorted, 0.5)).padStart(6),
      String(p95).padStart(6),
      String(at(sorted, 0.99)).padStart(6),
      String(at(sorted, 1)).padStart(6),
      String(target).padStart(7),
      String(failures[name] ?? 0).padStart(7),
    ].join(" "),
  );
}
const paid = [...paidIn].sort((a, b) => a - b);
say("");
say(
  `Mobile money sales shown as paid: ${String(paid.length)}, p95 ${String(at(paid, 0.95))} ms after the prompt, ${String(unpaid)} never paid.`,
);

// What the records say against what was sent: nothing lost, nothing twice.
let wrong = 0;
for (const shop of shops) {
  const position = await opsDb.stockPosition.findUniqueOrThrow({
    where: {
      businessId_branchId_variantId: {
        branchId: shop.branchId,
        businessId: shop.businessId,
        variantId: shop.variantId,
      },
    },
  });
  if (position.onHand !== OPENING - (sold.get(shop.businessId) ?? 0n)) wrong++;
}
const businessIds = shops.map((shop) => shop.businessId);
const completed = await opsDb.sale.count({
  where: { businessId: { in: businessIds }, status: "COMPLETED" },
});
say(
  `Sales completed: ${String(completed)} of ${String(counter)} sent. Shops whose stock does not match what was sold: ${String(wrong)}.`,
);
if (
  wrong > 0 ||
  unpaid > 0 ||
  completed < counter - unpaid ||
  (failures["cash sale not applied"] ?? 0) > 0
)
  missed = true;
say(missed ? "\nMISSED: see above." : "\nEvery target met.");

await Promise.all([opsDb.$disconnect(), appDb.$disconnect()]);
stop();
process.exit(missed ? 1 : 0);

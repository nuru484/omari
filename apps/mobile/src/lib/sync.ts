import { isErrorCode, type PullPage, zPullPage } from "@omari/core";
import { z } from "zod";

import { type Api, ApiError } from "./api";
import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";
import {
  DISCOUNT_LIMIT,
  LAST_SYNC,
  OFFLINE_WINDOW,
  PROVIDER_PAUSED,
  SUBSCRIPTION_SUSPENDED,
  TAX,
} from "./counter";
import { settleCustomer } from "./customers";
import { countQueued, queuedOps } from "./sales";
import { saveStaff } from "./staff";
import { STOCK_TOOLS } from "./stock";

const zResults = z.object({
  results: z.array(
    z.object({
      code: z.string().optional(),
      mergedInto: z.string().optional(),
      opId: z.string(),
      receiptSms: z.enum(["QUEUED", "NO_CREDITS"]).optional(),
      status: z.enum(["APPLIED", "DUPLICATE", "HELD", "REJECTED"]),
    }),
  ),
});

const RECEIPTS_UNSENT = "receipts_unsent";

/**
 * Whether the last receipt due by SMS was skipped because the business
 * had no SMS credit left (design 7.19): the phone says so until one goes.
 */
export const receiptsUnsent = async (db: Db): Promise<boolean> =>
  (await getMeta(db, RECEIPTS_UNSENT)) === "1";

/**
 * Pushes the queue, oldest first, 100 operations a request. An operation
 * leaves the queue only on the server's own answer for it, and every answer
 * is final (design 7.10). Returns how many still wait. Throws when the API
 * cannot be reached, with the queue untouched.
 */
export async function pushQueue(db: Db, api: Api): Promise<number> {
  for (;;) {
    const ops = await queuedOps(db, 100);
    if (ops.length === 0) return 0;
    const { results } = zResults.parse(
      await api.request("POST", "/sync/push", { ops }),
    );
    const answers = new Map(results.map((result) => [result.opId, result]));
    let settled = 0;
    for (const op of ops) {
      const answer = answers.get(op.opId);
      if (!answer) continue;
      settled++;
      const { saleId } = op.payload as { saleId?: string };
      const done = answer.status === "APPLIED" || answer.status === "DUPLICATE";
      await db.tx(async () => {
        await db.run("DELETE FROM ops WHERE op_id = ?", [op.opId]);
        // The latest receipt due by SMS says whether they are going out.
        if (answer.receiptSms)
          await setMeta(
            db,
            RECEIPTS_UNSENT,
            answer.receiptSms === "NO_CREDITS" ? "1" : "",
          );
        if (op.type === "customer.upsert")
          await settleCustomer(db, (op.payload as { id: string }).id, {
            mergedInto: answer.mergedInto ?? null,
            refused: !done,
          });
        if (saleId)
          await db.run(
            "UPDATE sales SET sync = ?, reject_code = ? WHERE id = ?",
            [
              // Held is final for the phone too: the sale is with the
              // server now, waiting for a manager to accept it.
              done ? "synced" : answer.status === "HELD" ? "held" : "rejected",
              done ? null : (answer.code ?? "INTERNAL"),
              saleId,
            ],
          );
      });
    }
    // No answer for anything sent: stop rather than send the same batch forever.
    if (settled === 0) return countQueued(db);
  }
}

/**
 * Forgets the business: its catalogue, customers, staff and sales, and
 * where the last sync stood. The sale counter is kept, so a number this
 * install has used is never issued again.
 */
export async function wipeStore(db: Db): Promise<void> {
  await db.tx(async () => {
    for (const table of [
      "sale_lines",
      "sales",
      "ops",
      "units",
      "variants",
      "products",
      "categories",
      "customers",
      "staff",
      "answers",
    ])
      await db.exec(`DELETE FROM ${table}`);
    await db.exec("DELETE FROM meta WHERE key <> 'sale_counter'");
  });
}

export interface Shop {
  branch: string;
  business: string;
  deviceCode: string;
}

const CURSOR = "pull_cursor";
/** Set once a whole pass has been kept: the phone holds its catalogue. */
const PULLED = "pulled_once";

/** Keeps one page of changed rows. Every row is an upsert, so a page kept twice does no harm. */
async function keep(db: Db, page: PullPage): Promise<void> {
  const { categories, customers, products, stock, units, variants } =
    page.changes;
  // A fresh start for a member who may not see cost, or customers: none
  // is left behind. A customer still waiting in the queue stays.
  if (page.reset && !page.access.costs)
    await db.run("UPDATE variants SET average_cost = NULL");
  if (page.reset && !page.access.customers)
    await db.run(
      "DELETE FROM customers WHERE id NOT IN (SELECT json_extract(payload, '$.id') FROM ops WHERE type = 'customer.upsert')",
    );
  // The server's customer for a number replaces whatever this phone held
  // for it under another id.
  for (const row of customers) {
    // Someone who asked to be forgotten leaves this phone too.
    if (row.deleted) {
      await db.run("DELETE FROM customers WHERE id = ?", [row.id]);
      continue;
    }
    await db.run("DELETE FROM customers WHERE phone = ? AND id <> ?", [
      row.phone,
      row.id,
    ]);
    await db.run(
      "INSERT INTO customers (id, name, phone) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, phone = excluded.phone",
      [row.id, row.name, row.phone],
    );
  }
  for (const row of categories)
    if (row.deleted)
      await db.run("DELETE FROM categories WHERE id = ?", [row.id]);
    else
      await db.run(
        "INSERT INTO categories (id, name, position) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, position = excluded.position",
        [row.id, row.name, row.position],
      );
  for (const row of products)
    await db.run(
      "INSERT INTO products (id, name, kind, category_id, status, image_url, tax_category_id) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, kind = excluded.kind, category_id = excluded.category_id, status = excluded.status, image_url = excluded.image_url, tax_category_id = excluded.tax_category_id",
      [
        row.id,
        row.name,
        row.kind,
        row.categoryId,
        row.status,
        row.imageUrl,
        row.taxCategoryId,
      ],
    );
  // A new variant has no name, price or stock of its own yet: they are
  // worked out below, once its product and units are here.
  for (const row of variants)
    await db.run(
      "INSERT INTO variants (id, name, price, on_hand, product_id, variant_name, base_unit, status) VALUES (?, '', '0', '0', ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET product_id = excluded.product_id, variant_name = excluded.variant_name, base_unit = excluded.base_unit, status = excluded.status",
      [row.id, row.productId, row.name, row.baseUnit, row.status],
    );
  for (const row of units)
    await db.run(
      "INSERT INTO units (id, variant_id, name, factor, price, barcode, status) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET variant_id = excluded.variant_id, name = excluded.name, factor = excluded.factor, price = excluded.price, barcode = excluded.barcode, status = excluded.status",
      [
        row.id,
        row.variantId,
        row.name,
        row.factor,
        row.price,
        row.barcode,
        row.status,
      ],
    );
  for (const row of stock) {
    await db.run(
      "UPDATE variants SET on_hand = ?, reorder_at = ? WHERE id = ?",
      [row.onHand, row.reorderAt, row.variantId],
    );
    // Cost is there only for a member who may see it.
    if (row.averageCost !== undefined)
      await db.run("UPDATE variants SET average_cost = ? WHERE id = ?", [
        row.averageCost,
        row.variantId,
      ]);
  }
  // What the counter reads of a variant: its product's name with its own,
  // and the price of the smallest unit it is sold in.
  // ponytail: one price a variant until the counter sells by unit (build plan 3.1).
  if (products.length + variants.length > 0)
    await db.run(
      "UPDATE variants SET name = COALESCE((SELECT p.name || CASE WHEN variants.variant_name IS NULL THEN '' ELSE ' ' || variants.variant_name END FROM products p WHERE p.id = variants.product_id), name) WHERE product_id IS NOT NULL",
    );
  if (units.length + variants.length > 0)
    await db.run(
      "UPDATE variants SET price = COALESCE((SELECT u.price FROM units u WHERE u.variant_id = variants.id AND u.status = 'ACTIVE' ORDER BY CAST(u.factor AS INTEGER), u.id LIMIT 1), price) WHERE product_id IS NOT NULL",
    );
}

/**
 * Brings down what changed since the last pull, a page at a time (design
 * 7.10). Each page is kept with the cursor that follows it in one
 * transaction, so a pull cut short carries on from the last page kept. The
 * phone tells the server how much it still holds as it asks.
 */
export async function pullChanges(db: Db, api: Api): Promise<void> {
  for (;;) {
    const cursor = await getMeta(db, CURSOR);
    const held = await db.get<{ n: number; oldest: null | string }>(
      "SELECT count(*) AS n, min(occurred_at) AS oldest FROM ops",
    );
    const query = [
      cursor ? `cursor=${cursor}` : null,
      `queued=${String(held?.n ?? 0)}`,
      held?.oldest ? `oldest=${encodeURIComponent(held.oldest)}` : null,
    ]
      .filter(Boolean)
      .join("&");
    let page: PullPage;
    try {
      // Checked as strictly as anything typed: a wrong answer changes nothing.
      page = zPullPage.parse(await api.request("GET", `/sync/pull?${query}`));
    } catch (error) {
      // The server no longer reads this cursor: the next pull starts over.
      if (
        cursor &&
        error instanceof ApiError &&
        error.code === "VALIDATION_FAILED"
      )
        await db.run("DELETE FROM meta WHERE key = ?", [CURSOR]);
      throw error;
    }
    await db.tx(async () => {
      const shop: Shop = {
        branch: page.branch.name,
        business: page.business.name,
        deviceCode: page.device.code,
      };
      await setMeta(db, "shop", JSON.stringify(shop));
      await setMeta(db, DISCOUNT_LIMIT, String(page.settings.discountLimitBp));
      await setMeta(
        db,
        OFFLINE_WINDOW,
        String(page.settings.offlineWindowDays),
      );
      await setMeta(
        db,
        PROVIDER_PAUSED,
        page.settings.providerPaused ? "1" : "0",
      );
      await setMeta(
        db,
        SUBSCRIPTION_SUSPENDED,
        page.settings.subscriptionSuspended ? "1" : "0",
      );
      await setMeta(db, STOCK_TOOLS, page.settings.stockTools ? "1" : "0");
      // The rules the counter charges tax by, with no network.
      await setMeta(db, TAX, JSON.stringify(page.settings.tax));
      await saveStaff(db, page.me, page.staff);
      await keep(db, page);
      await setMeta(db, CURSOR, page.cursor);
      if (!page.more) await setMeta(db, PULLED, "1");
    });
    if (!page.more) return;
  }
}

/**
 * Before the person sells at another branch: that branch's stock and prices
 * are not this one's, so what is here is not shown again until a whole
 * pull has replaced it. Products, customers and past sales stay.
 */
export async function forgetBranch(db: Db): Promise<void> {
  await db.tx(async () => {
    await db.run("DELETE FROM meta WHERE key IN (?, ?)", [CURSOR, PULLED]);
    await db.exec("UPDATE variants SET on_hand = '0', reorder_at = NULL");
  });
}

export async function readShop(db: Db): Promise<Shop | null> {
  const stored = await getMeta(db, "shop");
  return stored ? (JSON.parse(stored) as Shop) : null;
}

export interface SyncState {
  /** Why the last sync stopped short, or null when it finished. */
  error: string | null;
  /** Whether the phone has ever kept a whole catalogue: false during its first sync. */
  ready: boolean;
  /** Sales on this phone the server does not have yet. */
  waiting: number;
}

/**
 * One round: push first, so the stock pulled afterwards already counts this
 * phone's sales. Never throws: offline is a normal state.
 */
export async function syncNow(
  db: Db,
  api: Api,
  now: Date = new Date(),
): Promise<SyncState> {
  let error: string | null = null;
  try {
    await pushQueue(db, api);
    await pullChanges(db, api);
    // The offline window is counted from here (design 6.2).
    await setMeta(db, LAST_SYNC, now.toISOString());
  } catch (caught) {
    error =
      caught instanceof ApiError &&
      (caught.code === "OFFLINE" || isErrorCode(caught.code))
        ? caught.code
        : "INTERNAL";
  }
  // A revoked phone that has handed over everything it held keeps none of
  // the business's data (design 7.10, S21). While anything still waits,
  // nothing is wiped: an accepted sale is never lost.
  if (error === "DEVICE_REVOKED" && (await countQueued(db)) === 0)
    await wipeStore(db);
  return {
    error,
    ready: (await getMeta(db, PULLED)) !== null,
    waiting: await countQueued(db),
  };
}

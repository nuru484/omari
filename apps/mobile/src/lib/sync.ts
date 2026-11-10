import { isErrorCode, zId } from "@omari/core";
import { z } from "zod";

import { type Api, ApiError } from "./api";
import type { Db } from "./db/db";
import { getMeta, setMeta } from "./db/schema";
import { countQueued, queuedOps } from "./sales";
import { saveStaff } from "./staff";

const zResults = z.object({
  results: z.array(
    z.object({
      code: z.string().optional(),
      opId: z.string(),
      status: z.enum(["APPLIED", "DUPLICATE", "HELD", "REJECTED"]),
    }),
  ),
});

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
        if (saleId)
          await db.run(
            "UPDATE sales SET sync = ?, reject_code = ? WHERE id = ?",
            [
              done ? "synced" : "rejected",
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

const zPage = z.object({
  business: z.object({ name: z.string() }),
  branch: z.object({ name: z.string() }),
  device: z.object({ code: z.string() }),
  /** The membership of the person signed in on this phone. */
  me: zId,
  staff: z.array(
    z.object({
      id: zId,
      name: z.string(),
      pinSalt: z.string(),
      pinVerifier: z.string(),
      role: z.enum(["OWNER", "MANAGER", "CASHIER", "STOCK_KEEPER"]),
    }),
  ),
  variants: z.array(
    z.object({
      id: zId,
      name: z.string(),
      onHand: z.string().regex(/^-?\d+$/),
      price: z.string().regex(/^\d+$/),
    }),
  ),
  next: z.string().nullable(),
});

export interface Shop {
  branch: string;
  business: string;
  deviceCode: string;
}

/** Brings down the shop and what it sells, page by page, replacing prices and stock. */
export async function pullCatalogue(db: Db, api: Api): Promise<void> {
  let after: string | null = null;
  do {
    const page = zPage.parse(
      await api.request(
        "GET",
        after ? `/sync/pull?after=${after}` : "/sync/pull",
      ),
    );
    await db.tx(async () => {
      const shop: Shop = {
        branch: page.branch.name,
        business: page.business.name,
        deviceCode: page.device.code,
      };
      await setMeta(db, "shop", JSON.stringify(shop));
      await saveStaff(db, page.me, page.staff);
      for (const variant of page.variants)
        await db.run(
          "INSERT INTO variants (id, name, price, on_hand) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, price = excluded.price, on_hand = excluded.on_hand",
          [variant.id, variant.name, variant.price, variant.onHand],
        );
    });
    after = page.next;
  } while (after);
}

export async function readShop(db: Db): Promise<Shop | null> {
  const stored = await getMeta(db, "shop");
  return stored ? (JSON.parse(stored) as Shop) : null;
}

export interface SyncState {
  /** Why the last sync stopped short, or null when it finished. */
  error: string | null;
  /** Sales on this phone the server does not have yet. */
  waiting: number;
}

/**
 * One round: push first, so the stock pulled afterwards already counts this
 * phone's sales. Never throws: offline is a normal state.
 */
export async function syncNow(db: Db, api: Api): Promise<SyncState> {
  let error: string | null = null;
  try {
    await pushQueue(db, api);
    await pullCatalogue(db, api);
  } catch (caught) {
    error =
      caught instanceof ApiError &&
      (caught.code === "OFFLINE" || isErrorCode(caught.code))
        ? caught.code
        : "INTERNAL";
  }
  return { error, waiting: await countQueued(db) };
}

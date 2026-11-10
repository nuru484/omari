import type { AttachInputWire, SaleRecord2Wire } from "@omari/core";

import type { Api } from "./api";
import { draftTotals, recordLines, type SaleDraft } from "./counter";
import type { Db } from "./db/db";
import { getMeta } from "./db/schema";
import { ACTIVE_STAFF } from "./staff";

/*
 * Products attached later to a sale that was recorded as an amount (design
 * 7.9). The basket here is never a sale of its own: it only says what the
 * amount was for, and must come to that amount exactly.
 */

/** How far the basket is from the sale's total, in pesewas: nothing when it can be attached. */
export const attachGap = (draft: SaleDraft, saleTotal: string): bigint =>
  BigInt(saleTotal) - draftTotals(draft).total;

/**
 * Attaches the basket's lines to the sale, as whoever is active on the
 * phone, and remembers them with the sale this phone holds. `id` is made
 * once a screen, so a second press attaches once. Throws the API's error.
 */
export async function sendAttachment(
  db: Db,
  api: Api,
  saleId: string,
  id: string,
  draft: SaleDraft,
): Promise<void> {
  const input: AttachInputWire = { id, lines: recordLines(draft) };
  const staffId = await getMeta(db, ACTIVE_STAFF);
  await api.request("POST", `/sales/${saleId}/details`, {
    ...input,
    ...(staffId ? { staffId } : {}),
  });
  const held = await db.get<{ record: null | string }>(
    "SELECT record FROM sales WHERE id = ?",
    [saleId],
  );
  if (!held?.record) return;
  const record = JSON.parse(held.record) as SaleRecord2Wire;
  await db.run("UPDATE sales SET record = ? WHERE id = ?", [
    JSON.stringify({ ...record, lines: input.lines }),
    saleId,
  ]);
}

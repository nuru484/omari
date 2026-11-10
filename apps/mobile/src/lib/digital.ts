import { checkSaleRecord, type PayState, zDigitalSale } from "@omari/core";
import { z } from "zod";

import type { Api } from "./api";
import type { Db } from "./db/db";
import { type BasketItem, draftSale, type LocalSale, saveSale } from "./sales";

const zCreated = z.object({ payToken: z.string().regex(/^[0-9A-Za-z]{22}$/) });
const zPayment = z.object({
  state: z.enum(["PAYABLE", "WAITING", "PAID", "FAILED", "EXPIRED"]),
});

/**
 * Creates a sale the customer pays by mobile money. It needs the server:
 * the sale is sent first and kept on this phone only once the server has
 * it, so there is never a QR for a sale that does not exist (design 7.10).
 * Throws the API's error when offline or refused, with nothing kept.
 */
export async function createDigitalSale(
  db: Db,
  api: Api,
  deviceCode: string,
  basket: readonly BasketItem[],
  now: Date = new Date(),
): Promise<LocalSale> {
  const record = await db.tx(() =>
    draftSale(db, deviceCode, basket, "QR", now),
  );
  // The same checks the server runs, before anything is sent.
  const mismatch = checkSaleRecord(zDigitalSale.parse(record));
  if (mismatch) throw new Error(mismatch);
  const { payToken } = zCreated.parse(
    await api.request("POST", "/sales/digital", record),
  );
  return db.tx(() => saveSale(db, record, now.toISOString(), { payToken }));
}

/**
 * Asks the server where a sale's payment stands and remembers the answer.
 * Paid is only ever the server's word (UI-SPEC 3.4): nothing on the phone
 * can decide it.
 */
export async function checkPayment(
  db: Db,
  api: Api,
  saleId: string,
): Promise<PayState> {
  const { state } = zPayment.parse(
    await api.request("GET", `/sales/${saleId}/payment`),
  );
  await db.run("UPDATE sales SET pay_state = ? WHERE id = ?", [state, saleId]);
  return state;
}

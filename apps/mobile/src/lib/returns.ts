import {
  Money,
  newId,
  type Quantity,
  type RefundMethod,
  type ReturnInputWire,
  type ReturnReason,
  type ReturnView,
  returnWorth,
  type SaleView,
} from "@omari/core";

import type { Api } from "./api";
import type { Db } from "./db/db";
import { getMeta } from "./db/schema";
import { ACTIVE_STAFF } from "./staff";

/*
 * Returns at the counter (design 7.16). They need the network: what can
 * still come back is the server's to say, since another phone may already
 * have taken part of the sale back.
 */

/** A sale of this branch as the server holds it, with what has come back so far. */
export const saleForReturn = async (api: Api, saleId: string) =>
  (await api.request("GET", `/sales/${saleId}`)) as SaleView;

export interface ReturnPick {
  count: Quantity;
  /** For a made-to-order item: its ingredients go back, a manager's choice. */
  ingredientsBack?: boolean;
  /** False for goods that came back damaged: they do not go back in stock. */
  restock: boolean;
  saleLineId: string;
}

/**
 * The return as it is sent: the parts picked, and the refunds worked out
 * the way the server works them out. `id` is made once a screen, so a
 * second press sends the same return and not another.
 */
export function returnOf(
  sale: SaleView,
  picks: readonly ReturnPick[],
  choice: {
    id: string;
    method: Exclude<RefundMethod, "CREDIT_REDUCTION">;
    note: string;
    overrideId: null | string;
    reason: ReturnReason;
  },
): ReturnInputWire {
  const worth = returnWorth(sale, picks, choice.method);
  return {
    id: choice.id,
    lines: picks.map((pick) => ({
      count: pick.count.toString(),
      id: newId(),
      ingredientsBack: pick.ingredientsBack ?? false,
      restock: pick.restock,
      saleLineId: pick.saleLineId,
    })),
    note: choice.note.trim() ? choice.note.trim() : null,
    overrideId: choice.overrideId,
    reason: choice.reason,
    refunds: worth.refunds.map((refund) => ({
      amount: Money.toWire(refund.amount),
      id: newId(),
      method: refund.method,
    })),
  };
}

/**
 * Records a return, as whoever is active on the phone. Throws the API's
 * error: APPROVAL_REQUIRED when a manager's PIN is needed first.
 */
export async function sendReturn(
  db: Db,
  api: Api,
  saleId: string,
  input: ReturnInputWire,
): Promise<ReturnView> {
  const staffId = await getMeta(db, ACTIVE_STAFF);
  return (await api.request("POST", `/sales/${saleId}/returns`, {
    ...input,
    ...(staffId ? { staffId } : {}),
  })) as ReturnView;
}

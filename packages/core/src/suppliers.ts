import { z } from "zod";

import { zId, zPhone } from "./schemas";

const zText = (max: number) =>
  z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max));
/** What was left empty is nothing, and never an empty word. */
const zMaybe = (max: number) =>
  zText(max)
    .transform((text) => text || null)
    .nullable();

/** Who a business buys from. */
export const zSupplierInput = z.strictObject({
  /** The person to ask for. */
  contact: zMaybe(80),
  id: zId,
  location: zMaybe(160),
  name: zText(120).pipe(z.string().min(2, "Give the supplier a name")),
  note: zMaybe(300),
  phone: zPhone.nullable(),
});
export type SupplierInput = z.output<typeof zSupplierInput>;
export type SupplierInputWire = z.input<typeof zSupplierInput>;
export const zSupplierEdit = zSupplierInput.omit({ id: true });

export interface SupplierRow {
  archived: boolean;
  contact: null | string;
  deliveries: number;
  id: string;
  /** The day of the last delivery. */
  lastOn: null | string;
  location: null | string;
  name: string;
  phone: null | string;
  /** What its deliveries cost altogether, for whoever may see cost. */
  spent?: string;
}
export interface SupplierView extends SupplierRow {
  note: null | string;
}

/** How a delivery was paid for. */
export const DELIVERY_PAYMENTS = ["CASH", "MOMO", "BANK", "OTHER"] as const;
export type DeliveryPayment = (typeof DELIVERY_PAYMENTS)[number];
export const DELIVERY_PAYMENT_WORDS: Record<DeliveryPayment, string> = {
  BANK: "Bank transfer",
  CASH: "Cash",
  MOMO: "Mobile money",
  OTHER: "Another way",
};

/** One thing that can be received, by one of the ways it is packed. */
export interface RestockRow {
  baseUnit: string;
  factor: string;
  imageUrl: null | string;
  /** What one of the unit cost the last time it came, for whoever may see cost. */
  lastCost?: null | string;
  name: string;
  onHand: string;
  /** What it sells for at the branch now. */
  price: string;
  tracksBatches: boolean;
  unit: string;
  unitId: string;
  variantId: string;
}

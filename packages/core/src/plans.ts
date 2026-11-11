import { z } from "zod";

import { zId, zMoney } from "./schemas";

/*
 * Plans (design 7.25, build plan 8.1): what a business pays Omari each
 * month and may do. Plans are data the client sets in the console (OPEN-1).
 */

/** A limit: a whole number, or null for none. */
const zLimit = (least: number) =>
  z.number().int().min(least).max(100_000).nullable();

/** A plan as the console sets it. */
export const zPlanInput = z.strictObject({
  active: z.boolean(),
  /** Omari's fee on each mobile money payment, in hundredths of a percent. */
  feeBasisPoints: z.number().int().min(0).max(1000),
  isDefault: z.boolean(),
  maxBranches: zLimit(1),
  maxDevices: zLimit(1),
  /** People besides the owner. */
  maxStaff: zLimit(0),
  name: z
    .string()
    .transform((text) => text.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(2).max(60)),
  position: z.number().int().min(0).max(1000),
  /** Pesewas a month; a free plan costs nothing. */
  price: zMoney.refine((n) => n >= 0n, "Cannot be below nothing"),
  smsAllowance: z.number().int().min(0).max(1_000_000),
});
export type PlanInput = z.infer<typeof zPlanInput>;

/** A plan as the console lists it, with how many businesses are on it. */
export interface PlanRow {
  active: boolean;
  businesses: number;
  feeBasisPoints: number;
  id: string;
  isDefault: boolean;
  maxBranches: null | number;
  maxDevices: null | number;
  maxStaff: null | number;
  name: string;
  position: number;
  /** Pesewas a month. */
  price: string;
  smsAllowance: number;
}

/** A person at Omari moves a business to another plan, saying why. */
export const zPlanChange = z.strictObject({
  planId: zId,
  reason: z.string().trim().min(3).max(300),
});

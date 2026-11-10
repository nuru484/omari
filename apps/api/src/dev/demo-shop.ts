import { merchantCode, newId, newToken } from "@omari/core";
import { createHash } from "node:crypto";

import type {
  BusinessStatus,
  DeviceStatus,
} from "../../generated/prisma/client";
import type { Db } from "../platform/db";

export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export interface DemoShop {
  branchId: string;
  businessId: string;
  deviceId: string;
  /** The device's bearer token. Only its hash is stored. */
  deviceToken: string;
  variantId: string;
}

/**
 * A business with a branch, an active phone and one stocked product: what
 * the local seed and the tests stand on until onboarding exists (Phase 1).
 * Runs as omari_ops, which bypasses row-level security.
 */
export async function createDemoShop(
  ops: Db,
  options: {
    businessStatus?: BusinessStatus;
    deviceCode?: string;
    deviceStatus?: DeviceStatus;
    name?: string;
    /** Opening stock in thousandths. */
    onHand?: bigint;
    /** Pesewas. */
    price?: bigint;
    product?: string;
  } = {},
): Promise<DemoShop> {
  const shop: DemoShop = {
    branchId: newId(),
    businessId: newId(),
    deviceId: newId(),
    deviceToken: newToken(),
    variantId: newId(),
  };
  const { businessId, branchId, variantId } = shop;
  const productId = newId();
  const onHand = options.onHand ?? 20_000n;
  await ops.$transaction([
    ops.business.create({
      data: {
        id: businessId,
        merchantCode: merchantCode(),
        name: options.name ?? "Adwoa's Provisions",
        status: options.businessStatus ?? "APPROVED",
      },
    }),
    ops.branch.create({
      data: { businessId, id: branchId, name: "Main shop" },
    }),
    ops.device.create({
      data: {
        branchId,
        businessId,
        code: options.deviceCode ?? "K7",
        id: shop.deviceId,
        status: options.deviceStatus ?? "ACTIVE",
        tokenHash: hashToken(shop.deviceToken),
      },
    }),
    ops.product.create({
      data: { businessId, id: productId, name: options.product ?? "Milo 400g" },
    }),
    ops.variant.create({
      data: {
        businessId,
        id: variantId,
        price: options.price ?? 4500n,
        productId,
      },
    }),
    ops.stockMovement.create({
      data: {
        branchId,
        businessId,
        id: newId(),
        occurredAt: new Date(),
        quantity: onHand,
        sourceId: variantId,
        sourceLineId: variantId,
        sourceType: "opening",
        type: "OPENING",
        variantId,
      },
    }),
    ops.stockPosition.create({
      data: { branchId, businessId, onHand, variantId },
    }),
  ]);
  return shop;
}

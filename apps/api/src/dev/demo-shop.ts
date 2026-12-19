import { merchantCode, newId, newToken } from "@omari/core";
import { createHash, randomInt, randomUUID } from "node:crypto";

import type {
  BusinessStatus,
  DeviceStatus,
} from "../../generated/prisma/client";
import { AUDIENCES, signAccessToken } from "../platform/auth";
import { appDb, type Db, isUniqueViolation } from "../platform/db";

export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export interface DemoShop {
  branchId: string;
  businessId: string;
  deviceId: string;
  /**
   * The bearer token of the owner's session on the shop's phone: what the
   * phone sends with every request.
   */
  deviceToken: string;
  /** The owner's membership. */
  membershipId: string;
  /** The owner. */
  personId: string;
  variantId: string;
}

/**
 * A merchant code no business holds. The test database keeps every shop
 * ever made, so a random code can already be taken: draw until one is free.
 */
export async function freeMerchantCode(ops: Db): Promise<string> {
  for (;;) {
    const code = merchantCode();
    if ((await ops.business.count({ where: { merchantCode: code } })) === 0)
      return code;
  }
}

/**
 * A business with its owner, a branch, the owner's phone registered to it
 * and one stocked product: what tests of selling stand on. Runs as
 * omari_ops, which bypasses row-level security.
 */
export async function createDemoShop(
  ops: Db,
  options: {
    businessStatus?: BusinessStatus;
    /** When an unverified shop's details fall due: three days on, unless said. */
    verificationDueAt?: Date;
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
  const sessionId = newId();
  const personId = newId();
  const installationHash = hashToken(randomUUID());
  const shop: DemoShop = {
    branchId: newId(),
    businessId: newId(),
    deviceId: newId(),
    // Long enough for any test; a real phone's lasts 15 minutes and is refreshed.
    deviceToken: await signAccessToken(
      AUDIENCES.MERCHANT,
      { sessionId, subject: personId },
      3600,
    ),
    membershipId: newId(),
    personId,
    variantId: newId(),
  };
  const { businessId, branchId, variantId } = shop;
  const productId = newId();
  const onHand = options.onHand ?? 20_000n;
  // The owner and their session are identity rows, which the app role
  // writes; the operator role has no need to.
  // The number is drawn at random, and a database that is never emptied
  // already holds many: one that is taken is drawn again.
  for (let tries = 0; ; tries++)
    try {
      await appDb.person.create({
        data: {
          deviceSessions: {
            create: {
              expiresAt: new Date(Date.now() + 24 * 3_600_000),
              id: sessionId,
              installationHash,
              refreshHash: hashToken(newToken()),
            },
          },
          id: personId,
          phone: `+2335${String(randomInt(10 ** 8)).padStart(8, "0")}`,
        },
      });
      break;
    } catch (error) {
      if (!isUniqueViolation(error) || tries >= 5) throw error;
    }
  const code = await freeMerchantCode(ops);
  await ops.$transaction([
    ops.business.create({
      data: {
        id: businessId,
        merchantCode: code,
        name: options.name ?? "Adwoa's Provisions",
        status: options.businessStatus ?? "APPROVED",
        verificationDueAt:
          options.verificationDueAt ?? new Date(Date.now() + 3 * 86_400_000),
      },
    }),
    ops.branch.create({
      data: { businessId, id: branchId, name: "Main shop" },
    }),
    ops.membership.create({
      data: { businessId, id: shop.membershipId, personId, role: "OWNER" },
    }),
    // The wallet payouts go to, already in use, so the shop takes mobile
    // money: the memory provider needs no real payee behind the code.
    ops.settlementAccount.create({
      data: {
        activatedAt: new Date(),
        businessId,
        id: newId(),
        // Never an ending the memory provider reads as a script.
        msisdn: `+23324${String(randomInt(10 ** 5)).padStart(5, "0")}${String(randomInt(10, 100))}`,
        network: "MTN",
        provider: "memory",
        // The whole id: a payee is one wallet's, and reconciliation finds
        // the business by it.
        providerPayeeCode: `mem_payee_demo_${businessId.replaceAll("-", "")}`,
        status: "ACTIVE",
      },
    }),
    ops.device.create({
      data: {
        branchId,
        businessId,
        code: options.deviceCode ?? "K7",
        id: shop.deviceId,
        installationHash,
        registeredBy: shop.membershipId,
        status: options.deviceStatus ?? "ACTIVE",
      },
    }),
    ops.product.create({
      data: { businessId, id: productId, name: options.product ?? "Milo 400g" },
    }),
    ops.variant.create({ data: { businessId, id: variantId, productId } }),
    // Sold by the piece. The unit takes the variant's id, as the units of
    // the first shops did when prices moved onto them.
    ops.sellingUnit.create({
      data: {
        businessId,
        factor: 1000n,
        id: variantId,
        name: "piece",
        price: options.price ?? 4500n,
        variantId,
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

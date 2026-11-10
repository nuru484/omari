import { Money, Quantity } from "@omari/core";

import type { DeviceContext } from "../devices";
import { withTenant } from "../../platform/db";

export const PULL_PAGE = 500;

/**
 * What a phone needs to sell offline: its shop, its sale-number prefix, and
 * the variants with their price and the branch's stock.
 */
// ponytail: a whole-catalogue read paged by id. The change cursor, the
// 5-minute overlap and tombstones arrive with sync pull proper (Phase 2.4).
export async function pull(device: DeviceContext, after: string | undefined) {
  return withTenant(device.businessId, async (tx) => {
    const [business, branch, variants] = await Promise.all([
      tx.business.findFirstOrThrow({ select: { name: true } }),
      tx.branch.findFirstOrThrow({
        select: { name: true },
        where: { id: device.branchId },
      }),
      tx.variant.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          name: true,
          price: true,
          product: { select: { name: true } },
          stockPositions: {
            select: { onHand: true },
            where: { branchId: device.branchId },
          },
        },
        take: PULL_PAGE + 1,
        ...(after ? { where: { id: { gt: after } } } : {}),
      }),
    ]);
    const page = variants.slice(0, PULL_PAGE);
    return {
      business,
      branch,
      device: { code: device.code },
      variants: page.map((variant) => ({
        id: variant.id,
        name: variant.name
          ? `${variant.product.name} ${variant.name}`
          : variant.product.name,
        onHand: Quantity.toWire(
          Quantity.of(variant.stockPositions[0]?.onHand ?? 0n),
        ),
        price: Money.toWire(Money.of(variant.price)),
      })),
      next: variants.length > PULL_PAGE ? (page.at(-1)?.id ?? null) : null,
    };
  });
}

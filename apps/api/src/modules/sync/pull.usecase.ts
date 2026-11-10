import {
  localPhone,
  Money,
  outranks,
  Quantity,
  type StaffOnPhone,
} from "@omari/core";

import type { DeviceContext } from "../devices";
import { withTenant } from "../../platform/db";

export const PULL_PAGE = 500;

/** How stale a phone's last-seen time may get before a pull refreshes it. */
const SEEN_EVERY_MS = 10 * 60_000;

/**
 * What a phone needs to sell offline: its shop, its sale-number prefix, the
 * variants with their price and the branch's stock, and the branch's staff
 * with what checks their PINs, so they can switch with no network.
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
          product: { select: { name: true } },
          // ponytail: the phone sells by one price a variant until sync
          // pull carries selling units (build plan 2.4): the smallest unit's.
          units: {
            orderBy: { factor: "asc" },
            select: { price: true },
            take: 1,
            where: { status: "ACTIVE" },
          },
          stockPositions: {
            select: { onHand: true },
            where: { branchId: device.branchId },
          },
        },
        take: PULL_PAGE + 1,
        where: {
          product: { status: "ACTIVE" },
          status: "ACTIVE",
          units: { some: { status: "ACTIVE" } },
          ...(after ? { id: { gt: after } } : {}),
        },
      }),
    ]);
    // Only who has a PIN can be switched to, and never anyone above the
    // member signed in on the phone: a PIN can be guessed from what checks
    // it, so a Cashier's phone must not hold a Manager's or the Owner's.
    // A branch has a handful of staff.
    const signedIn = await tx.membership.findUniqueOrThrow({
      select: { role: true },
      where: {
        businessId_id: {
          businessId: device.businessId,
          id: device.membershipId,
        },
      },
    });
    const members = await tx.membership.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        person: { select: { phone: true } },
        pinSalt: true,
        pinVerifier: true,
        role: true,
      },
      take: 200,
      where: {
        OR: [
          { allBranches: true },
          { role: "OWNER" },
          { branches: { some: { branchId: device.branchId } } },
        ],
        pinVerifier: { not: null },
        status: "ACTIVE",
      },
    });
    const staff: StaffOnPhone[] = members
      .filter((member) => !outranks(member.role, signedIn.role))
      .map((member) => ({
        id: member.id,
        name: member.name ?? localPhone(member.person.phone),
        pinSalt: member.pinSalt ?? "",
        pinVerifier: member.pinVerifier ?? "",
        role: member.role,
      }));
    const stale = new Date(Date.now() - SEEN_EVERY_MS);
    await tx.device.updateMany({
      data: { lastSeenAt: new Date() },
      where: {
        id: device.deviceId,
        OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: stale } }],
      },
    });
    const page = variants.slice(0, PULL_PAGE);
    return {
      business,
      branch,
      device: { code: device.code },
      /** The membership of the person signed in on the phone. */
      me: device.membershipId,
      staff,
      variants: page.map((variant) => ({
        id: variant.id,
        name: variant.name
          ? `${variant.product.name} ${variant.name}`
          : variant.product.name,
        onHand: Quantity.toWire(
          Quantity.of(variant.stockPositions[0]?.onHand ?? 0n),
        ),
        price: Money.toWire(Money.of(variant.units[0]?.price ?? 0n)),
      })),
      next: variants.length > PULL_PAGE ? (page.at(-1)?.id ?? null) : null,
    };
  });
}

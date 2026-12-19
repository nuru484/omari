import {
  AppError,
  type BusinessCategory,
  type BusinessRegistration,
  businessStanding,
  type BusinessStatus,
  canBusinessMove,
  type GeoPoint,
  newId,
} from "@omari/core";

import type { Tx } from "../../platform/db";

/*
 * The business's own rows, for use cases of other modules that already hold
 * a transaction scoped to the business. Each returns what changed, for the
 * caller's audit entry.
 */

const DETAILS = {
  category: true,
  id: true,
  name: true,
  registration: true,
  status: true,
  tin: true,
} as const;

export const readBusiness = (tx: Tx, businessId: string) =>
  tx.business.findUniqueOrThrow({
    select: DETAILS,
    where: { id: businessId },
  });

/**
 * Whether a business may trade now, and whether Omari has verified it
 * (design 7.2), read in the caller's transaction.
 */
export async function tradingOf(tx: Tx, businessId: string) {
  const { name, status, verificationDueAt } =
    await tx.business.findUniqueOrThrow({
      select: { name: true, status: true, verificationDueAt: true },
      where: { id: businessId },
    });
  return {
    name,
    standing: businessStanding(status, verificationDueAt),
    verified: status === "APPROVED" || status === "SUSPENDED",
  };
}

const BRANCH = {
  digitalAddress: true,
  id: true,
  latitude: true,
  location: true,
  longitude: true,
  name: true,
} as const;

/** A branch's point as its two columns. Left out when the sender did not speak of it. */
export const pointColumns = (point: GeoPoint | null | undefined) =>
  point === undefined
    ? {}
    : {
        latitude: point?.latitude ?? null,
        longitude: point?.longitude ?? null,
      };

/** And back: the point of a branch's row, or null when it has none. */
export const pointOf = (row: {
  latitude: { toString(): string } | null;
  longitude: { toString(): string } | null;
}): GeoPoint | null =>
  row.latitude === null || row.longitude === null
    ? null
    : { latitude: Number(row.latitude), longitude: Number(row.longitude) };

/** A branch as the audit trail keeps it: flat, its point as two numbers. */
export const branchForAudit = <T extends { point: GeoPoint | null }>({
  point,
  ...rest
}: T) => ({
  ...rest,
  latitude: point?.latitude ?? null,
  longitude: point?.longitude ?? null,
});

/** The branch made during onboarding. Ids are UUIDv7, so the first made sorts first. */
export async function firstBranch(tx: Tx, businessId: string) {
  const row = await tx.branch.findFirst({
    orderBy: { id: "asc" },
    select: BRANCH,
    where: { businessId },
  });
  if (!row) return null;
  const { latitude, longitude, ...branch } = row;
  return { ...branch, point: pointOf({ latitude, longitude }) };
}

export async function saveBusinessDetails(
  tx: Tx,
  businessId: string,
  details: {
    category: BusinessCategory;
    name: string;
    registration: BusinessRegistration;
  },
) {
  const before = await readBusiness(tx, businessId);
  const after = await tx.business.update({
    data: { ...details, version: { increment: 1 } },
    select: DETAILS,
    where: { id: businessId },
  });
  return { after, before };
}

export async function saveTin(tx: Tx, businessId: string, tin: string) {
  const before = await readBusiness(tx, businessId);
  await tx.business.update({
    data: { tin, version: { increment: 1 } },
    where: { id: businessId },
  });
  return { after: { tin }, before: { tin: before.tin } };
}

export async function saveFirstBranch(
  tx: Tx,
  businessId: string,
  {
    point,
    ...branch
  }: {
    digitalAddress: null | string;
    location: string;
    name: string;
    point?: GeoPoint | null | undefined;
  },
) {
  const data = { ...branch, ...pointColumns(point) };
  const before = await firstBranch(tx, businessId);
  const after = (id: string) =>
    branchForAudit({
      ...branch,
      id,
      point: point === undefined ? (before?.point ?? null) : point,
    });
  if (before) {
    await tx.branch.update({
      data,
      where: { businessId_id: { businessId, id: before.id } },
    });
    return { after: after(before.id), before: branchForAudit(before) };
  }
  const id = newId();
  await tx.branch.create({ data: { ...data, businessId, id } });
  return { after: after(id) };
}

/**
 * Moves a business to a new status, if design 4.6 allows it from where it
 * stands. Two movers at once: one wins and the other is told of a conflict.
 * Returns the status it left.
 */
export async function moveBusiness(
  tx: Tx,
  businessId: string,
  to: BusinessStatus,
): Promise<BusinessStatus> {
  const { status: from } = await readBusiness(tx, businessId);
  if (!canBusinessMove(from, to))
    throw new AppError("CONFLICT", `business is ${from}, cannot become ${to}`);
  const moved = await tx.business.updateMany({
    data: { status: to, version: { increment: 1 } },
    where: { id: businessId, status: from },
  });
  if (moved.count !== 1)
    throw new AppError("CONFLICT", "business moved by someone else");
  return from;
}

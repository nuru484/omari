import {
  AppError,
  type BusinessCategory,
  type BusinessRegistration,
  type BusinessStatus,
  canBusinessMove,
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

const BRANCH = { digitalAddress: true, id: true, location: true, name: true };

/** The branch made during onboarding. Ids are UUIDv7, so the first made sorts first. */
export const firstBranch = (tx: Tx, businessId: string) =>
  tx.branch.findFirst({
    orderBy: { id: "asc" },
    select: BRANCH,
    where: { businessId },
  });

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
  branch: { digitalAddress: null | string; location: string; name: string },
) {
  const before = await firstBranch(tx, businessId);
  if (before) {
    await tx.branch.update({
      data: branch,
      where: { businessId_id: { businessId, id: before.id } },
    });
    return { after: { ...branch, id: before.id }, before };
  }
  const id = newId();
  await tx.branch.create({ data: { ...branch, businessId, id } });
  return { after: { ...branch, id } };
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

import { AppError, type BranchView, type GeoPoint, newId } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { authorize, requireTrading, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { requireRoom } from "../plans";
import { branchForAudit, pointColumns, pointOf } from "./records";

export interface Session {
  personId: string;
  via: "APP" | "WEB";
}

interface BranchInput {
  digitalAddress?: null | string | undefined;
  location: string;
  name: string;
  /** Left out, an existing branch keeps the point it has. */
  point?: GeoPoint | null | undefined;
}

const VIEW = {
  digitalAddress: true,
  id: true,
  latitude: true,
  location: true,
  longitude: true,
  name: true,
  status: true,
} as const;

const viewOf = ({
  latitude,
  longitude,
  ...branch
}: {
  digitalAddress: null | string;
  id: string;
  latitude: { toString(): string } | null;
  location: null | string;
  longitude: { toString(): string } | null;
  name: string;
  status: "CLOSED" | "OPEN";
}): BranchView => ({ ...branch, point: pointOf({ latitude, longitude }) });

const readBranch = async (tx: Tx, businessId: string, id: string) => {
  const branch = await tx.branch.findUnique({
    select: VIEW,
    where: { businessId_id: { businessId, id } },
  });
  if (!branch) throw new AppError("NOT_FOUND", "no such branch");
  return viewOf(branch);
};

/**
 * The branches a member works in, in the order they were made. A business
 * has a handful; the plan bounds how many (build plan 8.1), and this bounds
 * the read.
 */
export const listBranches = (
  session: Session,
  businessId: string,
): Promise<BranchView[]> =>
  withActor(session, businessId, "business.view", async (tx, actor) =>
    (
      await tx.branch.findMany({
        orderBy: { id: "asc" },
        select: VIEW,
        take: 100,
        where: {
          businessId,
          ...(actor.branches === "ALL"
            ? {}
            : { id: { in: [...actor.branches] } }),
        },
      })
    ).map(viewOf),
  );

export const createBranch = (
  session: Session,
  businessId: string,
  input: BranchInput,
): Promise<BranchView> =>
  withActor(session, businessId, "branch.manage", async (tx, actor) => {
    requireTrading(actor);
    await requireRoom(tx, businessId, "branch");
    const id = newId();
    const point = input.point ?? null;
    const data = {
      digitalAddress: input.digitalAddress ?? null,
      location: input.location,
      name: input.name,
      point,
    };
    await tx.branch.create({
      data: {
        businessId,
        digitalAddress: data.digitalAddress,
        id,
        location: data.location,
        name: data.name,
        ...pointColumns(point),
      },
    });
    await writeAudit(tx, {
      action: "branch.created",
      actor: { id: actor.personId, type: "PERSON" },
      after: branchForAudit(data),
      realm: actor.via,
      resource: { id, type: "branch" },
    });
    return { ...data, id, status: "OPEN" };
  });

export const updateBranch = (
  session: Session,
  businessId: string,
  branchId: string,
  input: BranchInput,
): Promise<BranchView> =>
  withActor(session, businessId, "branch.manage", async (tx, actor) => {
    authorize(actor, "branch.manage", { branchId, businessId });
    requireTrading(actor);
    const before = await readBranch(tx, businessId, branchId);
    const data = {
      digitalAddress: input.digitalAddress ?? null,
      location: input.location,
      name: input.name,
      point: input.point === undefined ? before.point : input.point,
    };
    await tx.branch.update({
      data: {
        digitalAddress: data.digitalAddress,
        location: data.location,
        name: data.name,
        ...pointColumns(input.point),
      },
      where: { businessId_id: { businessId, id: branchId } },
    });
    await writeAudit(tx, {
      action: "branch.changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: branchForAudit(data),
      before: branchForAudit(before),
      realm: actor.via,
      resource: { id: branchId, type: "branch" },
    });
    return { ...before, ...data };
  });

/**
 * Closes a branch for good. Refused while it still holds stock, for the
 * last open branch, since a business sells from somewhere (design 7.3), and
 * while stock is on its way from it or to it in a transfer. Whoever was
 * selling there picks another branch when they next open the app; what
 * they had not sent yet is held for a manager.
 */
export const closeBranch = (
  session: Session,
  businessId: string,
  branchId: string,
): Promise<BranchView> =>
  withActor(session, businessId, "branch.manage", async (tx, actor) => {
    authorize(actor, "branch.manage", { branchId, businessId });
    requireTrading(actor);
    const before = await readBranch(tx, businessId, branchId);
    if (before.status === "CLOSED") return before;
    const [stocked, open, moving] = [
      await tx.stockPosition.count({
        where: { branchId, businessId, onHand: { not: 0n } },
      }),
      await tx.branch.count({ where: { businessId, status: "OPEN" } }),
      // Stock on its way from here or to here has nowhere to go if it closes.
      await tx.stockTransfer.count({
        where: {
          businessId,
          OR: [{ fromBranchId: branchId }, { toBranchId: branchId }],
          status: "SENT",
        },
      }),
    ];
    if (stocked > 0 || open <= 1 || moving > 0)
      throw new AppError(
        "BRANCH_IN_USE",
        `stock ${String(stocked)}, open ${String(open)}, transfers ${String(moving)}`,
        {
          lastOpenBranch: open <= 1,
          stockedItems: stocked,
          transfers: moving,
        },
      );
    await tx.branch.update({
      data: { closedAt: new Date(), status: "CLOSED" },
      where: { businessId_id: { businessId, id: branchId } },
    });
    await tx.device.updateMany({
      data: { status: "REVOKED" },
      where: { branchId, businessId, status: { not: "REVOKED" } },
    });
    await writeAudit(tx, {
      action: "branch.closed",
      actor: { id: actor.personId, type: "PERSON" },
      after: { status: "CLOSED" },
      before: { status: "OPEN" },
      realm: actor.via,
      resource: { id: branchId, type: "branch" },
    });
    return { ...before, status: "CLOSED" };
  });

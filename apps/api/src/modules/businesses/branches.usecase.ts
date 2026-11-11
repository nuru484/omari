import { AppError, type BranchView, newId } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { requireApproved, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { requireRoom } from "../plans";

export interface Session {
  personId: string;
  via: "APP" | "WEB";
}

interface BranchInput {
  digitalAddress?: null | string | undefined;
  location: string;
  name: string;
}

const VIEW = {
  digitalAddress: true,
  id: true,
  location: true,
  name: true,
  status: true,
} as const;

const readBranch = async (tx: Tx, businessId: string, id: string) => {
  const branch = await tx.branch.findUnique({
    select: VIEW,
    where: { businessId_id: { businessId, id } },
  });
  if (!branch) throw new AppError("NOT_FOUND", "no such branch");
  return branch;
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
  withActor(session, businessId, "business.view", (tx, actor) =>
    tx.branch.findMany({
      orderBy: { id: "asc" },
      select: VIEW,
      take: 100,
      where: {
        businessId,
        ...(actor.branches === "ALL"
          ? {}
          : { id: { in: [...actor.branches] } }),
      },
    }),
  );

export const createBranch = (
  session: Session,
  businessId: string,
  input: BranchInput,
): Promise<BranchView> =>
  withActor(session, businessId, "branch.manage", async (tx, actor) => {
    requireApproved(actor);
    await requireRoom(tx, businessId, "branch");
    const id = newId();
    const data = {
      digitalAddress: input.digitalAddress ?? null,
      location: input.location,
      name: input.name,
    };
    await tx.branch.create({ data: { ...data, businessId, id } });
    await writeAudit(tx, {
      action: "branch.created",
      actor: { id: actor.personId, type: "PERSON" },
      after: data,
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
    requireApproved(actor);
    const before = await readBranch(tx, businessId, branchId);
    const data = {
      digitalAddress: input.digitalAddress ?? null,
      location: input.location,
      name: input.name,
    };
    await tx.branch.update({
      data,
      where: { businessId_id: { businessId, id: branchId } },
    });
    await writeAudit(tx, {
      action: "branch.changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: data,
      before,
      realm: actor.via,
      resource: { id: branchId, type: "branch" },
    });
    return { ...before, ...data };
  });

/**
 * Closes a branch for good. Refused while it still holds stock or has a
 * phone registered to it, and for the last open branch: a business sells
 * from somewhere (design 7.3), and while stock is on its way from it or to
 * it in a transfer.
 */
export const closeBranch = (
  session: Session,
  businessId: string,
  branchId: string,
): Promise<BranchView> =>
  withActor(session, businessId, "branch.manage", async (tx, actor) => {
    requireApproved(actor);
    const before = await readBranch(tx, businessId, branchId);
    if (before.status === "CLOSED") return before;
    const [stocked, phones, open, moving] = [
      await tx.stockPosition.count({
        where: { branchId, businessId, onHand: { not: 0n } },
      }),
      await tx.device.count({
        where: { branchId, businessId, status: { not: "REVOKED" } },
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
    if (stocked > 0 || phones > 0 || open <= 1 || moving > 0)
      throw new AppError(
        "BRANCH_IN_USE",
        `stock ${String(stocked)}, phones ${String(phones)}, open ${String(open)}, transfers ${String(moving)}`,
        {
          lastOpenBranch: open <= 1,
          phones,
          stockedItems: stocked,
          transfers: moving,
        },
      );
    await tx.branch.update({
      data: { closedAt: new Date(), status: "CLOSED" },
      where: { businessId_id: { businessId, id: branchId } },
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

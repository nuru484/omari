import {
  AppError,
  type AttentionRow,
  localPhone,
  type zOpReview,
} from "@omari/core";
import { z } from "zod";

import { Prisma } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import { pageSize } from "../../platform/page-size";
import { authorize, requireTrading, withActor } from "../../platform/authz";
import { SaleAlreadyRecorded } from "../sales";
import { applyOp, OperationUnknown } from "./apply-ops.usecase";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Reviewing what a phone sent is a manager's approval of what a seller could not do alone. */
const REVIEW = "sale.approve_override";

// What an operation is about, read from whatever shape it came in: a held
// one may be of a version this server does not know.
const zAbout = z.looseObject({
  amount: z.string().regex(/^\d+$/).optional(),
  lines: z
    .array(
      z.looseObject({
        count: z.string().optional(),
        lineTotal: z.string().optional(),
        name: z.string(),
        quantity: z.string().optional(),
      }),
    )
    .catch([]),
  name: z.string().optional(),
  number: z.string().optional(),
  tenders: z
    .array(z.looseObject({ amount: z.string(), method: z.string() }))
    .catch([]),
  total: z.string().regex(/^\d+$/).optional(),
});

/**
 * The operations waiting for a person (design 7.10), newest first, 50 at a
 * time: held ones to accept or reject, and rejected ones nobody has seen.
 * A manager of some branches sees those branches' phones.
 */
export const listAttention = (
  session: Session,
  businessId: string,
  filter: { after?: string; status?: "HELD" | "REJECTED" },
): Promise<{ next: null | string; ops: AttentionRow[] }> =>
  withActor(session, businessId, REVIEW, async (tx, actor) => {
    // Found in SQL with the statuses written out, so the small index of what
    // is waiting is used: a phone's every sale is a row of this table.
    const found = await tx.$queryRaw<{ op_id: string }[]>`
      SELECT o.op_id FROM sync_op o
      JOIN device d ON d.business_id = o.business_id AND d.id = o.device_id
      WHERE o.business_id = ${businessId}::uuid
        AND o.status IN ('HELD', 'REJECTED') AND o.reviewed_at IS NULL
        ${filter.status ? Prisma.sql`AND o.status::text = ${filter.status}` : Prisma.empty}
        ${actor.branches === "ALL" ? Prisma.empty : Prisma.sql`AND d.branch_id = ANY(${[...actor.branches]}::uuid[])`}
        ${filter.after ? Prisma.sql`AND o.op_id < ${filter.after}::uuid` : Prisma.empty}
      ORDER BY o.op_id DESC LIMIT ${pageSize() + 1}`;
    const rows = await tx.syncOp.findMany({
      orderBy: { opId: "desc" },
      select: {
        code: true,
        device: { select: { code: true, name: true } },
        member: {
          select: { name: true, person: { select: { phone: true } } },
        },
        occurredAt: true,
        opId: true,
        payload: true,
        receivedAt: true,
        status: true,
        type: true,
      },
      where: { businessId, opId: { in: found.map((row) => row.op_id) } },
    });
    const page = rows.slice(0, pageSize());
    return {
      next: rows.length > pageSize() ? (page.at(-1)?.opId ?? null) : null,
      ops: page.map((row) => {
        const about = zAbout.safeParse(row.payload);
        return {
          about: about.success
            ? (about.data.number ?? about.data.name ?? null)
            : null,
          amount: about.success
            ? (about.data.total ?? about.data.amount ?? null)
            : null,
          code: row.code,
          device: row.device.name
            ? `${row.device.code}, ${row.device.name}`
            : row.device.code,
          items: about.success
            ? about.data.lines.map((line) => ({
                count: line.count ?? line.quantity ?? null,
                name: line.name,
                total: line.lineTotal ?? null,
              }))
            : [],
          member: row.member
            ? (row.member.name ?? localPhone(row.member.person.phone))
            : null,
          occurredAt: row.occurredAt?.toISOString() ?? null,
          opId: row.opId,
          paid: about.success
            ? about.data.tenders.map(({ amount, method }) => ({
                amount,
                method,
              }))
            : [],
          receivedAt: row.receivedAt.toISOString(),
          status: row.status === "HELD" ? "HELD" : "REJECTED",
          type: row.type,
        };
      }),
    };
  });

/**
 * A manager's decision on one operation. Accepting a held one applies it
 * exactly as the phone sent it, under the member who made it, in the same
 * transaction as the decision: if it cannot be applied the reviewer hears
 * why and it stays held. Rejecting one needs the reason. A rejected one
 * can only be dismissed. Each decision is made once and audited.
 */
export const reviewOp = (
  session: Session,
  businessId: string,
  opId: string,
  input: z.output<typeof zOpReview>,
): Promise<{ status: "APPLIED" | "DUPLICATE" | "REJECTED" }> =>
  withActor(session, businessId, REVIEW, async (tx, actor) => {
    requireTrading(actor);
    const op = await tx.syncOp.findFirst({
      include: { device: true, member: { select: { personId: true } } },
      where: { businessId, opId },
    });
    if (!op) throw new AppError("NOT_FOUND", "no such operation");
    authorize(actor, REVIEW, { branchId: op.device.branchId, businessId });
    const held = op.status === "HELD";
    if (
      op.reviewedAt ||
      (input.action === "DISMISS" ? op.status !== "REJECTED" : !held)
    )
      throw new AppError("CONFLICT", "that operation is already decided");
    if (input.action === "REJECT" && !input.note)
      throw new AppError("VALIDATION_FAILED", "a rejection says why");

    let status: "APPLIED" | "DUPLICATE" | "REJECTED" = "REJECTED";
    if (input.action === "ACCEPT") {
      if (!op.membershipId || !op.member || !op.occurredAt || !op.schemaVersion)
        throw new AppError("CONFLICT", "nothing was kept to apply");
      status = "APPLIED";
      try {
        await applyOp(
          tx,
          {
            branchId: op.device.branchId,
            businessId,
            code: op.device.code,
            deviceId: op.deviceId,
            membershipId: op.membershipId,
            personId: op.member.personId,
          },
          {
            occurredAt: op.occurredAt.toISOString(),
            opId,
            payload: op.payload,
            schemaVersion: op.schemaVersion,
            seq: op.seq,
            type: op.type,
          },
          true,
        );
      } catch (error) {
        // The sale reached the server another way: there is nothing to add.
        if (!(error instanceof SaleAlreadyRecorded)) {
          // Still not understood: it stays held, and the reviewer hears why.
          if (error instanceof OperationUnknown)
            throw new AppError("OPERATION_UNKNOWN", `operation ${opId}`);
          throw error;
        }
        status = "DUPLICATE";
      }
    }
    // The guard in the database lets one decision through: a second
    // reviewer at the same moment changes no row.
    const { count } = await tx.syncOp.updateMany({
      data: {
        reviewedAt: new Date(),
        reviewedBy: actor.membershipId,
        reviewNote: input.note,
        status,
      },
      where: { businessId, opId, reviewedAt: null, status: op.status },
    });
    if (count !== 1)
      throw new AppError("CONFLICT", "that operation is already decided");
    await writeAudit(tx, {
      action:
        input.action === "ACCEPT"
          ? "sync.op_accepted"
          : input.action === "REJECT"
            ? "sync.op_rejected"
            : "sync.op_dismissed",
      actor: { id: actor.personId, type: "PERSON" },
      after: { status, type: op.type },
      before: { code: op.code, status: op.status },
      businessId,
      deviceId: op.deviceId,
      realm: actor.via,
      ...(input.note ? { reason: input.note } : {}),
      resource: { id: opId, type: "sync_op" },
    });
    return { status };
  });

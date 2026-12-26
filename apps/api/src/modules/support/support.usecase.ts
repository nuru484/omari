import {
  AppError,
  type SupportRequestInput,
  type SupportRequestView,
  type SupportTopic,
} from "@omari/core";

import { withActor } from "../../platform/authz";
import { appendEvent } from "../../platform/outbox";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const DAY_MS = 86_400_000;
/** More than anyone needs in a day, and few enough to read. */
const MOST_A_DAY = 20;

/** What a member has written to Omari and what was answered, newest first. The owner reads everyone's. */
export const mySupportRequests = (
  session: Session,
  businessId: string,
): Promise<SupportRequestView[]> =>
  withActor(session, businessId, "business.view", async (tx, actor) => {
    const rows = await tx.supportRequest.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      where: {
        businessId,
        ...(actor.role === "OWNER" ? {} : { membershipId: actor.membershipId }),
      },
    });
    return rows.map((row) => ({
      createdAt: row.createdAt.toISOString(),
      id: row.id,
      message: row.message,
      repliedAt: row.repliedAt?.toISOString() ?? null,
      reply: row.reply,
      topic: row.topic as SupportTopic,
    }));
  });

/**
 * Writes to Omari. A suspended business may too: it is the one that most
 * needs to. The same request sent twice is kept once.
 */
export const askSupport = (
  session: Session,
  businessId: string,
  input: SupportRequestInput,
): Promise<void> =>
  withActor(session, businessId, "business.view", async (tx, actor) => {
    const today = await tx.supportRequest.count({
      where: {
        businessId,
        createdAt: { gt: new Date(Date.now() - DAY_MS) },
        membershipId: actor.membershipId,
      },
    });
    if (today >= MOST_A_DAY)
      throw new AppError("RATE_LIMITED", "too many support requests today");
    const { count } = await tx.supportRequest.createMany({
      data: { ...input, businessId, membershipId: actor.membershipId },
      skipDuplicates: true,
    });
    if (count > 0)
      await appendEvent(tx, {
        aggregateId: input.id,
        aggregateType: "support_request",
        payload: { businessId },
        type: "support.asked",
      });
  });

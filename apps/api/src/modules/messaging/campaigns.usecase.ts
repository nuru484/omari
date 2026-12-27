import {
  AppError,
  type Audience,
  audienceWord,
  campaignMessage,
  type CampaignPreview,
  type CampaignRow,
  type CampaignStart,
  type CampaignView,
  isSmsDaytime,
  localPhone,
  newId,
  newToken,
  nextSmsDaytime,
  SMS_MAX_SEGMENTS,
  smsStats,
  tidySms,
  zAudience,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import { pageSize } from "../../platform/page-size";
import { requireTrading, withActor } from "../../platform/authz";
import { env } from "../../platform/config";
import {
  isUniqueViolation,
  opsDb,
  type Tx,
  withTenant,
} from "../../platform/db";
import { appendEvent } from "../../platform/outbox";
import { setting } from "../../platform/settings";
import { consumeCredits, holdCredits, releaseCredits } from "./credits.usecase";
import { approvedSender } from "./sender-id.usecase";
import { ownSender } from "./own-sms.usecase";
import { queueSms } from "./sms.usecase";

/*
 * Messages to many customers (design 7.20, scenario S18). A campaign's
 * recipients are fixed when it starts, from the business's own customers
 * who agree, with the credits to send them set aside. The worker then
 * hands them over a few at a time, in the day, checking each customer's
 * consent again at their turn (INV-10). A recipient becomes a message in
 * the transaction that marks them sent, so nobody is sent twice whatever
 * dies in between.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const DAY_MS = 24 * 3_600_000;
/** How far ahead a message may be set to start. */
const SCHEDULE_DAYS = 60;

interface Person {
  id: string;
  name: string;
  phone: string;
  stop_token: null | string;
}

/** The condition that puts customer `c` in an audience. */
function inAudience(audience: Audience, now: Date): Prisma.Sql {
  const bought = (more: Prisma.Sql) => Prisma.sql`EXISTS (
    SELECT 1 FROM sale s
    WHERE s.business_id = c.business_id AND s.customer_id = c.id
      AND s.status = 'COMPLETED' ${more})`;
  if (audience.kind === "ALL") return Prisma.sql`TRUE`;
  if (audience.kind === "BRANCH")
    return bought(Prisma.sql`AND s.branch_id = ${audience.branchId}::uuid`);
  if (audience.kind === "PRODUCT")
    return bought(Prisma.sql`AND EXISTS (
      SELECT 1 FROM sale_line l
      JOIN variant v ON v.business_id = l.business_id AND v.id = l.variant_id
      WHERE l.business_id = s.business_id AND l.sale_id = s.id
        AND v.product_id = ${audience.productId}::uuid)`);
  const since = new Date(now.getTime() - audience.days * DAY_MS);
  const lately = bought(Prisma.sql`AND s.occurred_at >= ${since}`);
  return audience.bought ? lately : Prisma.sql`NOT ${lately}`;
}

/**
 * The business's own customers an audience holds: those who agree to
 * messages now and have not asked to be forgotten (INV-10).
 */
const peopleOf = (
  tx: Tx,
  businessId: string,
  audience: Audience,
  now: Date,
  limit: number,
) => tx.$queryRaw<Person[]>`
  SELECT c.id, c.name, c.phone, c.stop_token FROM customer c
  WHERE c.business_id = ${businessId}::uuid AND c.consent = 'GRANTED'
    AND c.anonymised_at IS NULL AND ${inAudience(audience, now)}
  ORDER BY c.id LIMIT ${limit}`;

const stopUrl = (token: string): string =>
  `${env.PUBLIC_PAY_URL.replace(/\/+$/, "")}/stop/${token}`;

/** The text one customer gets, and the parts it is sent as. A token not made yet is the same length as one that is. */
function written(text: string, business: string, person: Person) {
  const body = tidySms(
    campaignMessage(
      text,
      { business, name: person.name },
      stopUrl(person.stop_token ?? "0".repeat(22)),
    ),
  );
  return { body, segments: smsStats(body).segments };
}

/** How many people one message may reach, and how many more today's allowance has room for. */
async function limitsOf(tx: Tx, businessId: string, now: Date) {
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  const used = await tx.campaign.aggregate({
    _sum: { recipients: true },
    where: { businessId, createdAt: { gte: today } },
  });
  return {
    most: await setting("sms.campaign_recipients"),
    room: (await setting("sms.campaign_daily")) - (used._sum.recipients ?? 0),
  };
}

/** Why a person at Omari has stopped this business's messages, when one has. */
async function stoppedByOmari(
  tx: Tx,
  businessId: string,
): Promise<null | string> {
  const settings = await tx.businessSettings.findUnique({
    select: { smsPausedAt: true, smsPausedReason: true },
    where: { businessId },
  });
  if (settings?.smsPausedAt) return settings.smsPausedReason ?? "";
  // A subscription suspended for want of paying stops them too (design 7.25).
  const subscription = await tx.subscription.findUnique({
    select: { status: true },
    where: { businessId },
  });
  return subscription?.status === "SUSPENDED"
    ? "Your Omari plan is not paid. Messages to customers start again once it is."
    : null;
}

const nameOf = async (tx: Tx, businessId: string): Promise<string> =>
  (
    await tx.business.findFirstOrThrow({
      select: { name: true },
      where: { id: businessId },
    })
  ).name;

/** What sending would come to: nothing is written. */
export const previewCampaign = (
  session: Session,
  businessId: string,
  input: { audience: Audience; text: string },
): Promise<CampaignPreview> =>
  withActor(session, businessId, "campaign.manage", async (tx) => {
    const now = new Date();
    const { most, room } = await limitsOf(tx, businessId, now);
    const people = await peopleOf(
      tx,
      businessId,
      input.audience,
      now,
      most + 1,
    );
    const business = await nameOf(tx, businessId);
    let credits = 0;
    let parts = 0;
    for (const person of people) {
      const { segments } = written(input.text, business, person);
      credits += segments;
      parts = Math.max(parts, segments);
    }
    const account = await tx.smsCreditAccount.findUnique({
      where: { businessId },
    });
    const available = (account?.balance ?? 0n) - (account?.held ?? 0n);
    const own = await ownSender(tx, businessId);
    const short = own ? 0n : BigInt(credits) - available;
    const [first] = people;
    return {
      available: available.toString(),
      credits: String(own ? 0 : credits),
      example: first ? written(input.text, business, first).body : null,
      overLimit: people.length > most || people.length > room,
      parts,
      paused: await stoppedByOmari(tx, businessId),
      recipients: people.length,
      sender:
        own?.senderName ??
        (await approvedSender(tx, businessId)) ??
        env.SMS_SENDER_ID,
      short: (short > 0n ? short : 0n).toString(),
      startsAt: nextSmsDaytime(now).toISOString(),
    };
  });

/**
 * Starts a message: fixes who it is for, writes each one's text with
 * their stop link, and sets the credits aside. Refused with nobody to
 * send to, over the limits, or without the credits, and then nothing is
 * written. The same id again is the same message.
 */
export async function startCampaign(
  session: Session,
  businessId: string,
  input: CampaignStart,
): Promise<CampaignView> {
  try {
    return await withActor(
      session,
      businessId,
      "campaign.manage",
      async (tx, actor) => {
        requireTrading(actor);
        const { id } = input;
        if ((await tx.campaign.count({ where: { businessId, id } })) > 0)
          return view(tx, businessId, id);
        if ((await stoppedByOmari(tx, businessId)) !== null)
          throw new AppError("MESSAGES_PAUSED");
        const now = new Date();
        const sendAt = input.sendAt ? new Date(input.sendAt) : now;
        if (
          input.sendAt &&
          (sendAt <= now ||
            sendAt.getTime() > now.getTime() + SCHEDULE_DAYS * DAY_MS ||
            !isSmsDaytime(sendAt))
        )
          throw new AppError(
            "VALIDATION_FAILED",
            "a message starts at a time to come, in the day",
          );

        const { most, room } = await limitsOf(tx, businessId, now);
        const found = await peopleOf(
          tx,
          businessId,
          input.audience,
          now,
          most + 1,
        );
        if (found.length === 0) throw new AppError("NO_RECIPIENTS");
        if (found.length > most || found.length > room)
          throw new AppError("CAMPAIGN_LIMIT");

        // Everyone gets a stop link: make the tokens of those with none.
        const lacking = found.filter((person) => person.stop_token === null);
        if (lacking.length > 0) {
          await tx.$executeRaw`
            UPDATE customer c SET stop_token = v.token
            FROM unnest(${lacking.map((p) => p.id)}::uuid[], ${lacking.map(() => newToken())}::text[]) AS v(id, token)
            WHERE c.business_id = ${businessId}::uuid AND c.id = v.id
              AND c.stop_token IS NULL`;
        }
        const people =
          lacking.length > 0
            ? await peopleOf(tx, businessId, input.audience, now, most + 1)
            : found;

        const business = await nameOf(tx, businessId);
        const rows = people.map((person) => ({
          ...written(input.text, business, person),
          businessId,
          campaignId: id,
          customerId: person.id,
          id: newId(),
        }));
        if (rows.some((row) => row.segments > SMS_MAX_SEGMENTS))
          throw new AppError(
            "VALIDATION_FAILED",
            `the message is longer than ${String(SMS_MAX_SEGMENTS)} texts`,
          );
        // Through its own account the provider charges the business itself.
        const own = await ownSender(tx, businessId);
        const credits = own
          ? 0n
          : BigInt(rows.reduce((sum, row) => sum + row.segments, 0));
        if (!own)
          await holdCredits(tx, {
            actorId: actor.membershipId,
            businessId,
            credits,
            reference: id,
          });
        await tx.campaign.create({
          data: {
            audience: input.audience,
            body: input.text,
            businessId,
            createdBy: actor.membershipId,
            held: credits,
            id,
            ownAccount: own !== null,
            recipients: rows.length,
            sendAt,
            senderId: own?.senderName ?? (await approvedSender(tx, businessId)),
            status: sendAt > now ? "SCHEDULED" : "SENDING",
          },
        });
        await tx.campaignRecipient.createMany({ data: rows });
        await writeAudit(tx, {
          action: "campaign.started",
          actor: { id: actor.personId, type: "PERSON" },
          after: {
            audience: input.audience,
            credits: credits.toString(),
            recipients: rows.length,
            sendAt: sendAt.toISOString(),
          },
          realm: actor.via,
          resource: { id, type: "campaign" },
        });
        await appendEvent(tx, {
          aggregateId: id,
          aggregateType: "campaign",
          payload: { businessId, campaignId: id, recipients: rows.length },
          type: "campaign.started",
        });
        return view(tx, businessId, id);
      },
      60_000,
    );
  } catch (error) {
    // Pressed twice at once: the other one is the message.
    if (isUniqueViolation(error))
      return getCampaign(session, businessId, input.id);
    throw error;
  }
}

/** Ends a campaign: what it set aside and did not use is freed. */
async function finish(
  tx: Tx,
  businessId: string,
  id: string,
  status: "CANCELLED" | "DONE",
  now: Date,
): Promise<void> {
  const campaign = await tx.campaign.findFirstOrThrow({
    select: { held: true },
    where: { businessId, id },
  });
  const used = await tx.campaignRecipient.aggregate({
    _sum: { segments: true },
    where: { businessId, campaignId: id, status: "SENT" },
  });
  const left = campaign.held - BigInt(used._sum.segments ?? 0);
  if (left > 0n)
    await releaseCredits(tx, { businessId, credits: left, reference: id });
  await tx.campaign.update({
    data: { finishedAt: now, pausedFor: null, status },
    where: { businessId_id: { businessId, id } },
  });
  await appendEvent(tx, {
    aggregateId: id,
    aggregateType: "campaign",
    payload: { businessId, campaignId: id, status },
    type: "campaign.finished",
  });
}

interface Locked {
  held: bigint;
  own_account: boolean;
  send_at: Date;
  sender_id: null | string;
  started_at: Date | null;
  status: "CANCELLED" | "DONE" | "PAUSED" | "SCHEDULED" | "SENDING";
}

/** The campaign, held for this transaction: two who act on it take their turn. */
const lock = async (
  tx: Tx,
  businessId: string,
  id: string,
): Promise<Locked | undefined> =>
  (
    await tx.$queryRaw<Locked[]>`
      SELECT held, own_account, send_at, sender_id, started_at, status::text AS status
      FROM campaign
      WHERE business_id = ${businessId}::uuid AND id = ${id}::uuid FOR UPDATE`
  )[0];

/**
 * Hands the next recipients of one campaign over as messages, in the
 * caller's transaction, and returns how many. Each customer's consent is
 * read again here: one who no longer agrees, or asked to be forgotten, is
 * skipped and costs nothing. Nothing goes at night, before the
 * campaign's time, or while the business may not send.
 */
export async function sendBatch(
  tx: Tx,
  businessId: string,
  id: string,
  now: Date,
  limit: number,
): Promise<number> {
  if (!isSmsDaytime(now)) return 0;
  const campaign = await lock(tx, businessId, id);
  if (
    !campaign ||
    (campaign.status !== "SCHEDULED" && campaign.status !== "SENDING") ||
    campaign.send_at > now
  )
    return 0;
  const business = await tx.business.findFirst({
    select: { status: true },
    where: { id: businessId },
  });
  if (
    business?.status !== "APPROVED" ||
    (await stoppedByOmari(tx, businessId)) !== null
  )
    return 0;
  const where = { businessId_id: { businessId, id } };
  if (campaign.status === "SCHEDULED" || !campaign.started_at)
    await tx.campaign.update({
      data: { startedAt: campaign.started_at ?? now, status: "SENDING" },
      where,
    });

  const next = await tx.$queryRaw<
    {
      anonymised_at: Date | null;
      body: string;
      consent: string;
      customer_id: string;
      id: string;
      phone: string;
      segments: number;
    }[]
  >`
    SELECT r.id, r.customer_id, r.body, r.segments, c.phone,
      c.consent::text AS consent, c.anonymised_at
    FROM campaign_recipient r
    JOIN customer c ON c.business_id = r.business_id AND c.id = r.customer_id
    WHERE r.business_id = ${businessId}::uuid AND r.campaign_id = ${id}::uuid
      AND r.status = 'QUEUED'
    ORDER BY r.id LIMIT ${limit}
    FOR UPDATE OF r SKIP LOCKED`;

  let sent = 0;
  for (const person of next) {
    const one = { businessId_id: { businessId, id: person.id } };
    const skipped = person.anonymised_at
      ? ("GONE" as const)
      : person.consent === "GRANTED"
        ? null
        : ("CONSENT" as const);
    if (skipped) {
      await tx.campaignRecipient.update({
        data: { doneAt: now, skipped, status: "SKIPPED" },
        where: one,
      });
      continue;
    }
    const paid =
      campaign.own_account ||
      (await consumeCredits(
        tx,
        { businessId, credits: BigInt(person.segments), reference: person.id },
        "HOLD",
      ));
    if (!paid) {
      // What was set aside should always cover it; if it does not, stop
      // and say so rather than send what is not paid for.
      await tx.campaign.update({
        data: { pausedFor: "NO_CREDITS", status: "PAUSED" },
        where,
      });
      return sent;
    }
    await queueSms(tx, {
      businessId,
      customerId: person.customer_id,
      id: person.id,
      kind: "CAMPAIGN",
      ownAccount: campaign.own_account,
      senderId: campaign.sender_id,
      text: person.body,
      to: person.phone,
    });
    await tx.campaignRecipient.update({
      data: { doneAt: now, status: "SENT" },
      where: one,
    });
    sent++;
  }
  const waiting = await tx.campaignRecipient.count({
    where: { businessId, campaignId: id, status: "QUEUED" },
  });
  if (waiting === 0) await finish(tx, businessId, id, "DONE", now);
  return sent;
}

/**
 * The worker's turn: every campaign whose time has come, in a business
 * that may send, gets its next few recipients handed over. `limit` a
 * campaign a turn is the throttle.
 *
 * ponytail: the 50 longest-waiting campaigns a turn; a fairer order if
 * more than that ever send at once.
 */
export async function sendCampaigns(
  now: Date = new Date(),
  limit = 50,
  scope: { businessId?: string } = {},
): Promise<{ campaigns: number; sent: number }> {
  if (!isSmsDaytime(now)) return { campaigns: 0, sent: 0 };
  const due = await opsDb.$queryRaw<{ business_id: string; id: string }[]>`
    SELECT c.business_id, c.id FROM campaign c
    JOIN business b ON b.id = c.business_id
    LEFT JOIN business_settings s ON s.business_id = c.business_id
    WHERE c.status IN ('SCHEDULED', 'SENDING') AND c.send_at <= ${now}
      AND b.status = 'APPROVED' AND s.sms_paused_at IS NULL
      ${scope.businessId ? Prisma.sql`AND c.business_id = ${scope.businessId}::uuid` : Prisma.empty}
    ORDER BY c.send_at, c.id LIMIT 50`;
  let sent = 0;
  for (const campaign of due)
    sent += await withTenant(
      campaign.business_id,
      (tx) => sendBatch(tx, campaign.business_id, campaign.id, now, limit),
      undefined,
      // A batch is fifty people's worth of queries: on a slow day the usual
      // five seconds would undo it, and the next turn would do the same.
      25_000,
    );
  return { campaigns: due.length, sent };
}

type Stored = Prisma.CampaignGetPayload<object>;

/** Said where the words were, once retention has dropped them. */
const NOT_KEPT = "The words of this message are no longer kept";

const toRow = (
  campaign: Stored,
  sent: number,
  stopped: boolean,
): CampaignRow => ({
  createdAt: campaign.createdAt.toISOString(),
  finishedAt: campaign.finishedAt?.toISOString() ?? null,
  heldByOmari:
    stopped && campaign.status !== "DONE" && campaign.status !== "CANCELLED",
  id: campaign.id,
  pausedFor: campaign.pausedFor,
  recipients: campaign.recipients,
  sendAt: campaign.sendAt.toISOString(),
  sent,
  status: campaign.status,
  text: campaign.body === "" ? NOT_KEPT : campaign.body,
});

/** A campaign with what became of it. */
async function view(
  tx: Tx,
  businessId: string,
  id: string,
): Promise<CampaignView> {
  const campaign = await tx.campaign.findFirst({ where: { businessId, id } });
  if (!campaign) throw new AppError("NOT_FOUND", "no such campaign");
  const [counts] = await tx.$queryRaw<
    {
      cancelled: bigint;
      consent: bigint;
      delivered: bigint;
      failed: bigint;
      gone: bigint;
      sent: bigint;
      used: bigint;
      waiting: bigint;
    }[]
  >`
    SELECT
      count(*) FILTER (WHERE r.status = 'QUEUED') AS waiting,
      count(*) FILTER (WHERE r.status = 'SENT') AS sent,
      count(*) FILTER (WHERE m.status = 'DELIVERED') AS delivered,
      count(*) FILTER (WHERE m.status = 'FAILED') AS failed,
      count(*) FILTER (WHERE r.skipped = 'CONSENT') AS consent,
      count(*) FILTER (WHERE r.skipped = 'GONE') AS gone,
      count(*) FILTER (WHERE r.skipped = 'CANCELLED') AS cancelled,
      -- A message the provider refused got its credit back.
      coalesce(sum(r.segments) FILTER (
        WHERE r.status = 'SENT'
          AND NOT (m.status = 'FAILED' AND m.sent_at IS NULL)), 0)::bigint AS used
    FROM campaign_recipient r
    LEFT JOIN sms_message m ON m.business_id = r.business_id AND m.id = r.id
    WHERE r.business_id = ${businessId}::uuid AND r.campaign_id = ${id}::uuid`;
  const [stops] = await tx.$queryRaw<{ n: bigint }[]>`
    SELECT count(DISTINCT r.customer_id) AS n
    FROM campaign_recipient r
    JOIN consent_event e
      ON e.business_id = r.business_id AND e.customer_id = r.customer_id
    WHERE r.business_id = ${businessId}::uuid AND r.campaign_id = ${id}::uuid
      AND NOT e.granted AND e.occurred_at >= ${campaign.createdAt}`;
  const audience = zAudience.parse(campaign.audience);
  const branch =
    audience.kind === "BRANCH"
      ? await tx.branch.findFirst({
          select: { name: true },
          where: { businessId, id: audience.branchId },
        })
      : null;
  const product =
    audience.kind === "PRODUCT"
      ? await tx.product.findFirst({
          select: { name: true },
          where: { businessId, id: audience.productId },
        })
      : null;
  const by = await tx.membership.findFirst({
    select: { name: true, person: { select: { phone: true } } },
    where: { businessId, id: campaign.createdBy },
  });
  const example = await tx.campaignRecipient.findFirst({
    orderBy: { id: "asc" },
    select: { body: true },
    where: { businessId, campaignId: id },
  });
  const n = (value: bigint | undefined) => Number(value ?? 0n);
  return {
    ...toRow(
      campaign,
      n(counts?.sent),
      (await stoppedByOmari(tx, businessId)) !== null,
    ),
    audience: audienceWord(audience, {
      branch: branch?.name ?? null,
      product: product?.name ?? null,
    }),
    by: by ? (by.name ?? localPhone(by.person.phone)) : null,
    credits: {
      held: campaign.held.toString(),
      used: campaign.ownAccount ? "0" : (counts?.used ?? 0n).toString(),
    },
    example: example?.body === "" ? null : (example?.body ?? null),
    results: {
      delivered: n(counts?.delivered),
      failed: n(counts?.failed),
      optOuts: n(stops?.n),
      skipped: {
        cancelled: n(counts?.cancelled),
        consent: n(counts?.consent),
        gone: n(counts?.gone),
      },
      waiting: n(counts?.waiting),
    },
    sender: campaign.senderId ?? env.SMS_SENDER_ID,
  };
}

export const getCampaign = (
  session: Session,
  businessId: string,
  id: string,
): Promise<CampaignView> =>
  withActor(session, businessId, "campaign.manage", (tx) =>
    view(tx, businessId, id),
  );

/** A business's messages, newest first, 30 at a time. */
export const listCampaigns = (
  session: Session,
  businessId: string,
  after?: string,
): Promise<{ campaigns: CampaignRow[]; next: null | string }> =>
  withActor(session, businessId, "campaign.manage", async (tx) => {
    const rows = await tx.campaign.findMany({
      orderBy: { id: "desc" },
      take: pageSize(30) + 1,
      where: { businessId, ...(after ? { id: { lt: after } } : {}) },
    });
    const page = rows.slice(0, pageSize(30));
    const sent = await tx.campaignRecipient.groupBy({
      _count: true,
      by: ["campaignId"],
      where: {
        businessId,
        campaignId: { in: page.map((row) => row.id) },
        status: "SENT",
      },
    });
    const sentOf = new Map(sent.map((row) => [row.campaignId, row._count]));
    const stopped = (await stoppedByOmari(tx, businessId)) !== null;
    return {
      campaigns: page.map((row) =>
        toRow(row, sentOf.get(row.id) ?? 0, stopped),
      ),
      next: rows.length > pageSize(30) ? (page.at(-1)?.id ?? null) : null,
    };
  });

/**
 * Pauses a message that is going or waiting, carries on one that is
 * paused, or cancels one that is not over: those still waiting get
 * nothing and what was set aside for them is freed.
 */
export const changeCampaign = (
  session: Session,
  businessId: string,
  id: string,
  action: "cancel" | "pause" | "resume",
): Promise<CampaignView> =>
  withActor(session, businessId, "campaign.manage", async (tx, actor) => {
    const campaign = await lock(tx, businessId, id);
    if (!campaign) throw new AppError("NOT_FOUND", "no such campaign");
    const { status } = campaign;
    const live = status === "SCHEDULED" || status === "SENDING";
    const now = new Date();
    const where = { businessId_id: { businessId, id } };
    const refuse = () =>
      new AppError("CONFLICT", `a ${status} campaign cannot ${action}`);
    if (action === "pause") {
      if (!live) throw refuse();
      await tx.campaign.update({
        data: { pausedFor: "OWNER", status: "PAUSED" },
        where,
      });
    } else if (action === "resume") {
      if (status !== "PAUSED") throw refuse();
      requireTrading(actor);
      await tx.campaign.update({
        data: {
          pausedFor: null,
          status: campaign.send_at > now ? "SCHEDULED" : "SENDING",
        },
        where,
      });
    } else {
      if (!live && status !== "PAUSED") throw refuse();
      await tx.campaignRecipient.updateMany({
        data: { doneAt: now, skipped: "CANCELLED", status: "SKIPPED" },
        where: { businessId, campaignId: id, status: "QUEUED" },
      });
      await finish(tx, businessId, id, "CANCELLED", now);
    }
    await writeAudit(tx, {
      action: `campaign.${action === "cancel" ? "cancelled" : action === "pause" ? "paused" : "resumed"}`,
      actor: { id: actor.personId, type: "PERSON" },
      before: { status },
      realm: actor.via,
      resource: { id, type: "campaign" },
    });
    return view(tx, businessId, id);
  });

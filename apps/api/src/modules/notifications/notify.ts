import { Money, newId, type OperatorPermission, Quantity } from "@omari/core";

import type { Permission } from "../../platform/authz";
import { type Db, opsDb } from "../../platform/db";

/*
 * What becomes a notification. Each is made from an event the change
 * itself recorded, so nothing here can hold up or undo a sale, and an
 * event delivered twice is said once. Runs as omari_ops in the worker.
 */

interface Event {
  aggregateId: string;
  businessId: null | string;
  eventId: string;
  payload: unknown;
  type: string;
}

interface Notice {
  body: string;
  branchId?: string;
  /** Days it asks to be read; it is kept after, among the old ones. */
  days?: number;
  /** What makes it the same notice; the event's own id when absent. */
  key?: string;
  link: null | string;
  membershipId?: string;
  title: string;
}
interface ToBusiness extends Notice {
  permission: Permission;
}
interface ToConsole extends Notice {
  permission: OperatorPermission;
}

const DAY_MS = 86_400_000;
const cedis = (pesewas: bigint) => Money.format(Money.of(pesewas));

type Maker = (
  about: {
    businessId: string;
    id: string;
    /** The business's name. */
    name: string;
    payload: Record<string, string | null | undefined>;
  },
  db: Db,
) => Promise<{ business?: ToBusiness; console?: ToConsole }>;

const branchName = async (db: Db, businessId: string, id: string) =>
  (
    await db.branch.findFirst({
      select: { name: true },
      where: { businessId, id },
    })
  )?.name ?? "your branch";

const say = (made: Awaited<ReturnType<Maker>>) => Promise.resolve(made);

const MAKERS: Record<string, Maker> = {
  "business.approved": () =>
    say({
      business: {
        body: "You can now take mobile money without a limit.",
        link: "home",
        permission: "settings.business",
        title: "Your business is verified",
      },
    }),
  "business.needs_info": () =>
    say({
      business: {
        body: "Open Verify in the Omari app to see what is missing.",
        link: null,
        permission: "settings.business",
        title: "Omari needs a little more from you",
      },
    }),
  "business.rejected": () =>
    say({
      business: {
        body: "Contact Omari support to find out why.",
        link: "help",
        permission: "settings.business",
        title: "Your business could not be verified",
      },
    }),
  "business.submitted": ({ businessId, name }) =>
    say({
      console: {
        body: `${name} sent its verification details.`,
        link: `/console/verification/${businessId}`,
        permission: "verification.review",
        title: "A business to verify",
      },
    }),
  "business.suspended": () =>
    say({
      business: {
        body: "You can read your records. Contact Omari support.",
        link: "help",
        permission: "business.view",
        title: "Your business is suspended",
      },
    }),
  "campaign.finished": async ({ businessId, id }, db) => {
    const sent = await db.campaignRecipient.count({
      where: { businessId, campaignId: id, status: "SENT" },
    });
    return {
      business: {
        body: `It went to ${String(sent)} ${sent === 1 ? "customer" : "customers"}.`,
        link: `messages/${id}`,
        permission: "campaign.manage",
        title: "Your message has been sent",
      },
    };
  },
  "charge.paid": async ({ businessId, id, name }, db) => {
    const charge = await db.platformCharge.findFirst({
      select: { amount: true, credits: true, kind: true },
      where: { businessId, id },
    });
    if (!charge) return {};
    const texts = charge.kind !== "SUBSCRIPTION";
    const count = (charge.credits ?? 0).toLocaleString("en-GH");
    return {
      business: {
        body: texts
          ? `${count} texts are ready to use.`
          : "Thank you. Your next month is paid.",
        link: texts ? "texts" : "plan",
        permission: texts ? "sms_credits.buy" : "subscription.manage",
        title: `${cedis(charge.amount)} received`,
      },
      console: {
        body: `${name} paid for ${texts ? `${count} texts` : "its plan"}.`,
        link: "/console/revenue",
        permission: "payment.reconcile",
        title: `${cedis(charge.amount)} received`,
      },
    };
  },
  "device.waiting": () =>
    say({
      business: {
        body: "Approve it only if you know who has it.",
        link: "devices",
        permission: "device.manage",
        title: "A phone you removed wants to come back",
      },
    }),
  "ownership.transfer_requested": ({ businessId, name }) =>
    say({
      console: {
        body: `${name} is waiting for a change of owner.`,
        link: `/console/businesses/${businessId}`,
        permission: "verification.review",
        title: "A change of owner to confirm",
      },
    }),
  "payment.exception_raised": ({ businessId, id, name }) =>
    say({
      business: {
        body: "Open it to see what happened and what you can do.",
        link: `issues/${id}`,
        permission: "report.view_financial",
        title: "A payment needs a look",
      },
      console: {
        body: `At ${name}.`,
        link: `/console/exceptions/${businessId}/${id}`,
        permission: "payment.resolve",
        title: "A payment to resolve",
      },
    }),
  "payout.received": async ({ businessId, id }, db) => {
    const payout = await db.settlementBatch.findFirst({
      select: { amount: true },
      where: { businessId, id },
    });
    if (!payout) return {};
    return {
      business: {
        body: "Your mobile money sales are in your payout wallet.",
        link: `payouts/${id}`,
        permission: "report.view_financial",
        title: `${cedis(payout.amount)} paid out to you`,
      },
    };
  },
  "sale.completed": async ({ businessId, id }, db) => {
    // Only what nobody at the counter saw: a customer's own scan.
    const sale = await db.sale.findFirst({
      select: { branch: { select: { id: true, name: true } }, total: true },
      where: { businessId, id, source: "CUSTOMER_INITIATED" },
    });
    if (!sale) return {};
    return {
      business: {
        body: `A customer paid by scanning at ${sale.branch.name}. Say what it was for.`,
        branchId: sale.branch.id,
        days: 3,
        link: `sales/${id}`,
        permission: "sale.attach_details",
        title: `${cedis(sale.total)} received`,
      },
    };
  },
  "sender_id.approved": () =>
    say({
      business: {
        body: "Your texts now go out under it.",
        link: "sms",
        permission: "campaign.manage",
        title: "Your sender name is approved",
      },
    }),
  "sender_id.rejected": () =>
    say({
      business: {
        body: "Open Settings, Text messages, to see why and choose another.",
        link: "sms",
        permission: "campaign.manage",
        title: "Your sender name was not approved",
      },
    }),
  "sender_id.requested": ({ name }) =>
    say({
      console: {
        body: `From ${name}.`,
        link: "/console/sender-ids",
        permission: "sender.review",
        title: "A sender name to review",
      },
    }),
  "settlement_account.activated": () =>
    say({
      business: {
        body: "Payouts now go to it. If you did not change it, contact Omari at once.",
        link: "wallet",
        permission: "settlement.manage",
        title: "Your payout wallet is in use",
      },
    }),
  "settlement_account.rejected": () =>
    say({
      business: {
        body: "Payouts still go to the wallet you had.",
        link: "wallet",
        permission: "settlement.manage",
        title: "Your new payout wallet was not approved",
      },
    }),
  "settlement_account.review_needed": ({ businessId, id, name }) =>
    say({
      console: {
        body: `${name} asked to be paid somewhere else.`,
        link: `/console/wallets/${businessId}/${id}`,
        permission: "wallet.review",
        title: "A wallet change to review",
      },
    }),
  "staff.joined": async ({ businessId, id }, db) => {
    const member = await db.membership.findFirst({
      select: { name: true, role: true },
      where: { businessId, id },
    });
    if (!member) return {};
    return {
      business: {
        body: `As ${member.role === "STOCK_KEEPER" ? "stock keeper" : member.role.toLowerCase()}.`,
        link: "staff",
        permission: "staff.manage",
        title: `${member.name ?? "Someone you invited"} joined`,
      },
    };
  },
  "stock.below_threshold": async ({ businessId, id, payload }, db) => {
    const branchId = payload.branchId ?? "";
    const variant = await db.variant.findFirst({
      select: { name: true, product: { select: { name: true } } },
      where: { businessId, id },
    });
    if (!variant) return {};
    const left = BigInt(payload.onHand ?? "0");
    const name = variant.name
      ? `${variant.product.name}, ${variant.name}`
      : variant.product.name;
    return {
      business: {
        body: `${left > 0n ? `${Quantity.format(Quantity.of(left))} left` : "None left"} at ${await branchName(db, businessId, branchId)}.`,
        branchId,
        days: 7,
        // Said once a day, however often it is topped up and sold down.
        key: `low:${id}:${branchId}:${new Date().toISOString().slice(0, 10)}`,
        link: "stock",
        permission: "stock.receive",
        title: `${name} is running low`,
      },
    };
  },
  "payment_account.asked": ({ payload }) =>
    say({
      business: {
        body:
          payload.mode === "OWN"
            ? "Add your Paystack or Hubtel account to take mobile money. Cash still works."
            : "Omari asks you to add your own Paystack or Hubtel account. Payments go on as before until you do.",
        days: 60,
        link: "payment-account",
        permission: "settlement.manage",
        title: "Add your payment account",
      },
    }),
  "stock.transfer_sent": async ({ businessId, id, payload }, db) => {
    const [from, to] = [payload.fromBranchId ?? "", payload.toBranchId ?? ""];
    return {
      business: {
        body: `From ${await branchName(db, businessId, from)}. Count it in when it arrives.`,
        branchId: to,
        days: 14,
        link: `stock/transfers/${id}`,
        permission: "transfer.receive",
        title: `Stock is on its way to ${await branchName(db, businessId, to)}`,
      },
    };
  },
  "subscription.invoiced": async ({ businessId, id }, db) => {
    const charge = await db.platformCharge.findFirst({
      select: { amount: true },
      where: { businessId, id },
    });
    if (!charge) return {};
    return {
      business: {
        body: `${cedis(charge.amount)} for your next month on Omari.`,
        link: "plan",
        permission: "subscription.manage",
        title: "Your plan is ready to pay",
      },
    };
  },
  "subscription.past_due": () =>
    say({
      business: {
        body: "Pay soon to keep mobile money and messages to customers.",
        link: "plan",
        permission: "subscription.manage",
        title: "Your plan was not paid",
      },
    }),
  "subscription.suspended": () =>
    say({
      business: {
        body: "Pay your plan and they come back at once. Cash and credit still work.",
        link: "plan",
        permission: "subscription.manage",
        title: "Mobile money and messages are off",
      },
    }),
  "support.answered": ({ payload }) =>
    say({
      business: {
        body: "Open Support to read it.",
        link: "help",
        permission: "business.view",
        title: "Omari answered you",
        ...(payload.membershipId ? { membershipId: payload.membershipId } : {}),
      },
    }),
  "support.asked": ({ name }) =>
    say({
      console: {
        body: `From ${name}.`,
        link: "/console/support",
        permission: "merchant.read",
        title: "A message to answer",
      },
    }),
};

/** The events that someone is told about. */
export const NOTIFY_EVENTS = Object.keys(MAKERS);

/** Tells whoever an event concerns. Returns how many notices it made. */
export async function notifyFromEvent(
  event: Event,
  db: Db = opsDb,
): Promise<number> {
  const make = MAKERS[event.type];
  const { businessId } = event;
  if (!make || !businessId) return 0;
  const business = await db.business.findUnique({
    select: { name: true },
    where: { id: businessId },
  });
  if (!business) return 0;
  const made = await make(
    {
      businessId,
      id: event.aggregateId,
      name: business.name,
      payload: (event.payload ?? {}) as Record<string, string>,
    },
    db,
  );
  const rows = [
    { notice: made.business, realm: "BUSINESS" },
    { notice: made.console, realm: "CONSOLE" },
  ].flatMap(({ notice, realm }) =>
    notice
      ? [
          {
            body: notice.body.slice(0, 300),
            branchId: notice.branchId ?? null,
            businessId,
            expiresAt: new Date(Date.now() + (notice.days ?? 30) * DAY_MS),
            id: newId(),
            key: notice.key ?? event.eventId,
            kind: event.type,
            link: notice.link,
            membershipId: notice.membershipId ?? null,
            permission: notice.permission,
            realm,
            title: notice.title.slice(0, 160),
          },
        ]
      : [],
  );
  if (rows.length === 0) return 0;
  return (
    await db.notification.createMany({ data: rows, skipDuplicates: true })
  ).count;
}

/** How long a notification is kept to look back at, once its time is past. */
const KEPT_DAYS = 90;

/** Drops what is long past its time; who had read it goes with it. */
export const sweepNotifications = async (db: Db = opsDb): Promise<number> =>
  (
    await db.notification.deleteMany({
      where: {
        expiresAt: { lt: new Date(Date.now() - KEPT_DAYS * DAY_MS) },
      },
    })
  ).count;

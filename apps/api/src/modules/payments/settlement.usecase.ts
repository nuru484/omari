import {
  AppError,
  type BusinessStatus,
  maskWallet,
  newId,
  type OtpSent,
  type PayerNetwork,
  SETTLEMENT_IN_FLIGHT,
  type SettlementAccountView,
  type WalletView,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { hashToken } from "../../platform/auth";
import { requireTrading, withActor } from "../../platform/authz";
import { opsDb, type Tx, withTenant } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { appendEvent } from "../../platform/outbox";
import { sendSms } from "../../platform/sms";
import { checkOtp, issueOtp, otpError } from "../identity";
import {
  collectionProvider,
  defaultProvider,
  providerByKey,
} from "./infra/providers";

/*
 * Settlement accounts (design 7.12): where a business is paid out. A
 * wallet and its payee at the provider are never edited (INV-8). Changing
 * the wallet makes a new account, which proves its number, is checked by a
 * person at Omari, cools, and only then takes payments; the old one takes
 * no new ones and retires once nothing is still on its way to it.
 */

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Only the owner sees or changes where the money goes. */
const OWNER = "settlement.manage";

const ACCOUNT = {
  accountName: true,
  activatedAt: true,
  activatesAt: true,
  createdAt: true,
  id: true,
  msisdn: true,
  network: true,
  reviewNote: true,
  status: true,
} satisfies Prisma.SettlementAccountSelect;

const toView = (
  row: Prisma.SettlementAccountGetPayload<{ select: typeof ACCOUNT }>,
): SettlementAccountView => ({
  accountName: row.accountName,
  activatesAt: row.activatesAt?.toISOString() ?? null,
  id: row.id,
  network: row.network,
  reviewNote: row.reviewNote,
  status: row.status,
  wallet: maskWallet(row.msisdn),
});

/** A business's wallet as it stands. */
export async function readWallet(
  tx: Tx,
  businessId: string,
): Promise<WalletView> {
  const rows = await tx.settlementAccount.findMany({
    orderBy: { createdAt: "desc" },
    select: ACCOUNT,
    take: 20,
    where: {
      businessId,
      status: {
        in: ["ACTIVE", "REJECTED", "CANCELLED", ...SETTLEMENT_IN_FLIGHT],
      },
    },
  });
  const active = rows.find((row) => row.status === "ACTIVE");
  const pending = rows.find((row) => SETTLEMENT_IN_FLIGHT.includes(row.status));
  // What became of the last change, until another is asked for.
  const [newest] = rows;
  const last = !pending && newest?.status === "REJECTED" ? newest : undefined;
  return {
    active: active ? toView(active) : null,
    last: last ? toView(last) : null,
    pending: pending ? toView(pending) : null,
  };
}

export const walletView = (
  session: Session,
  businessId: string,
): Promise<WalletView> =>
  withActor(session, businessId, OWNER, (tx) => readWallet(tx, businessId));

/**
 * The wallet a new payment through Omari's account goes to, with its payee
 * and who made it: fixed on the attempt when the attempt is made. A
 * business with no wallet in use, or meant to use only an account of its
 * own, takes no digital payment this way.
 */
export async function activeDestination(
  tx: Tx,
  businessId: string,
): Promise<{ id: string; provider: string; providerPayeeCode: string }> {
  const account = await tx.settlementAccount.findFirst({
    select: { id: true, provider: true, providerPayeeCode: true },
    where: {
      business: { collectionMode: { not: "OWN" } },
      businessId,
      status: "ACTIVE",
    },
  });
  if (!account?.providerPayeeCode)
    throw new AppError(
      "NO_ACTIVE_SETTLEMENT_ACCOUNT",
      `business ${businessId}`,
    );
  return {
    id: account.id,
    provider: account.provider,
    providerPayeeCode: account.providerPayeeCode,
  };
}

/**
 * A business is paid from the day it signs up (design 7.2), so its wallet
 * starts while it is still unverified; one that was stopped or closed
 * starts nothing.
 */
const TAKES_PAYOUTS: ReadonlySet<BusinessStatus> = new Set([
  "DRAFT",
  "SUBMITTED",
  "IN_REVIEW",
  "NEEDS_INFO",
  "APPROVED",
]);

/**
 * Opens the first settlement account of a business, for the number its
 * owner signed up with, in the transaction that starts it. That number was
 * proved by the code texted to it, so it waits for nothing: the worker
 * makes its payee and starts it. Does nothing for a business that already
 * has an account.
 */
export async function openFirstAccount(
  tx: Tx,
  businessId: string,
  now: Date = new Date(),
): Promise<void> {
  const [has, application] = [
    await tx.settlementAccount.count({ where: { businessId } }),
    await tx.verificationCase.findUnique({
      select: {
        walletMsisdn: true,
        walletNetwork: true,
        walletVerifiedAt: true,
      },
      where: { businessId },
    }),
  ];
  if (
    has > 0 ||
    !application?.walletMsisdn ||
    !application.walletNetwork ||
    !application.walletVerifiedAt
  )
    return;
  const id = newId();
  await tx.settlementAccount.create({
    data: {
      activatesAt: now,
      businessId,
      codeConfirmedAt: application.walletVerifiedAt,
      id,
      msisdn: application.walletMsisdn,
      network: application.walletNetwork,
      provider: defaultProvider(),
      status: "COOLING",
    },
  });
  await tx.settlementAccountCheck.create({
    data: {
      accountId: id,
      businessId,
      detail:
        "The code texted to the wallet's number came back, when its owner signed up.",
      id: newId(),
      kind: "OTP",
      passed: true,
    },
  });
}

/**
 * The name the network holds for a wallet, as the provider tells it. A
 * provider that cannot look names up gives none, like a network that has
 * none; one that does not answer throws.
 */
export async function nameOfWallet(wallet: {
  msisdn: string;
  network: PayerNetwork;
}): Promise<{ accountName: null | string }> {
  const provider = collectionProvider();
  return provider.resolveWallet
    ? provider.resolveWallet(wallet)
    : { accountName: null };
}

/**
 * The owner asks to change the payout wallet (design 7.12): a code is
 * texted to the new wallet's number, so only someone holding that phone
 * can put it forward. One change is on its way at a time; asking again
 * before the code came back replaces the one asked for. The route demands
 * a fresh step-up code first.
 */
export async function requestWalletChange(
  session: Session,
  businessId: string,
  wallet: { msisdn: string; network: PayerNetwork },
): Promise<OtpSent> {
  const shop = await withActor(
    session,
    businessId,
    OWNER,
    async (tx, actor) => {
      requireTrading(actor);
      const { active, pending } = await findStanding(tx, businessId);
      if (active?.msisdn === wallet.msisdn && active.network === wallet.network)
        throw new AppError("CONFLICT", "that wallet is the one already in use");
      if (pending && pending.status !== "PENDING_CODE")
        throw new AppError("CONFLICT", "a wallet change is already on its way");
      if (pending)
        await tx.settlementAccount.update({
          data: { status: "CANCELLED" },
          where: { businessId_id: { businessId, id: pending.id } },
        });
      const id = newId();
      await tx.settlementAccount.create({
        data: {
          businessId,
          id,
          msisdn: wallet.msisdn,
          network: wallet.network,
          provider: defaultProvider(),
          requestedBy: actor.membershipId,
          status: "PENDING_CODE",
        },
      });
      await writeAudit(tx, {
        action: "wallet.change_requested",
        actor: { id: actor.personId, type: "PERSON" },
        after: { network: wallet.network, wallet: maskWallet(wallet.msisdn) },
        realm: actor.via,
        resource: { id, type: "settlement_account" },
      });
      const business = await tx.business.findUniqueOrThrow({
        select: { name: true },
        where: { id: businessId },
      });
      return business.name.slice(0, 30);
    },
  );
  return issueOtp({
    clientHash: hashToken(session.personId),
    phone: wallet.msisdn,
    purpose: "WALLET",
    sms: (code) =>
      `Omari code: ${code}. It makes this number the payout wallet for ${shop}. Not you? Ignore this message.`,
  });
}

const findStanding = async (tx: Tx, businessId: string) => {
  const rows = await tx.settlementAccount.findMany({
    select: { id: true, msisdn: true, network: true, status: true },
    where: {
      businessId,
      status: { in: ["ACTIVE", ...SETTLEMENT_IN_FLIGHT] },
    },
  });
  return {
    active: rows.find((row) => row.status === "ACTIVE"),
    pending: rows.find((row) => row.status !== "ACTIVE"),
  };
};

/**
 * The code texted to the new wallet came back. The provider is asked what
 * name the network holds for the wallet, where it can say, and the change
 * goes to Omari's review queue with both on record. A wrong code spends a
 * try and changes nothing else.
 */
export async function confirmWalletChange(
  session: Session,
  businessId: string,
  code: string,
): Promise<WalletView> {
  const asked = await withActor(session, businessId, OWNER, async (tx) => {
    const { pending } = await findStanding(tx, businessId);
    if (pending?.status !== "PENDING_CODE")
      throw new AppError("NOT_FOUND", "no wallet is waiting for its code");
    return pending;
  });
  // Outside any transaction, like every call to a provider. No answer is
  // not a refusal: the reviewer is told the name could not be asked for.
  const name = await nameOfWallet(asked).then(
    (found) => ({ asked: true, name: found.accountName }),
    (error: unknown) => {
      reportError(error, { accountId: asked.id }, "wallet name check failed");
      return { asked: false, name: null };
    },
  );

  const result = await withActor(
    session,
    businessId,
    OWNER,
    async (tx, actor) => {
      requireTrading(actor);
      // A wrong code is returned, not thrown: the spent try must commit.
      const verdict = await checkOtp(tx, asked.msisdn, "WALLET", code);
      if (verdict !== "OK") return { verdict };
      const now = new Date();
      const moved = await tx.settlementAccount.updateMany({
        data: {
          accountName: name.name,
          codeConfirmedAt: now,
          status: "PENDING_REVIEW",
        },
        where: { businessId, id: asked.id, status: "PENDING_CODE" },
      });
      if (moved.count !== 1)
        throw new AppError("CONFLICT", "that wallet change is no longer open");
      await tx.settlementAccountCheck.createMany({
        data: [
          {
            accountId: asked.id,
            businessId,
            detail: "The code texted to the wallet's number came back.",
            id: newId(),
            kind: "OTP",
            passed: true,
          },
          {
            accountId: asked.id,
            businessId,
            detail: name.name
              ? `The network holds this wallet in the name ${name.name}.`
              : name.asked
                ? "The network gave no name for this wallet."
                : "The provider could not be asked for the wallet's name.",
            id: newId(),
            kind: "NAME_CHECK",
            passed: name.name !== null,
          },
        ],
      });
      await writeAudit(tx, {
        action: "wallet.change_code_confirmed",
        actor: { id: actor.personId, type: "PERSON" },
        realm: actor.via,
        resource: { id: asked.id, type: "settlement_account" },
      });
      await appendEvent(tx, {
        aggregateId: asked.id,
        aggregateType: "settlement_account",
        payload: { accountId: asked.id, businessId },
        type: "settlement_account.review_needed",
      });
      return { verdict, view: await readWallet(tx, businessId) };
    },
  );
  if (result.verdict !== "OK") throw otpError(result.verdict);
  return result.view;
}

/** The owner gives up a change that has not started taking payments. */
export const cancelWalletChange = (
  session: Session,
  businessId: string,
): Promise<WalletView> =>
  withActor(session, businessId, OWNER, async (tx, actor) => {
    const { pending } = await findStanding(tx, businessId);
    if (!pending) throw new AppError("NOT_FOUND", "no wallet change to cancel");
    await tx.settlementAccount.update({
      data: { status: "CANCELLED" },
      where: { businessId_id: { businessId, id: pending.id } },
    });
    await writeAudit(tx, {
      action: "wallet.change_cancelled",
      actor: { id: actor.personId, type: "PERSON" },
      before: { status: pending.status },
      realm: actor.via,
      resource: { id: pending.id, type: "settlement_account" },
    });
    return readWallet(tx, businessId);
  });

/** The owner's own number, for a notice about their business's wallet. */
const ownerPhone = async (tx: Tx, businessId: string) =>
  (
    await tx.membership.findFirst({
      select: { person: { select: { phone: true } } },
      where: { businessId, role: "OWNER", status: "ACTIVE" },
    })
  )?.person.phone;

/** Texts each number once; a notice that cannot be sent never undoes the change it tells of. */
async function notify(numbers: (string | undefined)[], text: string) {
  for (const to of new Set(numbers.filter((n): n is string => Boolean(n))))
    await sendSms({ text, to }).catch((error: unknown) => {
      reportError(error, {}, "wallet notice not sent");
    });
}

/**
 * Starts every account whose wait is over (design 7.12). For each: its
 * payee is made at the provider, outside any transaction, and kept; then,
 * in one transaction, the account in use takes no more payments and the
 * new one does. An account whose payee was made but whose start failed is
 * picked up again with that payee: none is ever made twice or edited. One
 * that fails is left for the next round, and never stops the others.
 */
export async function activateDue(
  now: Date = new Date(),
  only?: { businessId: string },
): Promise<{ activated: number; failed: number }> {
  const due = await opsDb.settlementAccount.findMany({
    orderBy: { activatesAt: "asc" },
    select: {
      business: { select: { name: true, status: true } },
      businessId: true,
      id: true,
      msisdn: true,
      network: true,
      provider: true,
      providerPayeeCode: true,
    },
    take: 100,
    where: {
      // A shop meant to use its own account needs no payee at Omari's.
      business: { collectionMode: { not: "OWN" } },
      activatesAt: { lte: now },
      status: "COOLING",
      ...(only ? { businessId: only.businessId } : {}),
    },
  });
  let activated = 0;
  let failed = 0;
  for (const account of due) {
    const { businessId, id } = account;
    // A suspended or closed business gets no new wallet while it is so.
    if (!TAKES_PAYOUTS.has(account.business.status)) continue;
    try {
      if (!account.providerPayeeCode) {
        const provider = providerByKey(account.provider);
        if (!provider) throw new Error(`no ${account.provider} to pay it`);
        const { payeeCode } = await provider.createPayee({
          businessName: account.business.name,
          msisdn: account.msisdn,
          network: account.network,
        });
        await withTenant(businessId, (tx) =>
          tx.settlementAccount.updateMany({
            data: { providerPayeeCode: payeeCode },
            where: {
              businessId,
              id,
              providerPayeeCode: null,
              status: "COOLING",
            },
          }),
        );
      }
      const notice = await withTenant(businessId, async (tx) => {
        const old = await tx.settlementAccount.findFirst({
          select: { id: true, msisdn: true },
          where: { businessId, status: "ACTIVE" },
        });
        if (old)
          await tx.settlementAccount.update({
            data: { status: "RETIRING" },
            where: { businessId_id: { businessId, id: old.id } },
          });
        const moved = await tx.settlementAccount.updateMany({
          data: { activatedAt: now, status: "ACTIVE" },
          where: { businessId, id, status: "COOLING" },
        });
        // Cancelled a moment ago: nothing starts, and the old one stays.
        if (moved.count !== 1) throw new Cancelled();
        await writeAudit(tx, {
          action: "settlement_account.activated",
          actor: { id: null, type: "SYSTEM" },
          after: {
            network: account.network,
            wallet: maskWallet(account.msisdn),
          },
          ...(old ? { before: { replaced: old.id } } : {}),
          realm: "SYSTEM",
          resource: { id, type: "settlement_account" },
        });
        await appendEvent(tx, {
          aggregateId: id,
          aggregateType: "settlement_account",
          payload: { accountId: id, businessId, replaced: old?.id ?? null },
          type: "settlement_account.activated",
        });
        return { old: old?.msisdn, owner: await ownerPhone(tx, businessId) };
      });
      activated++;
      const shop = account.business.name.slice(0, 30);
      await notify(
        [notice.owner, account.msisdn, notice.old],
        `Omari: payouts for ${shop} now go to the wallet ${maskWallet(account.msisdn)}. Not you? Contact Omari support at once.`,
      );
    } catch (error) {
      if (error instanceof Cancelled) continue;
      failed++;
      reportError(error, { accountId: id, businessId }, "wallet not started");
    }
  }
  return { activated, failed };
}

class Cancelled extends Error {}

/**
 * Retires each replaced account once no money is still on its way to it
 * (design 7.12): no payment waiting on the customer or the provider, and
 * none paid that the provider has not yet paid out. A payee with money
 * still to come stays as it is.
 */
export async function retireFinished(
  now: Date = new Date(),
  only?: { businessId: string },
): Promise<number> {
  const retiring = await opsDb.settlementAccount.findMany({
    select: { businessId: true, id: true },
    take: 500,
    where: {
      attempts: {
        none: {
          OR: [
            { status: { in: ["CREATED", "PENDING", "UNKNOWN"] } },
            { settlementStatus: { not: "SETTLED" }, status: "SUCCEEDED" },
          ],
        },
      },
      status: "RETIRING",
      ...(only ? { businessId: only.businessId } : {}),
    },
  });
  for (const { businessId, id } of retiring)
    await withTenant(businessId, async (tx) => {
      await tx.settlementAccount.updateMany({
        data: { retiredAt: now, status: "RETIRED" },
        where: { businessId, id, status: "RETIRING" },
      });
      await writeAudit(tx, {
        action: "settlement_account.retired",
        actor: { id: null, type: "SYSTEM" },
        realm: "SYSTEM",
        resource: { id, type: "settlement_account" },
      });
    });
  return retiring.length;
}

/**
 * What an operator's approval sets going: the wait before the new wallet
 * takes payments, and a notice to the owner and to the wallet in use, so a
 * change nobody asked for is seen while it can still be stopped.
 */
export async function noticeOfApproval(
  businessId: string,
  accountId: string,
): Promise<void> {
  const told = await withTenant(businessId, async (tx) => {
    const account = await tx.settlementAccount.findFirst({
      select: {
        activatesAt: true,
        business: { select: { name: true } },
        msisdn: true,
      },
      where: { businessId, id: accountId },
    });
    const old = await tx.settlementAccount.findFirst({
      select: { msisdn: true },
      where: { businessId, status: "ACTIVE" },
    });
    return { account, old, owner: await ownerPhone(tx, businessId) };
  });
  if (!told.account?.activatesAt) return;
  const at = told.account.activatesAt;
  const when = `${String(at.getUTCDate())}/${String(at.getUTCMonth() + 1)} at ${String(at.getUTCHours()).padStart(2, "0")}:${String(at.getUTCMinutes()).padStart(2, "0")}`;
  await notify(
    [told.owner, told.old?.msisdn],
    `Omari: the payout wallet for ${told.account.business.name.slice(0, 30)} will change to ${maskWallet(told.account.msisdn)} on ${when}. Not you? Contact Omari support at once.`,
  );
}

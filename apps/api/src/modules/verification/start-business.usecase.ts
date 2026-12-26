import {
  AppError,
  type BusinessCategory,
  merchantCode,
  newId,
  type PayerNetwork,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { isUniqueViolation, withTenant } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { setting } from "../../platform/settings";
import { termsInForce } from "../legal";
import { activateDue, nameOfWallet, openFirstAccount } from "../payments";

const DAY_MS = 86_400_000;
/** What the one branch a new business has is called until its owner names it. */
const FIRST_BRANCH = "Main branch";

/**
 * Starts a business, with the person as its owner, ready to trade (design
 * 7.2, D13 as changed on 19 Dec 2026): a name, a category and the network of
 * the owner's own number are all it asks. That number was proved by the
 * code texted to it at sign-up, so it is the payout wallet from the first
 * day, and the business's first branch is made for it. Verification details
 * fall due after the days of grace; until Omari has verified the business,
 * what it takes by mobile money is capped.
 *
 * A person sends one business's details before starting another, so a
 * retried request cannot leave two. Owning several businesses is allowed
 * and flagged for the reviewer at submission.
 */
export async function startBusiness(
  session: { personId: string; phone: string; via: "APP" | "WEB" },
  details: {
    category: BusinessCategory;
    name: string;
    network: PayerNetwork;
    termsVersion: string;
  },
): Promise<{ businessId: string }> {
  const { personId, phone } = session;
  const { network, termsVersion, ...business } = details;
  const graceDays = await setting("verification.grace_days");
  const ownAccount = (await setting("pay.new_business_own_account")) === 1;
  const businessId = await create();
  // Outside any transaction, like every call to a provider, and never in
  // the way of signing up: the worker starts the wallet if this cannot, and
  // a name that could not be asked for is said so to the reviewer.
  await activateDue(new Date(), { businessId }).catch((error: unknown) => {
    reportError(error, { businessId }, "first wallet not started");
  });
  await noteWalletName(businessId, { msisdn: phone, network });
  return { businessId };

  async function create(): Promise<string> {
    // A merchant code is random; on the rare clash, draw another.
    for (let draw = 0; ; draw++) {
      const id = newId();
      try {
        await withTenant(id, async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.person_id', ${personId}, true)`;
          // Two requests from one person wait for each other here.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${personId}, 0))`;
          const drafting = await tx.membership.count({
            where: { business: { status: "DRAFT" }, personId, role: "OWNER" },
          });
          if (drafting > 0)
            throw new AppError(
              "CONFLICT",
              "person already has an unverified business",
            );
          if (termsVersion !== (await termsInForce(tx)))
            throw new AppError("TERMS_CHANGED", `not ${termsVersion}`);
          // Someone Omari has turned away sends their details before they
          // sell again: no days of grace a second time.
          const turnedAway = await tx.membership.count({
            where: {
              business: { status: "REJECTED" },
              personId,
              role: "OWNER",
            },
          });
          const now = new Date();
          const grace = turnedAway > 0 ? 0 : graceDays * DAY_MS;
          await tx.business.create({
            data: {
              ...business,
              collectionMode: ownAccount ? "OWN" : "OMARI",
              id,
              merchantCode: merchantCode(),
              verificationDueAt: new Date(now.getTime() + grace),
            },
          });
          await tx.membership.create({
            data: { businessId: id, id: newId(), personId, role: "OWNER" },
          });
          await tx.branch.create({
            data: { businessId: id, id: newId(), name: FIRST_BRANCH },
          });
          await tx.verificationCase.create({
            data: {
              businessId: id,
              termsAcceptedAt: now,
              termsVersion,
              walletMsisdn: phone,
              walletNetwork: network,
              walletVerifiedAt: now,
            },
          });
          await tx.verificationCheck.create({
            data: {
              businessId: id,
              detail:
                "The wallet is the owner's own number, proved by the code texted to it at sign-up.",
              id: newId(),
              kind: "WALLET_OTP",
              passed: true,
            },
          });
          await tx.businessSettings.create({ data: { businessId: id } });
          await openFirstAccount(tx, id, now);
          await writeAudit(tx, {
            action: "business.created",
            actor: { id: personId, type: "PERSON" },
            after: { ...business, network, termsVersion },
            realm: session.via,
            resource: { id, type: "business" },
          });
        });
        return id;
      } catch (error) {
        if (!isUniqueViolation(error) || draw >= 4) throw error;
      }
    }
  }
}

/**
 * Asks the provider what name the network holds for the wallet, where it
 * can say, so whoever reviews the business can compare it with the Ghana
 * Card. No answer is not a refusal.
 */
async function noteWalletName(
  businessId: string,
  wallet: { msisdn: string; network: PayerNetwork },
): Promise<void> {
  const name = await nameOfWallet(wallet).then(
    (found) => ({ asked: true, name: found.accountName }),
    (error: unknown) => {
      reportError(error, { businessId }, "wallet name check failed");
      return { asked: false, name: null };
    },
  );
  await withTenant(businessId, (tx) =>
    tx.verificationCheck.create({
      data: {
        businessId,
        detail: name.name
          ? `The network holds this wallet in the name ${name.name}.`
          : name.asked
            ? "The network gave no name for this wallet."
            : "The provider could not be asked for the wallet's name.",
        id: newId(),
        kind: "WALLET_NAME",
        passed: name.name !== null,
      },
    }),
  ).catch((error: unknown) => {
    reportError(error, { businessId }, "wallet name not noted");
  });
}

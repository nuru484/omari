import {
  AppError,
  newId,
  type OnboardingView,
  type OtpSent,
  type PayerNetwork,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { hashToken } from "../../platform/auth";
import { withActor } from "../../platform/authz";
import { reportError } from "../../platform/logging";
import { resolveWallet } from "../payments";
import { checkOtp, issueOtp, otpError } from "../identity";
import { changeStep, readApplication, type Session } from "./application";

/**
 * Names the wallet payouts will go to and texts a code to its number, so
 * only someone holding that phone can attach it (design 7.2, step 6). A
 * changed wallet is unconfirmed until its own code comes back. Asking again
 * with the same number sends a fresh code.
 *
 * The wallet lives on the application until the business is approved,
 * when it becomes its first settlement account (design 7.12).
 */
export async function setWallet(
  session: Session,
  businessId: string,
  wallet: { msisdn: string; network: PayerNetwork },
): Promise<OtpSent> {
  const view = await changeStep(
    session,
    businessId,
    "WALLET",
    "verification.wallet_set",
    async (tx) => {
      await tx.verificationCase.update({
        data: {
          walletMsisdn: wallet.msisdn,
          walletNetwork: wallet.network,
          walletVerifiedAt: null,
        },
        where: { businessId },
      });
      return { after: { network: wallet.network } };
    },
  );
  const shop = view.business.name.slice(0, 30);
  return issueOtp({
    clientHash: hashToken(session.personId),
    phone: wallet.msisdn,
    purpose: "WALLET",
    sms: (code) =>
      `Omari code: ${code}. It makes this number the payout wallet for ${shop}. Not you? Ignore this message.`,
  });
}

/**
 * Confirms the wallet with the code texted to its number. The provider is
 * asked what name the network holds for the wallet, where it can say, so
 * whoever reviews the application can compare it with the Ghana Card.
 */
export async function verifyWallet(
  session: Session,
  businessId: string,
  code: string,
): Promise<OnboardingView> {
  const wallet = await withActor(
    session,
    businessId,
    "business.onboard",
    async (tx) => (await readApplication(tx, businessId)).wallet,
  );
  // Outside any transaction, like every call to a provider. No answer is
  // not a refusal: the reviewer is told the name could not be asked for.
  const name = wallet
    ? await resolveWallet(wallet).then(
        (found) => ({ asked: true, name: found.accountName }),
        (error: unknown) => {
          reportError(error, { businessId }, "wallet name check failed");
          return { asked: false, name: null };
        },
      )
    : { asked: false, name: null };
  const result = await withActor(
    session,
    businessId,
    "business.onboard",
    async (tx, actor) => {
      const before = await readApplication(tx, businessId);
      if (!before.editable.includes("WALLET"))
        throw new AppError("APPLICATION_LOCKED", "WALLET is not open");
      if (!before.wallet) throw new AppError("OTP_INVALID", "no wallet set");
      // A wrong code is returned, not thrown: the spent try must commit.
      const verdict = await checkOtp(tx, before.wallet.msisdn, "WALLET", code);
      if (verdict !== "OK") return { verdict };
      await tx.verificationCase.update({
        data: { walletVerifiedAt: new Date() },
        where: { businessId },
      });
      await tx.verificationCheck.create({
        data: {
          businessId,
          detail: "The code texted to the wallet's number came back.",
          id: newId(),
          kind: "WALLET_OTP",
          passed: true,
        },
      });
      await tx.verificationCheck.create({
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
      });
      await writeAudit(tx, {
        action: "verification.wallet_confirmed",
        actor: { id: actor.personId, type: "PERSON" },
        realm: actor.via,
        resource: { id: businessId, type: "business" },
      });
      return { verdict, view: await readApplication(tx, businessId) };
    },
  );
  if (result.verdict !== "OK") throw otpError(result.verdict);
  return result.view;
}

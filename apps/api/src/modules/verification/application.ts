import {
  AppError,
  type DocumentKind,
  editableSteps,
  maskGhanaCard,
  missingSteps,
  ONBOARDING_STEPS,
  type OnboardingStep,
  type OnboardingView,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { type Actor, withActor } from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { openField } from "../../platform/field-crypto";
import { firstBranch, readBusiness } from "../businesses";

const isStep = (text: string): text is OnboardingStep =>
  (ONBOARDING_STEPS as readonly string[]).includes(text);

/** A business's application as its owner sees it, read in the caller's transaction. */
export async function readApplication(
  tx: Tx,
  businessId: string,
): Promise<OnboardingView> {
  const business = await readBusiness(tx, businessId);
  const branch = await firstBranch(tx, businessId);
  const record = await tx.verificationCase.findUniqueOrThrow({
    where: { businessId },
  });
  const current = await tx.verificationDocument.findMany({
    distinct: ["kind"],
    select: { kind: true },
    where: { businessId, replacedAt: null },
  });
  const documents: DocumentKind[] = current.map(({ kind }) => kind);
  const wallet =
    record.walletMsisdn && record.walletNetwork
      ? {
          msisdn: record.walletMsisdn,
          network: record.walletNetwork,
          verified: record.walletVerifiedAt !== null,
        }
      : null;
  return {
    branch: branch && {
      digitalAddress: branch.digitalAddress,
      location: branch.location,
      name: branch.name,
      point: branch.point,
    },
    business,
    documents,
    editable: editableSteps(
      business.status,
      record.reopenedSteps.filter(isStep),
    ),
    ghanaCard:
      record.ghanaCardEnc === null
        ? null
        : maskGhanaCard(openField(record.ghanaCardEnc, businessId)),
    missing: missingSteps({
      branch,
      documents,
      ghanaCard: record.ghanaCardEnc !== null,
      registration: business.registration,
      tin: business.tin !== null,
      walletVerified: wallet?.verified === true,
    }),
    reviewNote: record.reviewNote,
    submittedAt: record.submittedAt?.toISOString() ?? null,
    wallet,
  };
}

export interface Session {
  personId: string;
  via: "APP" | "WEB";
}

async function requireOpen(tx: Tx, businessId: string, step: OnboardingStep) {
  const { editable } = await readApplication(tx, businessId);
  if (!editable.includes(step))
    throw new AppError("APPLICATION_LOCKED", `${step} is not open`);
}

/** Refuses unless the person owns the application and may change this step now. */
export const assertStepOpen = (
  session: Session,
  businessId: string,
  step: OnboardingStep,
  /** Anything else that must hold before the work outside a transaction starts. */
  also?: (tx: Tx) => Promise<void>,
): Promise<void> =>
  withActor(session, businessId, "business.onboard", async (tx) => {
    await requireOpen(tx, businessId, step);
    await also?.(tx);
  });

/**
 * Runs one step of the application as its owner: the step must be open to
 * change (all of them in a draft, only the reopened ones when more is asked
 * for), the change is audited in the same transaction, and the answer is
 * the application as it now stands.
 */
export function changeStep(
  session: Session,
  businessId: string,
  step: OnboardingStep,
  action: string,
  work: (
    tx: Tx,
    actor: Actor,
  ) => Promise<{
    after?: Prisma.InputJsonValue;
    before?: Prisma.InputJsonValue;
  }>,
): Promise<OnboardingView> {
  return withActor(
    session,
    businessId,
    "business.onboard",
    async (tx, actor) => {
      await requireOpen(tx, businessId, step);
      const change = await work(tx, actor);
      await writeAudit(tx, {
        action,
        actor: { id: actor.personId, type: "PERSON" },
        realm: actor.via,
        resource: { id: businessId, type: "business" },
        ...change,
      });
      return readApplication(tx, businessId);
    },
  );
}

import {
  AppError,
  type BusinessStatus,
  ONBOARDING_STEPS,
  type OnboardingStep,
} from "@omari/core";

import type { Prisma } from "../../../generated/prisma/client";

import { writeAudit } from "../../platform/audit";
import { type Db, opsDb, type Tx } from "../../platform/db";
import { reportError } from "../../platform/logging";
import { appendEvent } from "../../platform/outbox";
import { moveBusiness } from "../businesses";
import { activateDue, openFirstAccount } from "../payments";

/** The operator deciding; null only for the local review script. */
export interface Reviewer {
  operatorId: null | string;
}

/**
 * One move by a reviewer, as omari_ops, in a transaction that carries the
 * business so its audit entry and event are filed under it.
 *
 * ponytail: operator sessions, the `verification.review` permission and
 * `withOperatorScope` arrive with the console (build plan 1.4), which calls
 * these use cases. Until then only the local review script does.
 */
async function decide(
  db: Db,
  reviewer: Reviewer,
  businessId: string,
  to: BusinessStatus,
  change: Prisma.VerificationCaseUpdateInput,
  note?: { reason: string },
): Promise<void> {
  await db.$transaction(async (tx: Tx) => {
    await tx.$executeRaw`SELECT set_config('app.business_id', ${businessId}, true)`;
    const from = await moveBusiness(tx, businessId, to);
    await tx.verificationCase.update({ data: change, where: { businessId } });
    // An approved business is paid out to the wallet it applied with.
    if (to === "APPROVED") await openFirstAccount(tx, businessId);
    const type = `business.${to.toLowerCase()}`;
    await appendEvent(tx, {
      aggregateId: businessId,
      aggregateType: "business",
      payload: { businessId },
      type,
    });
    await writeAudit(tx, {
      action: type,
      actor: { id: reviewer.operatorId, type: "OPERATOR" },
      after: { status: to },
      before: { status: from },
      realm: "CONSOLE",
      resource: { id: businessId, type: "business" },
      ...note,
    });
  });
}

/** A reviewer picks up a submitted application. */
export const startReview = (
  reviewer: Reviewer,
  businessId: string,
  db: Db = opsDb,
): Promise<void> => decide(db, reviewer, businessId, "IN_REVIEW", {});

/**
 * Approves an application: the business may now be set up to sell. Its
 * wallet's payee is made at the provider straight after; if the provider
 * does not answer, the worker tries again, and until it has, the business
 * sells for cash and takes no digital payment.
 */
export async function approveApplication(
  reviewer: Reviewer,
  businessId: string,
  db: Db = opsDb,
): Promise<void> {
  await decide(db, reviewer, businessId, "APPROVED", {
    decidedAt: new Date(),
    reviewNote: null,
  });
  await activateDue(new Date(), { businessId }).catch((error: unknown) => {
    reportError(error, { businessId }, "first wallet not started");
  });
}

/** Sends an application back with a message, reopening only the steps named. */
export async function requestMoreInformation(
  reviewer: Reviewer,
  businessId: string,
  ask: { message: string; steps: readonly OnboardingStep[] },
  db: Db = opsDb,
): Promise<void> {
  const steps = ONBOARDING_STEPS.filter((step) => ask.steps.includes(step));
  if (steps.length === 0 || ask.message.trim() === "")
    throw new AppError(
      "VALIDATION_FAILED",
      "name a step and say what is needed",
    );
  await decide(
    db,
    reviewer,
    businessId,
    "NEEDS_INFO",
    { reopenedSteps: steps, reviewNote: ask.message.trim() },
    { reason: ask.message.trim() },
  );
}

/** Declines an application for good, with the reason the owner is shown. */
export async function rejectApplication(
  reviewer: Reviewer,
  businessId: string,
  reason: string,
  db: Db = opsDb,
): Promise<void> {
  if (reason.trim() === "")
    throw new AppError("VALIDATION_FAILED", "a rejection needs a reason");
  await decide(
    db,
    reviewer,
    businessId,
    "REJECTED",
    { decidedAt: new Date(), reviewNote: reason.trim() },
    { reason: reason.trim() },
  );
}

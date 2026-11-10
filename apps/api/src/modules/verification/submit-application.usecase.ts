import { AppError, newId, type OnboardingView } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { withActor } from "../../platform/authz";
import { appendEvent } from "../../platform/outbox";
import { moveBusiness } from "../businesses";
import { termsInForce } from "../legal";
import { readApplication, type Session } from "./application";

/**
 * Sends a finished application for review (design 7.2, step 7): from a
 * draft, or again after the reviewer asked for more. Every step must be
 * complete and the terms in force accepted: an owner who read an older
 * version, or none, reads the current one first (design 11.4). Owning
 * another business is noted for the reviewer, not refused.
 */
export function submitApplication(
  session: Session,
  businessId: string,
  termsVersion: string,
): Promise<OnboardingView> {
  return withActor(
    session,
    businessId,
    "business.onboard",
    async (tx, actor) => {
      const view = await readApplication(tx, businessId);
      const { status } = view.business;
      if (status !== "DRAFT" && status !== "NEEDS_INFO")
        throw new AppError("APPLICATION_LOCKED", `already ${status}`);
      if (view.missing.length > 0)
        throw new AppError("APPLICATION_INCOMPLETE", "steps are missing", {
          missing: view.missing,
        });

      if (termsVersion !== (await termsInForce(tx)))
        throw new AppError("TERMS_CHANGED", `not ${termsVersion}`);

      const from = await moveBusiness(tx, businessId, "SUBMITTED");
      const now = new Date();
      const record = await tx.verificationCase.update({
        data: {
          reopenedSteps: [],
          reviewNote: null,
          submissions: { increment: 1 },
          submittedAt: now,
          termsAcceptedAt: now,
          termsVersion,
        },
        select: { submissions: true },
        where: { businessId },
      });
      // The person-scoped policy shows the owner's memberships elsewhere.
      const others = await tx.membership.count({
        where: {
          businessId: { not: businessId },
          personId: actor.personId,
          role: "OWNER",
        },
      });
      await tx.verificationCheck.create({
        data: {
          businessId,
          detail:
            others === 0
              ? "The owner owns no other business on Omari."
              : `The owner owns ${String(others)} other business(es) on Omari.`,
          id: newId(),
          kind: "OWNER_OTHER_BUSINESSES",
          passed: others === 0,
        },
      });
      await appendEvent(tx, {
        aggregateId: businessId,
        aggregateType: "business",
        payload: { businessId, submission: record.submissions },
        type: "business.submitted",
      });
      await writeAudit(tx, {
        action: "business.submitted",
        actor: { id: actor.personId, type: "PERSON" },
        after: { status: "SUBMITTED", termsVersion },
        before: { status: from },
        realm: actor.via,
        resource: { id: businessId, type: "business" },
      });
      return readApplication(tx, businessId);
    },
  );
}

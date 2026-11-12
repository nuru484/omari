import type {
  BusinessCategory,
  BusinessRegistration,
  GeoPoint,
  OnboardingView,
} from "@omari/core";

import { withActor } from "../../platform/authz";
import { sealField } from "../../platform/field-crypto";
import { saveBusinessDetails, saveFirstBranch, saveTin } from "../businesses";
import { changeStep, readApplication, type Session } from "./application";

/*
 * The typed steps of an application (design 7.2, steps 2 to 5). Each is one
 * small use case over `changeStep`, which owns the transaction, the check
 * that the step is open, and the audit entry.
 */

export const getApplication = (
  session: Session,
  businessId: string,
): Promise<OnboardingView> =>
  withActor(session, businessId, "business.onboard", (tx) =>
    readApplication(tx, businessId),
  );

export const saveDetails = (
  session: Session,
  businessId: string,
  details: {
    category: BusinessCategory;
    name: string;
    registration: BusinessRegistration;
  },
): Promise<OnboardingView> =>
  changeStep(session, businessId, "DETAILS", "business.details_changed", (tx) =>
    saveBusinessDetails(tx, businessId, details),
  );

export const saveBranch = (
  session: Session,
  businessId: string,
  branch: {
    digitalAddress?: null | string | undefined;
    location: string;
    name: string;
    point?: GeoPoint | null | undefined;
  },
): Promise<OnboardingView> =>
  changeStep(session, businessId, "BRANCH", "branch.saved", (tx) =>
    saveFirstBranch(tx, businessId, {
      digitalAddress: branch.digitalAddress ?? null,
      location: branch.location,
      name: branch.name,
      point: branch.point,
    }),
  );

/** The number is sealed before it is stored, and never written to the audit trail. */
export const saveGhanaCard = (
  session: Session,
  businessId: string,
  number: string,
): Promise<OnboardingView> =>
  changeStep(
    session,
    businessId,
    "GHANA_CARD",
    "verification.ghana_card_set",
    async (tx) => {
      await tx.verificationCase.update({
        data: { ghanaCardEnc: sealField(number, businessId) },
        where: { businessId },
      });
      return {};
    },
  );

export const saveBusinessTin = (
  session: Session,
  businessId: string,
  tin: string,
): Promise<OnboardingView> =>
  changeStep(session, businessId, "DOCUMENTS", "business.tin_set", (tx) =>
    saveTin(tx, businessId, tin),
  );

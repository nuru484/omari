import type { SiteOffers } from "@omari/core";

import { opsDb } from "../../platform/db";
import { setting } from "../../platform/settings";
import { siteContact } from "../../platform/site-contact";

/**
 * What the public site says a business gets and pays (design 7.25): the
 * plans on offer and the terms a new business starts on. Nothing here is
 * written in the site itself, so a change in the console is the whole change.
 */
export async function siteOffers(): Promise<SiteOffers> {
  const [contact, plans, trialDays, verificationDays, unverifiedLimitGhs] =
    await Promise.all([
      siteContact(opsDb),
      opsDb.plan.findMany({
        orderBy: [{ position: "asc" }, { id: "asc" }],
        select: {
          feeBasisPoints: true,
          id: true,
          isDefault: true,
          maxBranches: true,
          maxDevices: true,
          maxStaff: true,
          name: true,
          price: true,
          smsAllowance: true,
        },
        take: 20,
        where: { active: true },
      }),
      setting("subscription.trial_days"),
      setting("verification.grace_days"),
      setting("verification.unverified_limit_ghs"),
    ]);
  return {
    contact,
    plans: plans.map((plan) => ({ ...plan, price: plan.price.toString() })),
    trialDays,
    unverifiedLimitGhs,
    verificationDays,
  };
}

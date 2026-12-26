import type { SiteContact } from "@omari/core";

import { SITE_CONTACT, siteContact } from "../../platform/site-contact";
import { auditAs, type OperatorContext, withOperatorScope } from "./operator";

/** The contact details the public site shows; null until they are set. */
export const readSiteContact = (
  operator: OperatorContext,
): Promise<null | SiteContact> =>
  withOperatorScope(operator, { permission: "settings.manage" }, siteContact);

/** Sets them. The site picks a change up within ten minutes. */
export const saveSiteContact = (
  operator: OperatorContext,
  contact: SiteContact,
): Promise<void> =>
  withOperatorScope(operator, { permission: "settings.manage" }, async (tx) => {
    const before = await siteContact(tx);
    const data = {
      updatedAt: new Date(),
      updatedBy: operator.id,
      value: contact,
    };
    await tx.platformSetting.upsert({
      create: { ...data, key: SITE_CONTACT },
      update: data,
      where: { key: SITE_CONTACT },
    });
    await auditAs(tx, operator, {
      action: "site.contact_changed",
      after: contact,
      ...(before ? { before } : {}),
      resource: { id: SITE_CONTACT, type: "platform_setting" },
    });
  });

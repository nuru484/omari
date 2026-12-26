import { type SiteContact, zSiteContact } from "@omari/core";

import type { Tx } from "./db";

/** Where the public site's contact details are kept among the settings. */
export const SITE_CONTACT = "site.contact";

/** How to reach Omari, as the console last set it; null until it has. */
export async function siteContact(
  db: Pick<Tx, "platformSetting">,
): Promise<null | SiteContact> {
  const row = await db.platformSetting.findUnique({
    where: { key: SITE_CONTACT },
  });
  return zSiteContact.safeParse(row?.value).data ?? null;
}

import type { AppSettings } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { withActor } from "../../platform/authz";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** What the owner has chosen the phone app shows. */
export const readAppSettings = (
  session: Session,
  businessId: string,
): Promise<AppSettings> =>
  withActor(session, businessId, "settings.business", async (tx) => {
    const settings = await tx.businessSettings.findUnique({
      select: { appStockTools: true },
      where: { businessId },
    });
    return { stockTools: settings?.appStockTools ?? false };
  });

/** Changes it. Each phone follows at its next sync. */
export const saveAppSettings = (
  session: Session,
  businessId: string,
  { stockTools }: AppSettings,
): Promise<void> =>
  withActor(session, businessId, "settings.business", async (tx, actor) => {
    await tx.businessSettings.upsert({
      create: { appStockTools: stockTools, businessId },
      update: { appStockTools: stockTools, updatedAt: new Date() },
      where: { businessId },
    });
    await writeAudit(tx, {
      action: "business.app_settings_changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: { stockTools },
      realm: actor.via,
      resource: { id: businessId, type: "business" },
    });
  });

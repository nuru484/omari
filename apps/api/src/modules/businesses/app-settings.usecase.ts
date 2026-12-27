import type { AppSettings, AppSettingsChange } from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { withActor } from "../../platform/authz";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** What the owner has chosen Omari shows. */
export const readAppSettings = (
  session: Session,
  businessId: string,
): Promise<AppSettings> =>
  withActor(session, businessId, "settings.business", async (tx) => {
    const settings = await tx.businessSettings.findUnique({
      select: { appStockTools: true },
      where: { businessId },
    });
    const { madeToOrder } = await tx.business.findUniqueOrThrow({
      select: { madeToOrder: true },
      where: { id: businessId },
    });
    return { madeToOrder, stockTools: settings?.appStockTools ?? false };
  });

/** Changes it. Each phone follows at its next sync. */
export const saveAppSettings = (
  session: Session,
  businessId: string,
  change: AppSettingsChange,
): Promise<void> =>
  withActor(session, businessId, "settings.business", async (tx, actor) => {
    const { madeToOrder, stockTools } = change;
    if (stockTools !== undefined)
      await tx.businessSettings.upsert({
        create: { appStockTools: stockTools, businessId },
        update: { appStockTools: stockTools, updatedAt: new Date() },
        where: { businessId },
      });
    if (madeToOrder !== undefined)
      await tx.business.update({
        data: { madeToOrder },
        select: { id: true },
        where: { id: businessId },
      });
    await writeAudit(tx, {
      action: "business.app_settings_changed",
      actor: { id: actor.personId, type: "PERSON" },
      after: change,
      realm: actor.via,
      resource: { id: businessId, type: "business" },
    });
  });

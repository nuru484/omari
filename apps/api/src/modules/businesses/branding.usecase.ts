import {
  AppError,
  type BrandingInput,
  type BrandingView,
  newToken,
} from "@omari/core";

import { writeAudit } from "../../platform/audit";
import { type Actor, withActor } from "../../platform/authz";
import { BRAND, toBrand } from "../../platform/brand";
import type { Tx } from "../../platform/db";
import { logger } from "../../platform/logging";
import { keptPicture } from "../../platform/picture";
import { scan } from "../../platform/scanner";
import { putPublic } from "../../platform/storage";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** Enough for a sharp logo on a printed receipt. */
const SIDE = 512;

async function change(
  tx: Tx,
  actor: Actor,
  data: Partial<BrandingInput> & { logoKey?: null | string },
): Promise<BrandingView> {
  const { businessId } = actor;
  // Counted, not returned: the app may write these columns and no others.
  await tx.business.updateMany({ data, where: { id: businessId } });
  await writeAudit(tx, {
    action: "business.branding_changed",
    actor: { id: actor.personId, type: "PERSON" },
    after: {
      ...("logoKey" in data ? { logo: data.logoKey !== null } : data),
    },
    realm: actor.via,
    resource: { id: businessId, type: "business" },
  });
  return toBrand(
    await tx.business.findUniqueOrThrow({
      select: BRAND,
      where: { id: businessId },
    }),
  );
}

/** The number customers call and the line under the business's name. */
export const saveBranding = (
  session: Session,
  businessId: string,
  input: BrandingInput,
): Promise<BrandingView> =>
  withActor(session, businessId, "settings.business", (tx, actor) =>
    change(tx, actor, input),
  );

/**
 * Sets the logo: checked, scanned and shrunk before the row changes, as a
 * product's picture is. The one it replaces stays under a name nothing
 * points to.
 */
export async function setLogo(
  session: Session,
  businessId: string,
  bytes: Buffer,
): Promise<BrandingView> {
  // Before anything is stored: the sender may change this business.
  await withActor(session, businessId, "settings.business", () =>
    Promise.resolve(),
  );
  if ((await scan(bytes)) === "INFECTED") {
    logger.warn({ businessId }, "logo refused by the scanner");
    throw new AppError("FILE_REJECTED", "scanner flagged the file");
  }
  const logoKey = `${businessId}/${newToken()}.png`;
  await putPublic(logoKey, await keptPicture(bytes, SIDE, undefined, "png"));
  return withActor(session, businessId, "settings.business", (tx, actor) =>
    change(tx, actor, { logoKey }),
  );
}

export const removeLogo = (
  session: Session,
  businessId: string,
): Promise<BrandingView> =>
  withActor(session, businessId, "settings.business", (tx, actor) =>
    change(tx, actor, { logoKey: null }),
  );

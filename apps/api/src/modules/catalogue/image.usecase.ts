import { AppError, newToken, type ProductView } from "@omari/core";
import sharp from "sharp";

import { writeAudit } from "../../platform/audit";
import { requireApproved, withActor } from "../../platform/authz";
import { logger } from "../../platform/logging";
import { appendEvent } from "../../platform/outbox";
import { scan } from "../../platform/scanner";
import { putPublic } from "../../platform/storage";
import { readProduct } from "./products.usecase";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** The most a picture may weigh as sent. The phone shrinks a photo well under this. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** The longest side a kept picture has: enough for a product row, small to sync. */
const SIDE = 640;
const KINDS = new Set(["jpeg", "png", "webp"]);

/**
 * Turns what was sent into the picture that is kept: read by what its
 * bytes are, turned upright, shrunk to fit and written again as WebP, so
 * nothing the sender put in the file but its pixels survives.
 */
export async function productPicture(bytes: Buffer): Promise<Buffer> {
  try {
    // A picture of more than 40 megapixels is not a product photo.
    const picture = sharp(bytes, { limitInputPixels: 40_000_000 });
    const { format } = await picture.metadata();
    if (!KINDS.has(format)) throw new Error(`a ${format} file`);
    return await picture
      .rotate()
      .resize(SIDE, SIDE, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
  } catch (error) {
    throw new AppError(
      "FILE_REJECTED",
      `not a picture: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

const announce = (
  tx: Parameters<typeof appendEvent>[0],
  businessId: string,
  productId: string,
) =>
  appendEvent(tx, {
    aggregateId: productId,
    aggregateType: "product",
    payload: { businessId, productId },
    type: "product.changed",
  });

/**
 * Gives a product its picture (design 6.12). The file is checked, scanned,
 * shrunk and stored under a random name before the product's row changes,
 * so no transaction holds a file write. The product's form version does not
 * move: a picture never loses someone's edit.
 *
 * ponytail: the picture it replaces stays on disk under a name nothing
 * points to. A sweep can follow if it ever matters.
 */
export async function setProductImage(
  session: Session,
  businessId: string,
  productId: string,
  bytes: Buffer,
): Promise<ProductView> {
  // Before anything is stored: the sender may change this business's catalogue.
  await withActor(
    session,
    businessId,
    "catalogue.manage",
    async (tx, actor) => {
      requireApproved(actor);
      await readProduct(tx, businessId, productId);
    },
  );
  if ((await scan(bytes)) === "INFECTED") {
    logger.warn({ businessId, productId }, "picture refused by the scanner");
    throw new AppError("FILE_REJECTED", "scanner flagged the file");
  }
  const imageKey = `${businessId}/${newToken()}.webp`;
  await putPublic(imageKey, await productPicture(bytes));

  return withActor(
    session,
    businessId,
    "catalogue.manage",
    async (tx, actor) => {
      requireApproved(actor);
      await tx.product.update({
        data: { imageKey, updatedAt: new Date() },
        where: { businessId_id: { businessId, id: productId } },
      });
      await announce(tx, businessId, productId);
      await writeAudit(tx, {
        action: "product.image_set",
        actor: { id: actor.personId, type: "PERSON" },
        realm: actor.via,
        resource: { id: productId, type: "product" },
      });
      return readProduct(tx, businessId, productId);
    },
  );
}

/** Takes a product's picture away. Asking again changes nothing. */
export const removeProductImage = (
  session: Session,
  businessId: string,
  productId: string,
): Promise<ProductView> =>
  withActor(session, businessId, "catalogue.manage", async (tx, actor) => {
    requireApproved(actor);
    const before = await readProduct(tx, businessId, productId);
    if (before.imageUrl === null) return before;
    await tx.product.update({
      data: { imageKey: null, updatedAt: new Date() },
      where: { businessId_id: { businessId, id: productId } },
    });
    await announce(tx, businessId, productId);
    await writeAudit(tx, {
      action: "product.image_removed",
      actor: { id: actor.personId, type: "PERSON" },
      realm: actor.via,
      resource: { id: productId, type: "product" },
    });
    return readProduct(tx, businessId, productId);
  });

import { AppError } from "@omari/core";
import sharp from "sharp";

const KINDS = new Set(["jpeg", "png", "webp"]);

/**
 * Turns what was sent into the picture that is kept: read by what its
 * bytes are, turned upright, shrunk so its longest side is at most `side`,
 * and written again as WebP, so nothing the sender put in the file but
 * its pixels survives. Anything that is not a picture is refused.
 */
export async function keptPicture(
  bytes: Buffer,
  side: number,
  quality = 78,
): Promise<Buffer> {
  try {
    // More than 40 megapixels is not a photo from a phone.
    const picture = sharp(bytes, { limitInputPixels: 40_000_000 });
    const { format } = await picture.metadata();
    if (!KINDS.has(format)) throw new Error(`a ${format} file`);
    return await picture
      .rotate()
      .resize(side, side, { fit: "inside", withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();
  } catch (error) {
    throw new AppError(
      "FILE_REJECTED",
      `not a picture: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

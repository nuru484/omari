import { AppError } from "@omari/core";
import sharp from "sharp";

/** The most a picture may weigh as sent. The browser and the phone shrink it well under this. */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
/** Enough for a sharp face at the size a profile shows it. */
export const FACE_SIDE = 512;

const KINDS = new Set(["jpeg", "png", "webp"]);

/**
 * Turns what was sent into the picture that is kept: read by what its
 * bytes are, turned upright, shrunk so its longest side is at most `side`,
 * and written again, so nothing the sender put in the file but
 * its pixels survives. Anything that is not a picture is refused.
 */
export async function keptPicture(
  bytes: Buffer,
  side: number,
  quality = 78,
  /** A logo stays a PNG: it keeps its clear edges, and a PDF can hold it. */
  format: "png" | "webp" = "webp",
): Promise<Buffer> {
  try {
    // More than 40 megapixels is not a photo from a phone.
    const picture = sharp(bytes, { limitInputPixels: 40_000_000 });
    const { format: sent } = await picture.metadata();
    if (!KINDS.has(sent)) throw new Error(`a ${sent} file`);
    const kept = picture
      .rotate()
      .resize(side, side, { fit: "inside", withoutEnlargement: true });
    return await (
      format === "png" ? kept.png({ palette: true }) : kept.webp({ quality })
    ).toBuffer();
  } catch (error) {
    throw new AppError(
      "FILE_REJECTED",
      `not a picture: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/*
 * A picture chosen on this device, made ready to send: shrunk so a phone's
 * photo is not sent whole, and cut to the part the person framed.
 */

export const PICTURE_ACCEPT = "image/jpeg,image/png,image/webp";
/** Refused before it is opened: nothing this large is a usable photo. */
const MAX_BYTES = 20 * 1024 * 1024;
/** The API keeps far less than this; more is a longer wait for nothing. */
const MAX_SIDE = 1024;

export interface Area {
  height: number;
  width: number;
  x: number;
  y: number;
}

/** Why a file will not be taken, in words; null when it will. */
export const refusePicture = (
  file: Pick<File, "size" | "type">,
): null | string =>
  !PICTURE_ACCEPT.split(",").includes(file.type)
    ? "Choose a JPG, PNG or WebP picture."
    : file.size > MAX_BYTES
      ? "That picture is over 20 MB. Choose a smaller one."
      : null;

const load = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve(image);
    };
    image.onerror = () => {
      reject(new Error("This picture could not be opened. Try another one."));
    };
    image.src = url;
  });

/**
 * The framed square as a file. A logo stays a PNG, so its clear parts stay
 * clear, also where the frame reaches past the picture; a photo is a JPEG.
 */
export async function cutSquare(
  url: string,
  area: Area,
  keep: "jpeg" | "png",
): Promise<File> {
  const image = await load(url);
  const side = Math.max(1, Math.round(Math.max(area.width, area.height)));
  const edge = Math.min(side, MAX_SIDE);
  const canvas = document.createElement("canvas");
  canvas.width = edge;
  canvas.height = edge;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not prepare the picture.");
  if (keep === "jpeg") {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, edge, edge);
  }
  // Drawn whole at an offset, not cut from the source: a frame wider than
  // the picture leaves clear space round it instead of stretching it.
  const scale = edge / side;
  context.drawImage(
    image,
    -area.x * scale,
    -area.y * scale,
    image.naturalWidth * scale,
    image.naturalHeight * scale,
  );
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, `image/${keep}`, 0.9);
  });
  if (!blob) throw new Error("This browser could not prepare the picture.");
  return new File([blob], keep === "png" ? "logo.png" : "photo.jpg", {
    type: blob.type,
  });
}

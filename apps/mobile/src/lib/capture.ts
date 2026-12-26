import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

/** The longest side sent, in pixels: a card's small print stays readable. */
const MAX_SIDE = 1600;

export type CaptureSource = "camera" | "gallery" | "pdf";

/** The most a document may weigh: the server refuses more. */
const MAX_PDF_BYTES = 5 * 1024 * 1024;

/** Thrown when the person has refused the camera; the screen says how to allow it. */
export class CameraRefused extends Error {}
/** Thrown for a file past what the server keeps. */
export class FileTooBig extends Error {}
/** Thrown when the installed app was built before a feature's native part was added. */
export class NeedsNewerApp extends Error {}

/** Picks a PDF already on the phone, such as a scanned certificate. Null when the person backed out. */
export async function pickPdf(): Promise<Blob | null> {
  // Loaded when asked for: an app built before the picker was added still opens.
  const picker = await import("expo-document-picker").catch(() => {
    throw new NeedsNewerApp();
  });
  const picked = await picker.getDocumentAsync({
    copyToCacheDirectory: true,
    multiple: false,
    type: "application/pdf",
  });
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return null;
  if ((asset.size ?? 0) > MAX_PDF_BYTES) throw new FileTooBig();
  return (await fetch(asset.uri)).blob();
}

/** A photo on this phone, ready to send. */
export interface SquarePhoto {
  blob: Blob;
  /** Where it is kept meanwhile, to show it. */
  uri: string;
}

/** Takes or picks a photo and shrinks it to a JPEG whose longest side is `side`. */
async function take(
  source: Exclude<CaptureSource, "pdf">,
  side: number,
  options: ImagePicker.ImagePickerOptions,
): Promise<null | SquarePhoto> {
  if (source === "camera") {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new CameraRefused();
  }
  const asked = { mediaTypes: ["images" as const], quality: 1, ...options };
  const picked =
    source === "camera"
      ? await ImagePicker.launchCameraAsync(asked)
      : await ImagePicker.launchImageLibraryAsync(asked);
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return null;

  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > side)
    context.resize(
      asset.width >= asset.height ? { width: side } : { height: side },
    );
  const image = await context.renderAsync();
  const { uri } = await image.saveAsync({
    compress: 0.7,
    format: SaveFormat.JPEG,
  });
  return { blob: await (await fetch(uri)).blob(), uri };
}

/**
 * Takes a photo or picks one, then shrinks it to a JPEG of about a quarter
 * of a megabyte, because data costs money and uploads must survive a weak
 * signal. Null when the person backed out.
 *
 * ponytail: the phone's own camera screen, so the selfie has no guide
 * frame. A frame needs a camera view inside the app (expo-camera); add it
 * when the designed screen calls for one.
 */
export const capturePhoto = async (
  source: Exclude<CaptureSource, "pdf">,
  options: { front?: boolean } = {},
): Promise<Blob | null> =>
  (
    await take(source, MAX_SIDE, {
      cameraType: options.front
        ? ImagePicker.CameraType.front
        : ImagePicker.CameraType.back,
    })
  )?.blob ?? null;

/** A photo of a person or a product, framed as a square on the phone's own screen. */
export const takeSquarePhoto = (
  source: Exclude<CaptureSource, "pdf">,
): Promise<null | SquarePhoto> =>
  take(source, 1024, { allowsEditing: true, aspect: [1, 1] });

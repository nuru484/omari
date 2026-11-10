import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

/** The longest side sent, in pixels: a card's small print stays readable. */
const MAX_SIDE = 1600;

export type CaptureSource = "camera" | "gallery";

/** Thrown when the person has refused the camera; the screen says how to allow it. */
export class CameraRefused extends Error {}

/**
 * Takes a photo or picks one, then shrinks it to a JPEG of about a quarter
 * of a megabyte, because data costs money and uploads must survive a weak
 * signal. Null when the person backed out.
 *
 * ponytail: the phone's own camera screen, so the selfie has no guide
 * frame. A frame needs a camera view inside the app (expo-camera); add it
 * when the designed screen calls for one.
 */
export async function capturePhoto(
  source: CaptureSource,
  options: { front?: boolean } = {},
): Promise<Blob | null> {
  if (source === "camera") {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new CameraRefused();
  }
  const picked =
    source === "camera"
      ? await ImagePicker.launchCameraAsync({
          cameraType: options.front
            ? ImagePicker.CameraType.front
            : ImagePicker.CameraType.back,
          mediaTypes: ["images"],
          quality: 1,
        })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 1,
        });
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return null;

  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > MAX_SIDE)
    context.resize(
      asset.width >= asset.height ? { width: MAX_SIDE } : { height: MAX_SIDE },
    );
  const image = await context.renderAsync();
  const saved = await image.saveAsync({
    compress: 0.7,
    format: SaveFormat.JPEG,
  });
  return (await fetch(saved.uri)).blob();
}

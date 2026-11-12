import type { GeoPoint } from "@omari/core";

import { NeedsNewerApp } from "./capture";

/** Thrown when the person has refused the phone's location; the screen says how to allow it. */
export class LocationRefused extends Error {}

/** Where the phone is now, as well as it can tell. */
export async function currentPoint(): Promise<GeoPoint> {
  // Loaded when asked for: an app built before location was added still opens.
  const location = await import("expo-location").catch(() => {
    throw new NeedsNewerApp();
  });
  const permission = await location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new LocationRefused();
  const { coords } = await location.getCurrentPositionAsync({
    accuracy: location.Accuracy.High,
  });
  return { latitude: coords.latitude, longitude: coords.longitude };
}

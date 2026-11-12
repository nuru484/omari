import type { GeoPoint } from "@omari/core";

import { env } from "./config";
import { logger } from "./logging";
import { claim } from "./rate-limit";

/**
 * The words for a place, nearest first, from the parts a Nominatim server
 * gives for a point: the road, the neighbourhood, the suburb and the town.
 */
export function placeWords(address: Record<string, unknown>): null | string {
  const part = (...names: string[]) =>
    names.map((name) => address[name]).find((v) => typeof v === "string");
  const parts = [
    part("road", "pedestrian", "footway"),
    part("neighbourhood", "quarter", "hamlet"),
    part("suburb"),
    part("city", "town", "village", "municipality"),
  ].filter((v): v is string => typeof v === "string" && v.trim() !== "");
  // A village is often its own neighbourhood: say each name once.
  const words = [...new Set(parts)].join(", ").slice(0, 200);
  return words === "" ? null : words;
}

/**
 * Names the place at a point, or null when no map service is set, it does
 * not know, or it is busy: the caller then lets the person type the place.
 * Only the point is sent.
 */
export async function placeNear(point: GeoPoint): Promise<null | string> {
  if (!env.GEOCODER_URL) return null;
  // The public service allows one request a second from all of us together.
  if (!(await claim("geocoder", 1, 1))) return null;
  const url = new URL("/reverse", env.GEOCODER_URL);
  url.search = new URLSearchParams({
    "accept-language": "en",
    addressdetails: "1",
    format: "jsonv2",
    lat: String(point.latitude),
    lon: String(point.longitude),
    zoom: "17",
  }).toString();
  try {
    const answer = await fetch(url, {
      headers: { "User-Agent": env.GEOCODER_CONTACT ?? "" },
      signal: AbortSignal.timeout(4000),
    });
    if (!answer.ok) throw new Error(`status ${String(answer.status)}`);
    const found = (await answer.json()) as { address?: unknown };
    return typeof found.address === "object" && found.address !== null
      ? placeWords(found.address as Record<string, unknown>)
      : null;
  } catch (error) {
    logger.warn(
      { reason: error instanceof Error ? error.message : String(error) },
      "the map service did not answer",
    );
    return null;
  }
}

import { z } from "zod";

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** An app version as the stores hold it: three numbers, no suffix. */
export const zAppVersion = z.string().regex(VERSION, "Not a version");

function parts(version: string): [number, number, number] {
  const match = VERSION.exec(version);
  if (!match) throw new Error(`not a version: ${version}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Whether an installed app is older than the minimum the API still serves (design 3.8). */
export function isVersionBelow(version: string, minimum: string): boolean {
  const [have, need] = [parts(version), parts(minimum)];
  for (const i of [0, 1, 2] as const)
    if (have[i] !== need[i]) return have[i] < need[i];
  return false;
}

import type { SiteOffers } from "@omari/core";

import { STAND_IN_CONTACT } from "./site";
import { API } from "./upstream";

/**
 * The plans on offer and the terms a new business starts on, as the console
 * has them. Kept ten minutes, so the site's readers do not each wake the
 * database. Null when the API cannot say: the site then names no figure
 * rather than a stale or invented one.
 */
export async function readOffers(): Promise<null | SiteOffers> {
  try {
    const response = await fetch(`${API}/v1/plans/offers`, {
      next: { revalidate: 600 },
    });
    return response.ok ? ((await response.json()) as SiteOffers) : null;
  } catch {
    return null;
  }
}

/** How to reach Omari: as the console has it, or the stand-ins until then. */
export const readContact = async () =>
  (await readOffers())?.contact ?? STAND_IN_CONTACT;

/** Pesewas as cedis: "GHS 149.50", and "GHS 20" when there are no pesewas. */
export function cedis(pesewas: string): string {
  const amount = Number(pesewas) / 100;
  return `GHS ${amount.toLocaleString("en-GH", {
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  })}`;
}

/** Hundredths of a percent as a percentage: 150 is "1.5%". */
export const percent = (basisPoints: number): string =>
  `${String(basisPoints / 100)}%`;

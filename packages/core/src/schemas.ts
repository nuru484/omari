import { z } from "zod";

import { Money, Quantity } from "./amounts";

export const zId = z.uuidv7();

// ponytail: Ghana only (D2), so a number is +233 and nine digits starting 2 or 5
// (mobile) or 3 (fixed). Swap for libphonenumber-js if another country or a
// new leading digit arrives.
// People also keep the 0 after the country code, as in +233 0546488115.
const GH_PHONE = /^(?:(?:\+|00)?233)?0?([235]\d{8})$/;

/** A Ghanaian phone number as people write it, normalised to E.164. */
export const zPhone = z
  .string()
  .transform((text) => text.replace(/[\s().-]/g, ""))
  .pipe(z.string().regex(GH_PHONE, "Not a Ghanaian phone number"))
  .transform((text) => text.replace(GH_PHONE, "+233$1"));

/**
 * What was typed in a search, as the digits to look for inside a kept number:
 * the country code and the 0 in front go, since E.164 holds no 0. Null when
 * too little of a number is there to look for.
 */
export function phoneSearch(typed: string): null | string {
  const digits = typed.replace(/\D/g, "").replace(/^(?:00)?233/, "");
  const local = digits.replace(/^0/, "");
  return local.length >= 3 ? local : null;
}

function wire<T>(read: (text: string) => T) {
  return z.string().transform((text, ctx) => {
    try {
      return read(text);
    } catch (error) {
      ctx.issues.push({
        code: "custom",
        input: text,
        message: (error as Error).message,
      });
      return z.NEVER;
    }
  });
}

/** Pesewas as a string of digits. */
export const zMoney = wire(Money.fromWire);
/** Thousandths as a string of digits. */
export const zQuantity = wire(Quantity.fromWire);

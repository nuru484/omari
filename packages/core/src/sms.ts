/*
 * How a text message is counted (design 7.20). A message in the GSM
 * alphabet holds 160 characters, or 153 a part once it is split; anything
 * outside that alphabet sends the whole message as Unicode, 70 characters
 * or 67 a part. What a business pays for is parts, so the count shown
 * while composing is the count that is charged.
 */

const GSM_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
/** In the alphabet, but each takes the room of two. */
const GSM_EXTENDED = new Set("^{}\\[~]|€");

export type SmsEncoding = "GSM7" | "UCS2";

/** The most parts one message may be: longer is refused before it is sent. */
export const SMS_MAX_SEGMENTS = 6;

export interface SmsStats {
  encoding: SmsEncoding;
  /** How many parts it is sent and charged as. Nothing is no parts. */
  segments: number;
  /** Room used, in the encoding's own units. */
  units: number;
  /** Room left in the last part. */
  unitsLeft: number;
}

/** What a text comes to as a message: its encoding, its size, its parts. */
export function smsStats(text: string): SmsStats {
  let gsm = true;
  let units = 0;
  for (const char of text) {
    if (GSM_EXTENDED.has(char)) units += 2;
    // A line break goes out as two characters.
    else if (char === "\n") units += 2;
    else if (GSM_BASIC.has(char)) units += 1;
    else {
      gsm = false;
      break;
    }
  }
  // Unicode counts UTF-16 units, which is a string's own length.
  if (!gsm) units = text.length;
  const [single, part] = gsm ? [160, 153] : [70, 67];
  const segments =
    units === 0 ? 0 : units <= single ? 1 : Math.ceil(units / part);
  const room = segments <= 1 ? single : segments * part;
  return {
    encoding: gsm ? "GSM7" : "UCS2",
    segments,
    units,
    unitsLeft: room - units,
  };
}

const PLAIN: [RegExp, string][] = [
  [/GH\u20B5/g, "GHS"],
  [/\u20B5/g, "GHS"],
  [/[\u2018\u2019\u201A\u2032]/g, "'"],
  [/[\u201C\u201D\u201E\u2033]/g, '"'],
  [/[\u2013\u2014\u2212]/g, "-"],
  [/\u2026/g, "..."],
  [/[\u00A0\u2007\u202F]/g, " "],
  [/[\u200B-\u200F\u2060\uFEFF]/g, ""],
];

/**
 * A text with what a keyboard puts in by itself made plain: curly quotes,
 * long dashes, the cedi sign, an ellipsis, spaces that are not spaces.
 * Each of those would turn a 160-character message into Unicode and more
 * than double its cost for no gain. Letters a language needs are kept.
 */
export const tidySms = (text: string): string =>
  PLAIN.reduce((out, [from, to]) => out.replace(from, to), text)
    .replace(/\r\n?/g, "\n")
    .trim();

/**
 * A name cut to fit a text message, at the end of a word where one is
 * near: "Adwoa and Daughters", never "Adwoa and Daughters Provi".
 */
export function shortName(name: string, max: number): string {
  if (name.length <= max) return name;
  const cut = name.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (
    name[max] === " " || space < max / 2 ? cut : cut.slice(0, space)
  ).replace(/[\s,.;:&-]+$/, "");
}

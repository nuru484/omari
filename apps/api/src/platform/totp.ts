import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/*
 * Time-based one-time passwords (RFC 6238) as authenticator apps make them:
 * HMAC-SHA1, 30-second steps, six digits. Small enough to hold here whole,
 * and checked against the RFC's own test vectors.
 */

const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Base32 without padding, as an authenticator's secret is written. */
export function base32(bytes: Uint8Array): string {
  let bits = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  let text = "";
  for (let at = 0; at < bits.length; at += 5)
    text += ALPHABET[parseInt(bits.slice(at, at + 5).padEnd(5, "0"), 2)] ?? "";
  return text;
}

function fromBase32(text: string): Buffer {
  let bits = "";
  for (const letter of text.toUpperCase().replace(/[\s=]/g, "")) {
    const value = ALPHABET.indexOf(letter);
    if (value < 0) throw new Error("Not a base32 secret");
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => parseInt(byte, 2)));
}

/** A new 160-bit secret, as base32. */
export const newTotpSecret = (): string => base32(randomBytes(20));

/** The step a moment falls in: codes are the same for all of it. */
export const totpStep = (at: number = Date.now()): number =>
  Math.floor(at / 1000 / STEP_SECONDS);

/** The code for a step. */
export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
  const number = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, "0");
}

/**
 * The step a code is right for, or null. One step either side of now is
 * accepted, for a clock a little off. The caller must refuse a step it has
 * already accepted, so a code watched over a shoulder cannot be used again.
 */
export function verifyTotp(
  secret: string,
  code: string,
  at: number = Date.now(),
): null | number {
  const now = totpStep(at);
  for (const step of [now, now - 1, now + 1]) {
    const expected = Buffer.from(totpCode(secret, step));
    const given = Buffer.from(code);
    if (given.length === expected.length && timingSafeEqual(given, expected))
      return step;
  }
  return null;
}

/** What an authenticator app scans or is given to add the account. */
export const totpUri = (secret: string, account: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${String(DIGITS)}&period=${String(STEP_SECONDS)}`;

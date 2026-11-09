// Uses the Web Crypto global, present in Node and installed on the phone by
// the app, so this file imports nothing platform specific.
const { crypto } = globalThis as unknown as {
  crypto: { getRandomValues<T extends Uint8Array | Uint32Array>(array: T): T };
};

const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** A uniform integer in [0, bound), without modulo bias. */
function randomBelow(bound: number): number {
  const limit = 2 ** 32 - (2 ** 32 % bound);
  for (;;) {
    const [n = 0] = crypto.getRandomValues(new Uint32Array(1));
    if (n < limit) return n % bound;
  }
}

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** A UUIDv7: the time in milliseconds, then 74 random bits. Made on the phone so a retry is the same record. */
export function newId(now: number = Date.now()): string {
  const b = randomBytes(16);
  for (let i = 5, t = now; i >= 0; i--, t = Math.floor(t / 256)) b[i] = t % 256;
  b[6] = 0x70 | ((b[6] ?? 0) & 0x0f);
  b[8] = 0x80 | ((b[8] ?? 0) & 0x3f);
  const h = hex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function luhnSum(digits: string, doubleFirst: boolean): number {
  let sum = 0;
  let double = doubleFirst;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
    double = !double;
  }
  return sum;
}

/** Seven digits, the last a Luhn check digit, so a mistyped code fails before any lookup. */
export function merchantCode(): string {
  const body = String(100_000 + randomBelow(900_000));
  return body + String((10 - (luhnSum(body, true) % 10)) % 10);
}

export const isMerchantCode = (text: string): boolean =>
  /^\d{7}$/.test(text) && luhnSum(text, false) % 10 === 0;

/** Six random digits for a customer to key in at USSD. */
export const saleCode = (): string =>
  String(randomBelow(1_000_000)).padStart(6, "0");

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** 128 random bits as 22 base62 characters, for pay and receipt links. */
export function newToken(): string {
  let n = BigInt(`0x${hex(randomBytes(16))}`);
  let out = "";
  for (let i = 0; i < 22; i++) {
    out = BASE62.charAt(Number(n % 62n)) + out;
    n /= 62n;
  }
  return out;
}

import { AppError } from "./errors";

declare const unit: unique symbol;

/** Whole pesewas. On the wire, a string of digits. */
export type Money = bigint & { readonly [unit]: "pesewa" };
/** Thousandths of a base unit, so 0.25 kg is 250. On the wire, a string of digits. */
export type Quantity = bigint & { readonly [unit]: "thousandth" };

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;
const WIRE = /^(0|-?[1-9]\d*)$/;

function scaled<T extends bigint>(what: string, places: number) {
  const factor = 10n ** BigInt(places);
  const typed = new RegExp(
    `^(-?)(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,${String(places)}}))?$`,
  );
  const refuse = (detail: string): never => {
    throw new AppError("VALIDATION_FAILED", `Not a ${what}: ${detail}`);
  };

  const of = (n: bigint): T =>
    n < INT64_MIN || n > INT64_MAX
      ? refuse(`${n.toString()} is out of range`)
      : (n as T);

  return {
    /** Checks the range and brands a raw integer. */
    of,
    fromWire: (text: string): T =>
      WIRE.test(text) ? of(BigInt(text)) : refuse(JSON.stringify(text)),
    toWire: (value: T): string => value.toString(),
    /** Reads a decimal a person typed, such as "1,250.50". Never rounds. */
    parse: (text: string): T => {
      const match = typed.exec(text.trim());
      if (!match) return refuse(JSON.stringify(text));
      const [, sign, whole = "", fraction = ""] = match;
      const magnitude =
        BigInt(whole.replaceAll(",", "")) * factor +
        BigInt(fraction.padEnd(places, "0"));
      return of(sign ? -magnitude : magnitude);
    },
    /** Grouped digits with the given number of decimals, or all of them with trailing zeros cut. */
    digits: (value: bigint, keepZeros: boolean): string => {
      const negative = value < 0n;
      const abs = negative ? -value : value;
      const whole = (abs / factor).toString().replace(/\B(?=(\d{3})+$)/g, ",");
      let fraction = (abs % factor).toString().padStart(places, "0");
      if (!keepZeros) fraction = fraction.replace(/0+$/, "");
      return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
    },
  };
}

/** Divides, rounding half away from zero, so negating the input negates the result. */
function divideRounded(n: bigint, d: bigint): bigint {
  const q = n / d;
  const r = n % d;
  const twice = (r < 0n ? -r : r) * 2n;
  if (twice < d) return q;
  return n < 0n ? q - 1n : q + 1n;
}

const money = scaled<Money>("money amount", 2);
const quantity = scaled<Quantity>("quantity", 3);

export const Money = {
  of: money.of,
  fromWire: money.fromWire,
  toWire: money.toWire,
  parse: money.parse,
  /** "GHS 1,250.50", or "-GHS 12.00" below zero. */
  format: (value: Money): string => {
    const text = money.digits(value, true);
    return text.startsWith("-") ? `-GHS ${text.slice(1)}` : `GHS ${text}`;
  },
  sum: (values: readonly Money[]): Money =>
    money.of(values.reduce<bigint>((a, b) => a + b, 0n)),
  /** Price times quantity, rounded half up to the pesewa (half away from zero below zero). */
  times: (price: Money, qty: Quantity): Money =>
    money.of(divideRounded(price * qty, 1000n)),
};

export const Quantity = {
  of: quantity.of,
  fromWire: quantity.fromWire,
  toWire: quantity.toWire,
  parse: quantity.parse,
  /** "1,234", "1.5", "0.25": no trailing zeros. */
  format: (value: Quantity): string => quantity.digits(value, false),
};

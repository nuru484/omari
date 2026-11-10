import { Money } from "@omari/core";

/*
 * What a customer reads on USSD (UI-SPEC 4.5): text only, plain words,
 * numbered choices, and each screen in one message. The business's own
 * name is the only text here that Omari did not write, so it is the one
 * thing cut to make a screen fit.
 */

/**
 * The longest message a screen may be. VERIFY with the gateway (design 8.2,
 * item 19): 160 is the shortest limit in common use, so a screen that fits
 * it fits them all.
 */
export const USSD_MESSAGE_MAX = 160;

/** How many branches a "Which branch?" screen lists. */
export const MOST_BRANCHES = 6;

/** A name shortened to `room` characters, ending in a full stop when cut. */
const cut = (name: string, room: number): string =>
  name.length <= room ? name : `${name.slice(0, room - 1).trimEnd()}.`;

/** `write(name)` with the name as long as the message limit allows. */
const fitted = (name: string, write: (name: string) => string): string =>
  write(cut(name.trim(), USSD_MESSAGE_MAX - write("").length));

const cedis = (pesewas: bigint) => Money.format(Money.of(pesewas));

export const SCREEN = {
  approve:
    "Approve the MoMo prompt on your phone to pay.\nOmari never asks for your PIN here.",
  askAmount: "Enter amount in GHS:",
  askSaleCode: "Enter sale code:",
  cancelled: "Cancelled. Nothing was paid.",
  cannotPay: "This shop cannot take payments right now.",
  ended: "This session has ended. Dial again to pay.",
  limited: "Too many payment tries. Wait ten minutes, then dial again.",
  saleBusy:
    "A payment for this sale is already waiting. Approve it on your phone, or ask the shop.",
  tooManyWrong: "Too many wrong codes from this number. Try again in an hour.",
  welcome: "Welcome to Omari.\nEnter shop code:",
  wrongSale: "No open sale with that code. Ask the shop, then try again:",
  wrongSaleEnd: "No open sale with that code. Ask the shop.",
  wrongShop: "That shop code is not right. Try again:",
  wrongShopEnd:
    "That shop code is not right. Check it with the shop, then dial again.",
} as const;

/** The shop's verified name, before the customer commits to anything. */
export const menuScreen = (business: string): string =>
  fitted(
    business,
    (name) => `${name}\n1 Pay a sale code\n2 Enter an amount\n0 Cancel`,
  );

/** Which branch an amount is for, when the business has more than one. */
export function branchScreen(branches: readonly string[]): string {
  const head = "Which branch?";
  const listed = branches.slice(0, MOST_BRANCHES);
  // Every line gets the same share of what is left after the numbers.
  const room = Math.floor(
    (USSD_MESSAGE_MAX - head.length) / listed.length - "\n1 ".length,
  );
  return [
    head,
    ...listed.map(
      (name, index) => `${String(index + 1)} ${cut(name.trim(), room)}`,
    ),
  ].join("\n");
}

export const wrongAmountScreen = (least: bigint, most: bigint): string =>
  `Amount must be between ${cedis(least)} and ${cedis(most)}. Enter amount:`;

export const confirmScreen = (amount: bigint, business: string): string =>
  fitted(business, (name) => `Pay ${cedis(amount)} to ${name}?\n1 Yes\n2 No`);

export const optInScreen = (business: string): string =>
  fitted(business, (name) => `Get offers from ${name} by SMS?\n1 Yes\n2 No`);

/** What was typed as cedis, in pesewas, or null when it is not an amount. */
export function typedAmount(input: string): bigint | null {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(input.trim())) return null;
  try {
    return Money.parse(input.trim());
  } catch {
    return null;
  }
}

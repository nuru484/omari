import { Money, type RepaymentView } from "@omari/core";

/*
 * What a customer owes, and the link they pay it by (design 7.17, S11), in
 * the words the phone shows and sends.
 */

const cedis = (pesewas: bigint) => Money.format(Money.of(pesewas));

/** What the customer owes, or is owed, in one line. */
export function owesLine(balance: string): string {
  const owed = BigInt(balance);
  if (owed > 0n) return `Owes ${cedis(owed)}`;
  if (owed < 0n) return `Is owed ${cedis(0n - owed)} by the shop`;
  return "Owes nothing";
}

/** The link's whole address: the web app's own, with the link's path. */
export const repaymentUrl = (payUrl: string, path: string): string =>
  `${payUrl.replace(/\/pay\/?$/, "")}${path}`;

/** The message that carries a link to a customer, by whatever they use. */
export const repaymentMessage = (
  business: string,
  link: NonNullable<RepaymentView["link"]>,
  url: string,
): string =>
  `${business}: you can pay ${cedis(BigInt(link.amount))} of what you owe by mobile money here: ${url} (reference ${link.number}). Omari never asks for your PIN.`;

/**
 * The amount typed for a link, in pesewas on the wire: undefined for all
 * that is owed, or null when what was typed is not an amount they owe.
 */
export function linkAmount(
  typed: string,
  balance: string,
): null | string | undefined {
  if (typed.trim() === "") return undefined;
  try {
    const amount = Money.parse(typed.trim().replaceAll(",", ""));
    return amount > 0n && amount <= BigInt(balance)
      ? Money.toWire(amount)
      : null;
  } catch {
    return null;
  }
}

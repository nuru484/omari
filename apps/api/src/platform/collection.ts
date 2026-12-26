import type { Tx } from "./db";

/**
 * Whether a business can take mobile money now: its own account at a
 * provider is in use, or, where Omari takes it for them, a wallet is there
 * to be paid out to (design 7.12). Cash works either way.
 */
export async function takesMobileMoney(
  tx: Tx,
  businessId: string,
): Promise<boolean> {
  if (
    (await tx.ownPaymentAccount.count({
      where: { businessId, inUse: true },
    })) > 0
  )
    return true;
  return (
    (await tx.settlementAccount.count({
      where: {
        business: { collectionMode: { not: "OWN" } },
        businessId,
        status: "ACTIVE",
      },
    })) > 0
  );
}

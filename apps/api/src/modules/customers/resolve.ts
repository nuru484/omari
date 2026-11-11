import { type Tx } from "../../platform/db";

/** The customer an id stands for: itself, or the one it was merged into. */
export async function resolveCustomer(
  tx: Tx,
  businessId: string,
  id: string,
): Promise<null | string> {
  const own = await tx.customer.count({ where: { businessId, id } });
  if (own > 0) return id;
  const alias = await tx.customerAlias.findUnique({
    select: { customerId: true },
    where: { businessId_aliasId: { aliasId: id, businessId } },
  });
  return alias?.customerId ?? null;
}

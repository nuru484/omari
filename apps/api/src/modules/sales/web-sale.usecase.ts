import {
  AppError,
  can,
  discountNeedsApproval,
  isDigital,
  lineAmounts,
  Money,
  newToken,
  Quantity,
  type SalePaymentView,
  type SaleRecord2,
  type SellableRow,
  taxOf,
  taxPartToWire,
  type WebQuote,
  type WebQuoteView,
  type WebSale,
  type WebSaleDone,
} from "@omari/core";

import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { imageUrlOf } from "../catalogue";
import { wouldSellExpired } from "../stock";
import { taxInForce } from "../tax";
import { createDigitalSale } from "./create-digital-sale.usecase";
import { cancelDigitalSale } from "./end-digital-sale.usecase";
import { completeSale } from "./record-sale.usecase";
import type { SellingPlace } from "./seller";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

/** No phone has this code: a phone's is a letter and a digit. */
const CODE = "W";

/** The branch is open, and this person sells there. */
async function placeOf(
  tx: Tx,
  actor: Actor,
  branchId: string,
): Promise<SellingPlace> {
  requireTrading(actor);
  const { businessId, membershipId, personId } = actor;
  authorize(actor, "sale.create", { branchId, businessId });
  const branch = await tx.branch.findUnique({
    select: { status: true },
    where: { businessId_id: { businessId, id: branchId } },
  });
  if (branch?.status !== "OPEN")
    throw new AppError("VALIDATION_FAILED", "unknown or closed branch");
  return { branchId, businessId, deviceId: null, membershipId, personId };
}

export type Priced = Pick<
  SaleRecord2,
  "kind" | "lines" | "taxInclusive" | "taxParts" | "total"
>;

/** What a basket comes to now: the branch's prices, and the tax in force today. */
export async function priced(
  tx: Tx,
  businessId: string,
  basket: WebQuote,
  now: Date,
): Promise<Priced> {
  if (basket.amount !== null) {
    const { standard } = await taxInForce(tx, businessId, now);
    const total = Money.of(basket.amount);
    return {
      kind: "AMOUNT_ONLY",
      lines: [],
      taxInclusive: true,
      taxParts: taxOf(total, standard, true).parts.map(taxPartToWire),
      total,
    };
  }
  const units = await tx.sellingUnit.findMany({
    select: {
      branchPrices: {
        select: { price: true },
        where: { branchId: basket.branchId },
      },
      factor: true,
      id: true,
      name: true,
      price: true,
      variant: {
        select: { id: true, name: true, product: { select: { name: true } } },
      },
    },
    where: {
      businessId,
      id: { in: basket.lines.map((line) => line.unitId) },
      status: "ACTIVE",
      variant: { product: { status: "ACTIVE" }, status: "ACTIVE" },
    },
  });
  const found = basket.lines.map((line) => {
    const unit = units.find((one) => one.id === line.unitId);
    if (!unit) throw new AppError("NOT_FOUND", "a line names nothing on sale");
    return { line, unit };
  });
  const tax = await taxInForce(
    tx,
    businessId,
    now,
    units.map((unit) => unit.variant.id),
  );
  const lines = found.map(({ line, unit }) => {
    const { name, product } = unit.variant;
    const sold = {
      count: line.count,
      discount: line.discount,
      factor: Quantity.of(unit.factor),
      unitPrice: Money.of(unit.branchPrices[0]?.price ?? unit.price),
    };
    const { net } = lineAmounts(sold);
    const worked = taxOf(net, tax.ratesOf(unit.variant.id), tax.inclusive);
    return {
      ...sold,
      id: line.id,
      lineTotal: Money.of(tax.inclusive ? net : net + worked.tax),
      name: `${[product.name, name].filter(Boolean).join(", ")}, ${unit.name}`,
      taxParts: worked.parts.map(taxPartToWire),
      unitId: unit.id,
      variantId: unit.variant.id,
    };
  });
  return {
    kind: "BASKET",
    lines,
    taxInclusive: tax.inclusive,
    taxParts: [],
    total: Money.sum(lines.map((line) => line.lineTotal)),
  };
}

/** What a basket comes to, before anybody pays. */
export const quoteWebSale = (
  session: Session,
  businessId: string,
  basket: WebQuote,
): Promise<WebQuoteView> =>
  withActor(session, businessId, "sale.create", async (tx, actor) => {
    await placeOf(tx, actor, basket.branchId);
    const sale = await priced(tx, businessId, basket, new Date());
    const discount = Money.sum(sale.lines.map((line) => line.discount));
    const net = Money.sum(sale.lines.map((line) => lineAmounts(line).net));
    return {
      discount: Money.toWire(discount),
      lines: sale.lines.map((line) => ({
        id: line.id,
        total: Money.toWire(line.lineTotal),
        unitPrice: Money.toWire(line.unitPrice),
      })),
      taxAdded:
        sale.kind === "BASKET" ? Money.toWire(Money.of(sale.total - net)) : "0",
      total: Money.toWire(sale.total),
    };
  });

/**
 * What this person may not do alone. At a counter a manager types a PIN on
 * the phone; in a browser the manager signs in and sells it themselves.
 */
async function refuseUnapproved(
  tx: Tx,
  actor: Actor,
  branchId: string,
  sale: Priced,
  now: Date,
): Promise<void> {
  const { businessId } = actor;
  const settings = await tx.businessSettings.findUnique({
    select: { discountLimitBp: true },
    where: { businessId },
  });
  const over = sale.lines.some((line) =>
    discountNeedsApproval(
      actor,
      lineAmounts(line).gross,
      line.discount,
      settings?.discountLimitBp ?? 500,
    ),
  );
  if (over)
    throw new AppError("APPROVAL_REQUIRED", "a discount over their limit");
  if (can(actor, "sale.approve_override")) return;
  for (const line of sale.lines)
    if (
      await wouldSellExpired(
        tx,
        { branchId, businessId, variantId: line.variantId },
        lineAmounts(line).baseQuantity,
        now,
      )
    )
      throw new AppError("EXPIRED_STOCK", "stock past its date");
}

/**
 * The next number of the sales made in browsers, which count together:
 * W-000001 on. One at a time, so no two draw the same.
 */
export async function nextWebNumber(
  tx: Tx,
  businessId: string,
): Promise<string> {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${`web-sale:${businessId}`}, 0))`;
  const last = await tx.sale.findFirst({
    orderBy: { number: "desc" },
    select: { number: true },
    where: { businessId, number: { startsWith: `${CODE}-` } },
  });
  const count = Number(last?.number.slice(CODE.length + 1) ?? "0") + 1;
  return `${CODE}-${String(count).padStart(6, "0")}`;
}

/**
 * Records a sale made in a browser. The server prices it and works out its
 * tax, and what the seller was shown must be what it comes to. From there
 * it is a sale like any other: paid at the counter it is completed by the
 * same code as a phone's, and with mobile money it waits to be paid.
 */
export async function sellOnWeb(
  session: Session,
  businessId: string,
  input: WebSale,
  now: Date = new Date(),
): Promise<WebSaleDone> {
  const digital = input.tenders.some((tender) => isDigital(tender.method));
  const made = await withActor(
    session,
    businessId,
    "sale.create",
    async (tx, actor) => {
      const place = await placeOf(tx, actor, input.branchId);
      const before = await tx.sale.findUnique({
        select: {
          createdBy: true,
          number: true,
          payToken: true,
          saleCode: true,
        },
        where: { businessId_id: { businessId, id: input.id } },
      });
      if (before) {
        if (before.createdBy !== actor.membershipId)
          throw new AppError("CONFLICT", `sale ${input.id} exists`);
        return {
          done: {
            id: input.id,
            number: before.number,
            pay: before.payToken
              ? { code: before.saleCode, token: before.payToken }
              : null,
          },
        };
      }
      const sale = await priced(tx, businessId, input, now);
      if (sale.total !== input.total)
        throw new AppError("AMOUNT_MISMATCH", "a price or a tax has changed");
      if (
        input.tenders.some((tender) => tender.method === "CREDIT") &&
        !can(actor, "credit.give")
      )
        throw new AppError("FORBIDDEN", "may not sell on credit");
      await refuseUnapproved(tx, actor, input.branchId, sale, now);
      const record = {
        ...sale,
        customerId: input.customerId,
        note: input.note,
        number: await nextWebNumber(tx, businessId),
        overrideId: null,
        receiptToken: newToken(),
        saleId: input.id,
        staffId: actor.membershipId,
      };
      if (digital) return { place, record };
      const tenders = input.tenders.flatMap(({ method, ...tender }) =>
        method === "QR" ? [] : [{ ...tender, method }],
      );
      await completeSale(tx, place, { ...record, tenders }, now, false, "WEB");
      return { done: { id: input.id, number: record.number, pay: null } };
    },
  );
  if (made.done) return made.done;
  // Its stock is held and its code drawn in a transaction of its own, which
  // finds the same sale again if this is sent twice.
  const { receiptToken: _later, ...record } = made.record;
  const waiting = await createDigitalSale(
    made.place,
    { ...record, sellAnyway: false, tenders: input.tenders },
    now,
  );
  return {
    id: input.id,
    number: record.number,
    pay: { code: waiting.saleCode, token: waiting.payToken },
  };
}

/** The branch a sale waits at, for someone who may collect there. */
const waitingAt = (session: Session, businessId: string, saleId: string) =>
  withActor(session, businessId, "sale.collect_digital", async (tx, actor) => {
    const sale = await tx.sale.findUnique({
      select: { branchId: true, createdBy: true },
      where: { businessId_id: { businessId, id: saleId } },
    });
    if (
      !sale ||
      (sale.createdBy !== actor.membershipId && !can(actor, "sale.view_all"))
    )
      throw new AppError("NOT_FOUND", `sale ${saleId}`);
    authorize(actor, "sale.collect_digital", {
      branchId: sale.branchId,
      businessId,
    });
    const { membershipId, personId } = actor;
    return {
      branchId: sale.branchId,
      businessId,
      deviceId: null,
      membershipId,
      personId,
    };
  });

/** Where a mobile money sale stands. `view` is the payments module's own reading. */
export const webPayment = async (
  session: Session,
  businessId: string,
  saleId: string,
  view: (
    place: { branchId: string; businessId: string },
    saleId: string,
  ) => Promise<SalePaymentView>,
): Promise<SalePaymentView> =>
  view(await waitingAt(session, businessId, saleId), saleId);

export const cancelWebSale = async (
  session: Session,
  businessId: string,
  saleId: string,
): Promise<void> =>
  cancelDigitalSale(await waitingAt(session, businessId, saleId), saleId);

/** Enough to choose from; typing more of the name finds the rest. */
const SHOWN = 40;

/** What can be sold at a branch: by part of a name, or by a whole barcode. */
export const sellable = (
  session: Session,
  businessId: string,
  { branchId, search }: { branchId: string; search?: string | undefined },
): Promise<{ exact: boolean; items: SellableRow[] }> =>
  withActor(session, businessId, "sale.create", async (tx, actor) => {
    await placeOf(tx, actor, branchId);
    const live = {
      businessId,
      status: "ACTIVE" as const,
      variant: {
        product: { status: "ACTIVE" as const },
        status: "ACTIVE" as const,
      },
    };
    const read = (where: object, take: number) =>
      tx.sellingUnit.findMany({
        orderBy: [
          { variant: { product: { name: "asc" } } },
          { variant: { name: "asc" } },
          { factor: "asc" },
        ],
        select: {
          branchPrices: { select: { price: true }, where: { branchId } },
          id: true,
          name: true,
          price: true,
          variant: {
            select: {
              baseUnit: true,
              id: true,
              name: true,
              product: { select: { imageKey: true, kind: true, name: true } },
            },
          },
        },
        take,
        where: { ...live, ...where },
      });
    // A scanner types the code and presses Enter: one thing answers to it.
    const scanned = search ? await read({ barcode: search }, 1) : [];
    const units =
      scanned.length > 0
        ? scanned
        : await read(
            search
              ? {
                  variant: {
                    ...live.variant,
                    OR: [
                      { name: { contains: search, mode: "insensitive" } },
                      {
                        product: {
                          name: { contains: search, mode: "insensitive" },
                        },
                      },
                    ],
                  },
                }
              : {},
            SHOWN,
          );
    const positions = await tx.stockPosition.findMany({
      select: { onHand: true, variantId: true },
      where: {
        branchId,
        businessId,
        variantId: { in: units.map((unit) => unit.variant.id) },
      },
    });
    return {
      exact: scanned.length > 0,
      items: units.map(({ branchPrices, id, name, price, variant }) => ({
        baseUnit: variant.baseUnit,
        imageUrl: imageUrlOf(variant.product.imageKey),
        name: [variant.product.name, variant.name].filter(Boolean).join(", "),
        onHand:
          variant.product.kind === "STOCKED"
            ? (
                positions.find((one) => one.variantId === variant.id)?.onHand ??
                0n
              ).toString()
            : null,
        price: Money.toWire(Money.of(branchPrices[0]?.price ?? price)),
        unit: name,
        unitId: id,
      })),
    };
  });

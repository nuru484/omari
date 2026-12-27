import {
  AppError,
  can,
  type InvoiceInput,
  type InvoicePage,
  INVOICE_PAYMENT_WORDS,
  type InvoicePaymentMethod,
  invoiceState,
  type CustomerInvoiceView,
  lineAmounts,
  localPhone,
  Money,
  newId,
  newToken,
  Quantity,
  sumTaxParts,
  type TaxPart,
  taxOf,
  taxPartToWire,
  type TaxPartWire,
  type TaxRate,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import { writeAudit } from "../../platform/audit";
import {
  type Actor,
  authorize,
  requireTrading,
  withActor,
} from "../../platform/authz";
import type { Tx } from "../../platform/db";
import { pageSize } from "../../platform/page-size";
import { leftOn, payCredit, resolveCustomer } from "../customers";
import { completeSale, nextWebNumber, returnByMember } from "../sales";
import { taxInForce } from "../tax";

interface Session {
  personId: string;
  via: "APP" | "WEB";
}

const MANAGE = "invoice.manage";
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const asDay = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** What each kind's numbers begin with. */
const PREFIX = { INVOICE: "INV", QUOTE: "QUO" } as const;

/** The next number of a kind, with none skipped: drawn as it is issued, one at a time. */
async function nextNumber(
  tx: Tx,
  businessId: string,
  kind: "INVOICE" | "QUOTE",
): Promise<string> {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${`invoice:${kind}:${businessId}`}, 0))`;
  const [last] = await tx.$queryRaw<{ n: number }[]>`
    SELECT COALESCE(max(substring(number FROM 5)::int), 0) AS n FROM invoice
    WHERE business_id = ${businessId}::uuid AND kind = ${kind} AND number IS NOT NULL`;
  return `${PREFIX[kind]}-${String((last?.n ?? 0) + 1).padStart(4, "0")}`;
}

/** The product that lines outside the catalogue are sold as: it keeps no stock. */
const OTHER = "Services and other items";
async function otherUnit(tx: Tx, businessId: string) {
  const read = () =>
    tx.sellingUnit.findFirst({
      select: { factor: true, id: true, variantId: true },
      where: {
        businessId,
        status: "ACTIVE",
        variant: {
          product: { kind: "UNTRACKED", name: OTHER, status: "ACTIVE" },
          status: "ACTIVE",
        },
      },
    });
  const found = await read();
  if (found) return found;
  const [productId, variantId, unitId] = [newId(), newId(), newId()];
  await tx.product.create({
    data: { businessId, id: productId, kind: "UNTRACKED", name: OTHER },
  });
  await tx.variant.create({
    data: { baseUnit: "item", businessId, id: variantId, productId },
  });
  await tx.sellingUnit.create({
    data: {
      businessId,
      factor: 1000n,
      id: unitId,
      name: "item",
      price: 0n,
      variantId,
    },
  });
  return { factor: 1000n, id: unitId, variantId };
}

/** What its lines come to, with the tax in force on a day. */
async function worked(
  tx: Tx,
  businessId: string,
  lines: readonly {
    count: bigint;
    discount: bigint;
    id: string;
    name: string;
    unit: string;
    unitId: null | string;
    unitPrice: bigint;
  }[],
  now: Date,
) {
  const units = await tx.sellingUnit.findMany({
    select: {
      factor: true,
      id: true,
      status: true,
      variant: {
        select: {
          id: true,
          product: { select: { status: true } },
          status: true,
        },
      },
    },
    where: {
      businessId,
      id: { in: lines.flatMap((line) => line.unitId ?? []) },
    },
  });
  const tax = await taxInForce(
    tx,
    businessId,
    now,
    units.map((unit) => unit.variant.id),
  );
  const sold = lines.map((line) => {
    const unit = line.unitId
      ? units.find((one) => one.id === line.unitId)
      : undefined;
    if (
      line.unitId &&
      (unit?.status !== "ACTIVE" ||
        unit.variant.status !== "ACTIVE" ||
        unit.variant.product.status !== "ACTIVE")
    )
      throw new AppError("NOT_FOUND", "a line names nothing on sale");
    const amounts = {
      count: Quantity.of(line.count),
      discount: Money.of(line.discount),
      factor: Quantity.of(unit?.factor ?? 1000n),
      unitPrice: Money.of(line.unitPrice),
    };
    const { net } = lineAmounts(amounts);
    const rates: readonly TaxRate[] = unit
      ? tax.ratesOf(unit.variant.id)
      : tax.standard;
    const charged = taxOf(net, rates, tax.inclusive);
    return {
      ...line,
      ...amounts,
      lineTotal: Money.of(tax.inclusive ? net : net + charged.tax),
      parts: charged.parts,
      variantId: unit?.variant.id ?? null,
    };
  });
  const parts: TaxPart[] = sumTaxParts(sold.map((line) => line.parts));
  return {
    discount: Money.sum(sold.map((line) => line.discount)),
    inclusive: tax.inclusive,
    lines: sold,
    parts,
    tax: Money.sum(parts.map((part) => part.amount)),
    total: Money.sum(sold.map((line) => line.lineTotal)),
  };
}

const READ = {
  customer: { select: { name: true, phone: true } },
  invoices: { select: { id: true, number: true }, take: 1 },
  lines: { orderBy: { position: "asc" } },
  quote: { select: { id: true, number: true } },
} as const;

/** One of the business's, at a branch this person works in. */
async function one(tx: Tx, actor: Actor, id: string) {
  const { businessId } = actor;
  const row = await tx.invoice.findUnique({
    include: READ,
    where: { businessId_id: { businessId, id } },
  });
  if (
    !row ||
    (actor.branches !== "ALL" && !actor.branches.includes(row.branchId))
  )
    throw new AppError("NOT_FOUND", "no such invoice");
  return row;
}
type Row = Awaited<ReturnType<typeof one>>;

export async function leftOf(tx: Tx, row: { businessId: string; id: string }) {
  const [found] = await tx.$queryRaw<{ left: bigint }[]>`
    SELECT ${leftOn(Prisma.sql`i`)} AS left FROM invoice i
    WHERE i.business_id = ${row.businessId}::uuid AND i.id = ${row.id}::uuid`;
  return found?.left ?? 0n;
}

/** The parts of a view that the customer sees too. */
export function documentOf(
  row: Omit<Row, "invoices" | "quote">,
  left: bigint,
  today: string,
) {
  const parts = (row.taxParts ?? []) as unknown as TaxPartWire[];
  const state = invoiceState(
    {
      dueOn: dayOf(row.dueOn),
      kind: row.kind as "INVOICE" | "QUOTE",
      left,
      status: row.status,
      total: row.total,
    },
    today,
  );
  const owes = row.kind === "INVOICE" && row.status === "SENT";
  return {
    customer: {
      address: row.customerAddress,
      name: row.customer.name,
      tin: row.customerTin,
    },
    discount: row.discount.toString(),
    dueOn: dayOf(row.dueOn),
    issuedOn: row.issuedOn ? dayOf(row.issuedOn) : null,
    kind: row.kind as "INVOICE" | "QUOTE",
    left: owes ? (left > 0n ? left : 0n).toString() : "0",
    lines: row.lines.map((line) => ({
      count: line.count.toString(),
      discount: line.discount.toString(),
      id: line.id,
      lineTotal: line.lineTotal.toString(),
      name: line.name,
      unit: line.unit,
      unitId: line.sellingUnitId,
      unitPrice: line.unitPrice.toString(),
    })),
    note: row.note,
    number: row.number,
    paid: owes ? (row.total - left).toString() : "0",
    reference: row.reference,
    state,
    tax:
      row.tax > 0n
        ? {
            inclusive: row.taxInclusive,
            parts,
            total: row.tax.toString(),
          }
        : null,
    terms: row.terms,
    total: row.total.toString(),
  };
}

async function viewOf(
  tx: Tx,
  actor: Actor,
  id: string,
): Promise<CustomerInvoiceView> {
  const row = await one(tx, actor, id);
  const payments = await tx.invoicePayment.findMany({
    include: {
      entry: { select: { evidenceClass: true, note: true, occurredAt: true } },
    },
    orderBy: { id: "asc" },
    where: { businessId: actor.businessId, invoiceId: id },
  });
  return {
    ...documentOf(row, await leftOf(tx, row), dayOf(new Date())),
    branchId: row.branchId,
    createdAt: row.createdAt.toISOString(),
    customerId: row.customerId,
    customerPhone: localPhone(row.customer.phone),
    id: row.id,
    linked: row.quote ?? row.invoices[0] ?? null,
    path: `/i/${row.token}`,
    payments: payments.map((payment) => ({
      amount: payment.amount.toString(),
      at: payment.entry.occurredAt.toISOString(),
      id: payment.id,
      note: payment.entry.note,
      verified: payment.entry.evidenceClass === "PROVIDER_VERIFIED",
    })),
    saleId: row.saleId,
    voidReason: row.voidReason,
  };
}

export const readInvoice = (
  session: Session,
  businessId: string,
  id: string,
): Promise<CustomerInvoiceView> =>
  withActor(session, businessId, MANAGE, (tx, actor) => viewOf(tx, actor, id));

/** Which ones a list shows. */
export type InvoiceShow = "DRAFT" | "OPEN" | "OVERDUE" | "PAID";

/** Invoices or quotes, newest first, with what is still owed on all of them. */
export const listInvoices = (
  session: Session,
  businessId: string,
  filter: {
    after?: string | undefined;
    customerId?: string | undefined;
    kind: "INVOICE" | "QUOTE";
    search?: string | undefined;
    show?: InvoiceShow | undefined;
  },
): Promise<InvoicePage> =>
  withActor(session, businessId, MANAGE, async (tx, actor) => {
    const { after, customerId, kind, search, show } = filter;
    const here =
      actor.branches === "ALL"
        ? Prisma.empty
        : Prisma.sql`AND i.branch_id = ANY(${[...actor.branches]}::uuid[])`;
    const like = search ? `%${search.replace(/[\\%_]/g, "\\$&")}%` : null;
    const today = dayOf(new Date());
    const wanted =
      show === "DRAFT"
        ? Prisma.sql`AND i.status = 'DRAFT'`
        : show === "PAID"
          ? Prisma.sql`AND i.status = 'SENT' AND i.left <= 0`
          : show === "OPEN"
            ? Prisma.sql`AND i.status = 'SENT' AND i.left > 0`
            : show === "OVERDUE"
              ? Prisma.sql`AND i.status = 'SENT' AND i.left > 0 AND i.due_on < ${today}::date`
              : Prisma.empty;
    const rows = await tx.$queryRaw<
      {
        customer: string;
        due_on: Date;
        id: string;
        issued_on: Date | null;
        left: bigint;
        number: null | string;
        status: string;
        total: bigint;
      }[]
    >`
      SELECT i.* FROM (
        SELECT i.id, i.number, i.status, i.due_on, i.issued_on, i.total,
          c.name AS customer, ${leftOn(Prisma.sql`i`)} AS left
        FROM invoice i
        JOIN customer c ON c.business_id = i.business_id AND c.id = i.customer_id
        WHERE i.business_id = ${businessId}::uuid AND i.kind = ${kind} ${here}
          ${customerId ? Prisma.sql`AND i.customer_id = ${customerId}::uuid` : Prisma.empty}
          ${like ? Prisma.sql`AND (c.name ILIKE ${like} OR i.number ILIKE ${like} OR i.reference ILIKE ${like})` : Prisma.empty}
          ${after ? Prisma.sql`AND i.id < ${after}::uuid` : Prisma.empty}
      ) i
      WHERE TRUE ${wanted}
      ORDER BY i.id DESC LIMIT ${pageSize() + 1}`;
    const [owed] = await tx.$queryRaw<
      { count: number; late: bigint; late_count: number; total: bigint }[]
    >`
      SELECT count(*)::int AS count, COALESCE(sum(o.left), 0)::bigint AS total,
        COALESCE(sum(o.left) FILTER (WHERE o.due_on < ${today}::date), 0)::bigint AS late,
        (count(*) FILTER (WHERE o.due_on < ${today}::date))::int AS late_count
      FROM (
        SELECT i.due_on, ${leftOn(Prisma.sql`i`)} AS left FROM invoice i
        WHERE i.business_id = ${businessId}::uuid AND i.kind = 'INVOICE'
          AND i.status = 'SENT' ${here}
      ) o WHERE o.left > 0`;
    const page = rows.slice(0, pageSize());
    return {
      invoices: page.map((row) => {
        const dueOn = dayOf(row.due_on);
        return {
          customer: row.customer,
          dueOn,
          id: row.id,
          issuedOn: row.issued_on ? dayOf(row.issued_on) : null,
          kind,
          left:
            row.status === "SENT" && kind === "INVOICE" && row.left > 0n
              ? row.left.toString()
              : "0",
          number: row.number,
          state: invoiceState({ ...row, dueOn, kind }, today),
          total: row.total.toString(),
        };
      }),
      next: rows.length > pageSize() ? (page.at(-1)?.id ?? null) : null,
      owed: {
        count: owed?.count ?? 0,
        late: (owed?.late ?? 0n).toString(),
        lateCount: owed?.late_count ?? 0,
        total: (owed?.total ?? 0n).toString(),
      },
    };
  });

/** Writes a draft, or rewrites one. Nothing is owed and no stock moves. */
export const saveInvoice = (
  session: Session,
  businessId: string,
  input: InvoiceInput,
): Promise<CustomerInvoiceView> =>
  withActor(session, businessId, MANAGE, async (tx, actor) => {
    requireTrading(actor);
    const { branchId, id, kind, lines, ...rest } = input;
    authorize(actor, MANAGE, { branchId, businessId });
    const branch = await tx.branch.findUnique({
      select: { status: true },
      where: { businessId_id: { businessId, id: branchId } },
    });
    if (branch?.status !== "OPEN")
      throw new AppError("VALIDATION_FAILED", "unknown or closed branch");
    const customerId = await resolveCustomer(tx, businessId, input.customerId);
    if (!customerId) throw new AppError("NOT_FOUND", "no such customer");
    const before = await tx.invoice.findUnique({
      select: { kind: true, status: true },
      where: { businessId_id: { businessId, id } },
    });
    if (before) {
      await one(tx, actor, id);
      if (before.status !== "DRAFT" || before.kind !== kind)
        throw new AppError("CONFLICT", "only a draft can be changed");
    }
    const now = new Date();
    const sums = await worked(tx, businessId, lines, now);
    const data = {
      ...rest,
      branchId,
      customerId,
      discount: sums.discount,
      dueOn: asDay(input.dueOn),
      kind,
      tax: sums.tax,
      taxInclusive: sums.inclusive,
      taxParts:
        sums.tax === 0n
          ? Prisma.DbNull
          : (sums.parts.map(taxPartToWire) as unknown as Prisma.InputJsonValue),
      total: sums.total,
      updatedAt: now,
    };
    if (before) {
      await tx.invoiceLine.deleteMany({ where: { businessId, invoiceId: id } });
      await tx.invoice.update({
        data,
        where: { businessId_id: { businessId, id } },
      });
    } else
      await tx.invoice.create({
        data: {
          ...data,
          businessId,
          createdBy: actor.membershipId,
          id,
          token: newToken(),
        },
      });
    await tx.invoiceLine.createMany({
      data: sums.lines.map((line, position) => ({
        businessId,
        count: line.count,
        discount: line.discount,
        id: line.id,
        invoiceId: id,
        lineTotal: line.lineTotal,
        name: line.name,
        position,
        sellingUnitId: line.unitId,
        unit: line.unit,
        unitPrice: line.unitPrice,
      })),
    });
    return viewOf(tx, actor, id);
  });

/**
 * Issues one: it gets its number and the customer may be sent it. An
 * invoice is recorded as a credit sale in the same transaction, so its goods
 * leave stock and the customer owes it, or none of it happens. Pressed
 * twice, it is issued once.
 */
export const issueInvoice = (
  session: Session,
  businessId: string,
  id: string,
): Promise<CustomerInvoiceView> =>
  withActor(session, businessId, MANAGE, async (tx, actor) => {
    requireTrading(actor);
    await tx.$queryRaw`
      SELECT 1 FROM invoice
      WHERE business_id = ${businessId}::uuid AND id = ${id}::uuid FOR UPDATE`;
    const row = await one(tx, actor, id);
    if (row.status !== "DRAFT") return viewOf(tx, actor, id);
    const now = new Date();
    const today = dayOf(now);
    if (dayOf(row.dueOn) < today)
      throw new AppError("VALIDATION_FAILED", "its day has passed", {
        field: "dueOn",
      });
    const sums = await worked(
      tx,
      businessId,
      row.lines.map((line) => ({ ...line, unitId: line.sellingUnitId })),
      now,
    );
    // The tax or its rules changed since it was written: what was read and
    // agreed is what is sent, so it is looked at again first.
    if (sums.total !== row.total || sums.tax !== row.tax)
      throw new AppError("AMOUNT_MISMATCH", "the tax in force has changed");
    let saleId: null | string = null;
    if (row.kind === "INVOICE") {
      if (row.total <= 0n)
        throw new AppError("AMOUNT_MISMATCH", "an invoice for nothing");
      if (!can(actor, "credit.give"))
        throw new AppError("FORBIDDEN", "may not sell on credit");
      const other = sums.lines.some((line) => !line.variantId)
        ? await otherUnit(tx, businessId)
        : null;
      saleId = newId();
      await completeSale(
        tx,
        {
          branchId: row.branchId,
          businessId,
          deviceId: null,
          membershipId: actor.membershipId,
          personId: actor.personId,
        },
        {
          customerId: row.customerId,
          kind: "BASKET",
          lines: sums.lines.map((line) => ({
            count: line.count,
            discount: line.discount,
            factor: line.factor,
            id: newId(),
            lineTotal: line.lineTotal,
            name: line.unitId
              ? `${line.name}, ${line.unit}`.slice(0, 250)
              : line.name,
            taxParts: line.parts.map(taxPartToWire),
            unitId: line.unitId ?? other?.id ?? null,
            unitPrice: line.unitPrice,
            variantId: line.variantId ?? other?.variantId ?? "",
          })),
          note: null,
          number: await nextWebNumber(tx, businessId),
          overrideId: null,
          receiptToken: newToken(),
          saleId,
          staffId: actor.membershipId,
          taxInclusive: sums.inclusive,
          taxParts: [],
          tenders: [
            {
              amount: sums.total,
              id: newId(),
              method: "CREDIT",
              reference: null,
            },
          ],
          total: sums.total,
        },
        now,
        false,
        "WEB",
      );
    }
    const number = await nextNumber(tx, businessId, row.kind as "INVOICE");
    await tx.invoice.update({
      data: {
        issuedOn: asDay(today),
        number,
        saleId,
        status: "SENT",
        updatedAt: now,
      },
      where: { businessId_id: { businessId, id } },
    });
    await writeAudit(tx, {
      action: row.kind === "QUOTE" ? "quote.issued" : "invoice.issued",
      actor: { id: actor.personId, type: "PERSON" },
      after: { number, total: row.total.toString() },
      realm: actor.via,
      resource: { id, type: "invoice" },
    });
    return viewOf(tx, actor, id);
  });

/** Throws a draft away. */
export const deleteInvoice = (
  session: Session,
  businessId: string,
  id: string,
): Promise<void> =>
  withActor(session, businessId, MANAGE, async (tx, actor) => {
    requireTrading(actor);
    const row = await one(tx, actor, id);
    if (row.status !== "DRAFT")
      throw new AppError("CONFLICT", "only a draft can be deleted");
    await tx.invoice.delete({ where: { businessId_id: { businessId, id } } });
  });

/** The customer said no to a quote. */
export const declineQuote = (
  session: Session,
  businessId: string,
  id: string,
): Promise<CustomerInvoiceView> =>
  withActor(session, businessId, MANAGE, async (tx, actor) => {
    requireTrading(actor);
    await one(tx, actor, id);
    const { count } = await tx.invoice.updateMany({
      data: { status: "DECLINED", updatedAt: new Date() },
      where: { businessId, id, kind: "QUOTE", status: "SENT" },
    });
    if (count === 0)
      throw new AppError("CONFLICT", "that quote is not waiting");
    return viewOf(tx, actor, id);
  });

/** The customer said yes: the quote's lines become a draft invoice, once. */
export const invoiceFromQuote = (
  session: Session,
  businessId: string,
  id: string,
): Promise<CustomerInvoiceView> =>
  withActor(session, businessId, MANAGE, async (tx, actor) => {
    requireTrading(actor);
    const quote = await one(tx, actor, id);
    const [made] = quote.invoices;
    if (made) return viewOf(tx, actor, made.id);
    const { count } = await tx.invoice.updateMany({
      data: { status: "ACCEPTED", updatedAt: new Date() },
      where: { businessId, id, kind: "QUOTE", status: "SENT" },
    });
    if (count === 0)
      throw new AppError("CONFLICT", "that quote is not waiting");
    const now = new Date();
    const invoiceId = newId();
    const sums = await worked(
      tx,
      businessId,
      quote.lines.map((line) => ({ ...line, unitId: line.sellingUnitId })),
      now,
    );
    await tx.invoice.create({
      data: {
        branchId: quote.branchId,
        businessId,
        createdBy: actor.membershipId,
        customerAddress: quote.customerAddress,
        customerId: quote.customerId,
        customerTin: quote.customerTin,
        discount: sums.discount,
        dueOn: new Date(asDay(dayOf(now)).getTime() + 14 * 86_400_000),
        id: invoiceId,
        kind: "INVOICE",
        note: quote.note,
        quoteId: id,
        reference: quote.reference,
        tax: sums.tax,
        taxInclusive: sums.inclusive,
        taxParts:
          sums.tax === 0n
            ? Prisma.DbNull
            : (sums.parts.map(
                taxPartToWire,
              ) as unknown as Prisma.InputJsonValue),
        terms: quote.terms,
        token: newToken(),
        total: sums.total,
      },
    });
    await tx.invoiceLine.createMany({
      data: sums.lines.map((line, position) => ({
        businessId,
        count: line.count,
        discount: line.discount,
        id: newId(),
        invoiceId,
        lineTotal: line.lineTotal,
        name: line.name,
        position,
        sellingUnitId: line.unitId,
        unit: line.unit,
        unitPrice: line.unitPrice,
      })),
    });
    return viewOf(tx, actor, invoiceId);
  });

/** Records money taken for an invoice: a payment in the credit book that names it. */
export const payInvoice = (
  session: Session,
  businessId: string,
  id: string,
  payment: {
    amount: bigint;
    id: string;
    method: InvoicePaymentMethod;
    reference: null | string;
  },
): Promise<CustomerInvoiceView> =>
  withActor(session, businessId, "credit.collect", async (tx, actor) => {
    requireTrading(actor);
    authorize(actor, MANAGE, { businessId });
    const row = await one(tx, actor, id);
    // Two people taking it at once wait for each other.
    await tx.$queryRaw`
      SELECT 1 FROM customer
      WHERE business_id = ${businessId}::uuid AND id = ${row.customerId}::uuid
      FOR UPDATE`;
    const again = await tx.creditEntry.count({
      where: { businessId, id: payment.id },
    });
    if (again > 0) return viewOf(tx, actor, id);
    if (row.kind !== "INVOICE" || row.status !== "SENT")
      throw new AppError("CONFLICT", "that invoice is not waiting to be paid");
    if (payment.amount > (await leftOf(tx, row)))
      throw new AppError("AMOUNT_MISMATCH", "more than is left to pay");
    await payCredit(
      tx,
      actor,
      row.customerId,
      {
        amount: Money.of(payment.amount),
        id: payment.id,
        invoiceId: id,
        note: [INVOICE_PAYMENT_WORDS[payment.method], payment.reference]
          .filter(Boolean)
          .join(", "),
      },
      new Date(),
    );
    return viewOf(tx, actor, id);
  });

/**
 * Cancels an invoice nobody has paid anything on: its goods go back into
 * stock and the customer no longer owes it. Its number stays used.
 */
export async function voidInvoice(
  session: Session,
  businessId: string,
  id: string,
  input: { reason: string; returnId: string },
): Promise<CustomerInvoiceView> {
  const sale = await withActor(
    session,
    businessId,
    MANAGE,
    async (tx, actor) => {
      requireTrading(actor);
      const row = await one(tx, actor, id);
      if (row.status === "VOID") return null;
      if (row.kind !== "INVOICE" || row.status !== "SENT" || !row.saleId)
        throw new AppError("CONFLICT", "only an invoice in force is cancelled");
      const paid = await tx.invoicePayment.count({
        where: { businessId, invoiceId: id },
      });
      if (paid > 0)
        throw new AppError("INVOICE_PAID", "something was paid on it already");
      const lines = await tx.saleLine.findMany({
        select: { count: true, id: true },
        where: { businessId, saleId: row.saleId },
      });
      return { id: row.saleId, left: await leftOf(tx, row), lines };
    },
  );
  // The return is a return like any other, kept once under its own id, so a
  // second try after a fault finishes what the first began.
  if (sale && sale.left > 0n)
    await returnByMember(session, businessId, sale.id, {
      id: input.returnId,
      lines: sale.lines.map((line) => ({
        count: Quantity.of(line.count),
        id: newId(),
        ingredientsBack: false,
        restock: true,
        saleLineId: line.id,
      })),
      note: input.reason,
      overrideId: null,
      reason: "MISTAKE",
      refunds: [
        {
          amount: Money.of(sale.left),
          id: newId(),
          method: "CREDIT_REDUCTION",
        },
      ],
    });
  return withActor(session, businessId, MANAGE, async (tx, actor) => {
    const now = new Date();
    const { count } = await tx.invoice.updateMany({
      data: {
        status: "VOID",
        updatedAt: now,
        voidedAt: now,
        voidReason: input.reason,
      },
      where: { businessId, id, status: "SENT" },
    });
    if (count === 1)
      await writeAudit(tx, {
        action: "invoice.voided",
        actor: { id: actor.personId, type: "PERSON" },
        realm: actor.via,
        reason: input.reason,
        resource: { id, type: "invoice" },
      });
    return viewOf(tx, actor, id);
  });
}

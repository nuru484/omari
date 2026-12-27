import {
  AppError,
  type InvoiceInput,
  Money,
  newId,
  newToken,
  Quantity,
} from "@omari/core";

import { publishAnnouncement } from "../src/modules/console/announcements.usecase";
import { permissionsOf } from "../src/modules/console/operator";
import {
  declineQuote,
  invoiceFromQuote,
  issueInvoice,
  payInvoice,
  saveInvoice,
} from "../src/modules/invoices/invoices.usecase";
import { attachByMember } from "../src/modules/sales/attach-details.usecase";
import { sellOnWeb } from "../src/modules/sales/web-sale.usecase";
import { addSupplier } from "../src/modules/stock/suppliers.usecase";
import { askSupport } from "../src/modules/support/support.usecase";
import { appDb, opsDb, withTenant } from "../src/platform/db";
import { sealField } from "../src/platform/field-crypto";

/*
 * Tops up a sample database that already trades (made by demo.ts, or the
 * preview): puts something in each table that has nothing, through the same
 * code the app uses, so stock, credit and invoices still agree. It sends
 * nothing to anybody. Run again, it leaves what is there alone.
 *
 *   node --import tsx scripts/fill.ts
 *
 * Four tables stay empty on purpose, because a row in them is work in hand:
 * codes waiting to be typed, requests in flight, days waiting to be worked
 * out, and stock held for a payment that is being made.
 */
if (process.env.NODE_ENV === "production")
  throw new Error("Sample data is never for production");

const DAY = 86_400_000;
const NOW = new Date();
const inDays = (days: number) =>
  new Date(NOW.getTime() + days * DAY).toISOString().slice(0, 10);
const say = (text: string) => process.stdout.write(`${text}\n`);
/** Numbers believed unused: a message to one reaches nobody. */
const UNUSED = "+23322";

async function fill(businessId: string, name: string, big: boolean) {
  const owner = await opsDb.membership.findFirstOrThrow({
    where: { businessId, role: "OWNER" },
  });
  const session = { personId: owner.personId, via: "WEB" as const };
  const branch = await opsDb.branch.findFirstOrThrow({
    orderBy: { id: "asc" },
    where: { businessId, status: "OPEN" },
  });
  const customers = await opsDb.customer.findMany({
    orderBy: { id: "asc" },
    take: 6,
    where: { anonymisedAt: null, businessId, phone: { startsWith: UNUSED } },
  });
  const units = await opsDb.sellingUnit.findMany({
    include: { variant: { include: { product: true } } },
    orderBy: { price: "desc" },
    take: 5,
    where: {
      businessId,
      status: "ACTIVE",
      variant: {
        product: { kind: "STOCKED", status: "ACTIVE", tracksBatches: false },
        status: "ACTIVE",
      },
    },
  });
  const [unit] = units;
  if (customers.length < 5 || !unit) return say(`${name}: too little to fill`);

  if ((await opsDb.invoice.count({ where: { businessId } })) === 0) {
    const write = async (
      kind: "INVOICE" | "QUOTE",
      who: number,
      days: number,
      count: number,
    ) => {
      const input: InvoiceInput = {
        branchId: branch.id,
        customerAddress:
          ["Osu, Accra", "Kejetia, Kumasi", "Tamale Central"][who % 3] ?? null,
        customerId: customers[who % customers.length]?.id ?? "",
        customerTin: null,
        dueOn: inDays(days),
        id: newId(),
        kind,
        lines: [
          ...units.slice(0, 1 + (who % 3)).map((one) => ({
            count: Quantity.of(BigInt(count) * 1000n),
            discount: Money.of(0n),
            id: newId(),
            name: [one.variant.product.name, one.variant.name]
              .filter(Boolean)
              .join(", "),
            unit: one.name,
            unitId: one.id,
            unitPrice: Money.of(one.price),
          })),
          {
            count: Quantity.of(1000n),
            discount: Money.of(0n),
            id: newId(),
            name: "Delivery",
            unit: "trip",
            unitId: null,
            unitPrice: Money.of(3000n),
          },
        ],
        note: "Thank you for your order.",
        reference: null,
        terms: "Pay by mobile money from this invoice's link, or in the shop.",
      };
      return saveInvoice(session, businessId, input);
    };
    const issue = async (...what: Parameters<typeof write>) =>
      issueInvoice(session, businessId, (await write(...what)).id);
    const pay = (id: string, amount: bigint, method: "BANK" | "CASH") =>
      payInvoice(session, businessId, id, {
        amount,
        id: newId(),
        method,
        reference: null,
      });
    await issue("INVOICE", 0, 14, 2);
    // Due today: from tomorrow it is overdue, by itself.
    await issue("INVOICE", 1, 0, 1);
    const part = await issue("INVOICE", 2, 10, 2);
    await pay(part.id, BigInt(part.left) / 2n, "BANK");
    const paid = await issue("INVOICE", 3, 7, 1);
    await pay(paid.id, BigInt(paid.left), "CASH");
    await write("INVOICE", 4, 21, 3);
    await issue("QUOTE", 0, 30, 5);
    await declineQuote(
      session,
      businessId,
      (await issue("QUOTE", 1, 14, 4)).id,
    );
    await invoiceFromQuote(
      session,
      businessId,
      (await issue("QUOTE", 2, 14, 1)).id,
    );
  }

  if (
    !(await opsDb.supplier.count({
      where: { businessId, contact: { not: null } },
    }))
  )
    await addSupplier(session, businessId, {
      contact: "Kwesi",
      id: newId(),
      location: "Abossey Okai, Accra",
      name: "Kwesi Wholesale Depot",
      note: "Delivers on Tuesdays and Fridays",
      phone: "+233222000451",
    }).catch((error: unknown) => {
      if (!(error instanceof AppError)) throw error;
    });

  if (!(await opsDb.supportRequest.count({ where: { businessId } })))
    for (const [topic, message] of [
      ["PAYMENT", "A customer says they paid but it still shows as waiting."],
      ["STOCK", "How do I bring in my product list from Excel?"],
    ] as const)
      await askSupport(session, businessId, { id: newId(), message, topic });

  await withTenant(businessId, async (tx) => {
    const members = await tx.membership.findMany({
      orderBy: { id: "asc" },
      where: { businessId, status: "ACTIVE" },
    });
    const cashier = members.find((one) => one.role === "CASHIER");
    const [customer] = customers;
    if (customer && !(await tx.customerAlias.count({ where: { businessId } })))
      await tx.customerAlias.create({
        data: { aliasId: newId(), businessId, customerId: customer.id },
      });
    if (cashier && !(await tx.saleOverride.count({ where: { businessId } })))
      await tx.saleOverride.create({
        data: {
          approvedBy: owner.id,
          branchId: branch.id,
          businessId,
          // Given and let run out, unused.
          expiresAt: new Date(NOW.getTime() - DAY),
          givenTo: cashier.id,
          id: newId(),
        },
      });
    if (
      big &&
      cashier?.allBranches &&
      cashier.name !== null &&
      !(await tx.membershipBranch.count({ where: { businessId } }))
    ) {
      await tx.membership.update({
        data: { allBranches: false },
        where: { businessId_id: { businessId, id: cashier.id } },
      });
      await tx.membershipBranch.create({
        data: { branchId: branch.id, businessId, membershipId: cashier.id },
      });
    }
  });

  // An amount taken first, and what it was for said after.
  if (!(await opsDb.saleDetailAttachment.count({ where: { businessId } }))) {
    const total = Money.of(unit.price);
    const saleId = newId();
    await sellOnWeb(session, businessId, {
      amount: total,
      branchId: branch.id,
      customerId: null,
      id: saleId,
      lines: [],
      note: null,
      tenders: [
        { amount: total, id: newId(), method: "CASH", reference: null },
      ],
      total,
    });
    await attachByMember(session, businessId, saleId, {
      id: newId(),
      lines: [
        {
          count: Quantity.of(1000n),
          discount: Money.of(0n),
          factor: Quantity.of(unit.factor),
          id: newId(),
          lineTotal: total,
          name: unit.variant.product.name,
          taxParts: [],
          unitId: unit.id,
          unitPrice: total,
          variantId: unit.variantId,
        },
      ],
    }).catch((error: unknown) => {
      say(`${name}: details not attached, ${String(error)}`);
    });
  }
  say(`${name}: filled`);
}

/** What belongs to Omari, and what no trading shop should have switched on. */
async function platform(quiet: { id: string; name: string }) {
  const operator = await opsDb.operator.findFirst({
    include: { role: true },
    orderBy: { createdAt: "asc" },
    where: {
      role: { system: true },
      status: "ACTIVE",
    },
  });
  const businessId = quiet.id;
  if (operator && !(await opsDb.announcement.count()))
    await publishAnnouncement(
      {
        id: operator.id,
        name: operator.name,
        permissions: new Set(permissionsOf(operator.role)),
      } as unknown as Parameters<typeof publishAnnouncement>[0],
      {
        body: "You can now sell in your browser, keep your suppliers together, and send quotes and invoices your customers pay online.",
        endsOn: inDays(14),
        id: newId(),
        kind: "INFO",
        planId: null,
        title: "New in Omari: sell on the web, suppliers and invoices",
      },
    );
  await withTenant(businessId, async (tx) => {
    const members = await tx.membership.findMany({
      orderBy: { id: "asc" },
      where: { businessId },
    });
    const from = members.find((one) => one.role === "OWNER");
    const to = members.find((one) => one.role !== "OWNER");
    if (
      from &&
      to &&
      !(await tx.ownershipTransfer.count({ where: { businessId } }))
    )
      await tx.ownershipTransfer.create({
        data: {
          businessId,
          decidedAt: NOW,
          fromMembershipId: from.id,
          id: newId(),
          status: "CANCELLED",
          toMembershipId: to.id,
        },
      });
    // Accounts of its own, neither in use: made-up keys must carry nothing.
    if (!(await tx.ownSmsAccount.count({ where: { businessId } })))
      await tx.ownSmsAccount.create({
        data: {
          businessId,
          credentialsEnc: sealField(
            JSON.stringify({ apiKey: "sample" }),
            businessId,
          ),
          enabled: false,
          keyHint: "mple",
          provider: "arkesel",
          senderName: "GOODHEALTH",
        },
      });
    if (!(await tx.ownPaymentAccount.count({ where: { businessId } })))
      await tx.ownPaymentAccount.create({
        data: {
          businessId,
          credentialsEnc: sealField(
            JSON.stringify({ secretKey: "sample" }),
            businessId,
          ),
          inUse: false,
          keyHint: "mple",
          live: false,
          provider: "paystack",
          webhookToken: newToken(),
        },
      });
    const attempt = await tx.paymentAttempt.findFirst({
      orderBy: { id: "asc" },
      where: { businessId, status: "SUCCEEDED" },
    });
    if (
      attempt &&
      from &&
      !(await tx.paymentRefund.count({ where: { businessId } }))
    )
      await tx.paymentRefund.create({
        data: {
          amount: attempt.amount,
          attemptId: attempt.id,
          businessId,
          evidenceClass: "MERCHANT_REPORTED",
          id: newId(),
          method: "CASH",
          note: "Paid twice, given back at the counter",
          recordedBy: from.id,
        },
      });
  });
  if (!(await opsDb.ussdSession.count()))
    await opsDb.ussdSession.create({
      data: {
        businessId,
        endReason: "Hung up before paying",
        gateway: "memory",
        gatewaySessionId: `sample-${newToken()}`,
        id: newId(),
        msisdn: `${UNUSED}2000452`,
        network: "MTN",
        state: "ENDED",
      },
    });
  // The value it already has: written down, and nothing behaves otherwise.
  if (!(await opsDb.platformSetting.count()))
    await opsDb.platformSetting.create({
      data: { key: "credit.link_days", value: 7 },
    });
  say(`Omari and ${quiet.name}: filled`);
}

const trading = await opsDb.business.findMany({
  orderBy: { createdAt: "asc" },
  select: { id: true, name: true, rolePermissions: true },
  where: { status: "APPROVED" },
});
const busy: { id: string; name: string; sales: number }[] = [];
for (const { id, name } of trading) {
  const sales = await opsDb.sale.count({ where: { businessId: id } });
  if (sales > 50) busy.push({ id, name, sales });
}
busy.sort((a, b) => b.sales - a.sales);
for (const [at, one] of busy.entries()) await fill(one.id, one.name, at < 2);
// The least busy of them: a sample shop of the console, not a tester's.
const quiet = busy.at(-1);
if (quiet) await platform(quiet);
await Promise.all([appDb.$disconnect(), opsDb.$disconnect()]);

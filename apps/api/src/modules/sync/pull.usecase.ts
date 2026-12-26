import {
  type Access as MemberAccess,
  AppError,
  can,
  localPhone,
  outranks,
  type PullPage,
  type StaffOnPhone,
} from "@omari/core";

import { z } from "zod";

import type { DeviceContext } from "../devices";

import { ACCESS, permissionsIn } from "../../platform/authz";
import { type Tx, withTenant } from "../../platform/db";
import { setting } from "../../platform/settings";
import { phoneTax } from "../tax";

/** The most rows one answer carries. */
export const PULL_PAGE = 500;

/**
 * How far behind the last pass a new one starts (design 7.10): a change
 * committed a little out of order is read again instead of missed. No
 * transaction runs longer than 30 seconds, so five minutes is ample.
 */
export const OVERLAP_MS = 5 * 60_000;

/** How stale a phone's last-seen time may get before a pull refreshes it. */
const SEEN_EVERY_MS = 10 * 60_000;

/** What is pulled, in the order a phone needs it: a row never names one it has not been sent. */
const ENTITIES = [
  "categories",
  "products",
  "variants",
  "units",
  "stock",
  "customers",
] as const;
type Entity = (typeof ENTITIES)[number];

/**
 * Where a phone is in its pulling. `from` is the stamp everything after
 * which is wanted (null: everything). `at` is the entity being read and
 * `after` the last row of it sent, by stamp and id. `started` is when this
 * pass began, which the next pass starts a little before. `access` names
 * what this pass carries of what only some roles may see.
 */
interface Cursor {
  after: [stamp: string, id: string] | null;
  access: string;
  at: number;
  from: null | string;
  started: string;
}

const zStamp = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
const zCursor = z.strictObject({
  after: z.tuple([zStamp, z.uuid()]).nullable(),
  at: z
    .number()
    .int()
    .min(0)
    .max(ENTITIES.length - 1),
  access: z.string().max(8),
  from: zStamp.nullable(),
  started: zStamp,
});

/** Reads a cursor the phone passed back. Anything else is refused, and the phone starts over. */
function readCursor(text: string): Cursor {
  try {
    return zCursor.parse(
      JSON.parse(Buffer.from(text, "base64url").toString("utf8")),
    );
  } catch {
    throw new AppError("VALIDATION_FAILED", "not a pull cursor");
  }
}

const writeCursor = (cursor: Cursor): string =>
  Buffer.from(JSON.stringify(cursor)).toString("base64url");

/** A time as the database keeps it, to the microsecond. */
const stampOf = (at: Date): string => `${at.toISOString().slice(0, -1)}000Z`;

interface Row {
  id: string;
  stamp: string;
}

/**
 * One entity's rows that changed after the cursor, oldest change first.
 * Rows are compared by the database's own microsecond stamps, so a page
 * never ends inside a millisecond and reads the same rows again.
 */
async function read(
  tx: Tx,
  device: DeviceContext,
  entity: Entity,
  cursor: Cursor,
  limit: number,
): Promise<(Record<string, unknown> & Row)[]> {
  const { branchId, businessId } = device;
  const from = cursor.from ?? "0001-01-01T00:00:00.000000Z";
  const [afterStamp, afterId] = cursor.after ?? [
    from,
    "00000000-0000-0000-0000-000000000000",
  ];
  const stamp = (table: string) =>
    `to_char(${table}.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS stamp`;
  const changed = (table: string, id = "id") =>
    `${table}.business_id = $1::uuid AND ${table}.updated_at > $2::timestamptz
     AND (${table}.updated_at, ${table}.${id}) > ($3::timestamptz, $4::uuid)
     ORDER BY ${table}.updated_at, ${table}.${id} LIMIT $5`;
  const sql: Record<Entity, string> = {
    customers: `SELECT k.id, ${stamp("k")}, k.name, k.phone,
        k.anonymised_at IS NOT NULL AS deleted
      FROM customer k WHERE ${changed("k")}`,
    categories: `SELECT c.id, ${stamp("c")}, c.name, c.position,
        c.deleted_at IS NOT NULL AS deleted
      FROM category c WHERE ${changed("c")}`,
    products: `SELECT p.id, ${stamp("p")}, p.name, p.kind, p.category_id, p.status, p.image_key, p.tax_category_id
      FROM product p WHERE ${changed("p")}`,
    stock: `SELECT s.variant_id AS id, ${stamp("s")}, s.on_hand::text, s.reorder_at::text,
        s.average_cost::text
      FROM stock_position s
      WHERE s.branch_id = $6::uuid AND ${changed("s", "variant_id")}`,
    units: `SELECT u.id, ${stamp("u")}, u.variant_id, u.name, u.factor::text, u.barcode, u.status,
        COALESCE(o.price, u.price)::text AS price
      FROM selling_unit u
      LEFT JOIN branch_price_override o
        ON o.business_id = u.business_id AND o.selling_unit_id = u.id AND o.branch_id = $6::uuid
      WHERE ${changed("u")}`,
    variants: `SELECT v.id, ${stamp("v")}, v.product_id, v.name, v.base_unit, v.status
      FROM variant v WHERE ${changed("v")}`,
  };
  const branch = entity === "stock" || entity === "units" ? [branchId] : [];
  return tx.$queryRawUnsafe(
    sql[entity],
    businessId,
    from,
    afterStamp,
    afterId,
    limit,
    ...branch,
  );
}

type Changes = PullPage["changes"];

/** What only some roles may be sent. */
interface Access {
  costs: boolean;
  customers: boolean;
}
/** The same, as a cursor carries it: a letter for each thing allowed. */
const accessKey = (access: Access): string =>
  `${access.costs ? "c" : ""}${access.customers ? "k" : ""}`;

/** A row as the phone is sent it. Cost only when this pass carries cost. */
function place(
  changes: Changes,
  entity: Entity,
  row: Record<string, unknown>,
  { costs }: Access,
): void {
  const text = (key: string) => row[key] as string;
  const or = (key: string) => (row[key] as null | string) ?? null;
  switch (entity) {
    case "categories":
      changes.categories.push({
        deleted: row.deleted as boolean,
        id: text("id"),
        name: text("name"),
        position: row.position as number,
      });
      break;
    case "customers":
      changes.customers.push({
        deleted: row.deleted as boolean,
        id: text("id"),
        name: text("name"),
        phone: text("phone"),
      });
      break;
    case "products":
      changes.products.push({
        categoryId: or("category_id"),
        id: text("id"),
        imageUrl: row.image_key ? `/images/${text("image_key")}` : null,
        kind: row.kind as "RECIPE" | "STOCKED" | "UNTRACKED",
        name: text("name"),
        status: row.status as "ACTIVE" | "ARCHIVED",
        taxCategoryId: or("tax_category_id"),
      });
      break;
    case "stock":
      changes.stock.push({
        onHand: text("on_hand"),
        reorderAt: or("reorder_at"),
        variantId: text("id"),
        ...(costs ? { averageCost: or("average_cost") } : {}),
      });
      break;
    case "units":
      changes.units.push({
        barcode: or("barcode"),
        factor: text("factor"),
        id: text("id"),
        name: text("name"),
        price: text("price"),
        status: row.status as "ACTIVE" | "ARCHIVED",
        variantId: text("variant_id"),
      });
      break;
    case "variants":
      changes.variants.push({
        baseUnit: text("base_unit"),
        id: text("id"),
        name: or("name"),
        productId: text("product_id"),
        status: row.status as "ACTIVE" | "ARCHIVED",
      });
      break;
  }
}

/**
 * The member signed in, who sells on this phone. An older app also switched
 * between staff by PIN, so it is still sent those who have one, and never
 * anyone above the member signed in: a PIN can be guessed from what checks it, so a
 * Cashier's phone must not hold a Manager's or the Owner's. A branch has a
 * handful of staff, so they are sent whole each time.
 */
async function staffFor(
  tx: Tx,
  device: DeviceContext,
): Promise<{ me: MemberAccess; staff: StaffOnPhone[] }> {
  const signedIn = await tx.membership.findUniqueOrThrow({
    select: ACCESS,
    where: {
      businessId_id: { businessId: device.businessId, id: device.membershipId },
    },
  });
  const members = await tx.membership.findMany({
    orderBy: { id: "asc" },
    select: {
      id: true,
      name: true,
      person: { select: { phone: true } },
      pinSalt: true,
      pinVerifier: true,
      ...ACCESS,
    },
    take: 200,
    where: {
      OR: [
        { id: device.membershipId },
        {
          OR: [
            { allBranches: true },
            { role: "OWNER" },
            { branches: { some: { branchId: device.branchId } } },
          ],
          pinVerifier: { not: null },
        },
      ],
      status: "ACTIVE",
    },
  });
  const me = { permissions: permissionsIn(signedIn) };
  return {
    me,
    staff: members
      .map((member) => ({ ...member, permissions: permissionsIn(member) }))
      // Nor anyone who may approve what the member signed in may not.
      .filter(
        (member) =>
          !outranks(member.role, signedIn.role) &&
          (can(me, "sale.approve_override") ||
            !can(member, "sale.approve_override")),
      )
      .map((member) => ({
        id: member.id,
        name: member.name ?? localPhone(member.person.phone),
        permissions: member.permissions,
        pinSalt: member.pinSalt ?? "",
        pinVerifier: member.pinVerifier ?? "",
        role: member.role,
      })),
  };
}

/**
 * One page of what a phone needs to work offline (design 7.10): its shop,
 * its branch's staff, and the catalogue and stock rows that changed since
 * its cursor. With no cursor it is sent everything, page by page, and can
 * stop and carry on from the last page it kept. After a full pass, each
 * new pass starts five minutes before the last one began.
 *
 * What is sent follows the member signed in on the phone: cost goes only
 * to a role that may see cost. If that changes, the phone is told to start
 * over, so a Cashier's phone never keeps what a Manager's was sent.
 *
 * The phone says how much it still holds, which is kept as its heartbeat.
 */
export async function pull(
  device: DeviceContext,
  report: {
    appVersion?: string;
    cursor?: string;
    oldest?: string;
    queued?: number;
  },
): Promise<PullPage> {
  return withTenant(device.businessId, async (tx) => {
    const [business, branch] = [
      await tx.business.findFirstOrThrow({ select: { name: true } }),
      await tx.branch.findFirstOrThrow({
        select: { name: true },
        where: { id: device.branchId },
      }),
    ];
    const { me, staff } = await staffFor(tx, device);
    const settings = await tx.businessSettings.findUnique({
      select: {
        appStockTools: true,
        discountLimitBp: true,
        offlineWindowDays: true,
      },
      where: { businessId: device.businessId },
    });
    const allowed: Access = {
      costs: can(me, "cost.view"),
      customers: can(me, "customer.view"),
    };
    const access = accessKey(allowed);
    const now = stampOf(new Date());
    const held = report.cursor ? readCursor(report.cursor) : null;
    // A fresh start: no cursor, or one made for a role that saw otherwise.
    const reset = held?.access !== access;
    let cursor: Cursor =
      held && !reset
        ? held
        : { access, after: null, at: 0, from: null, started: now };

    const changes: Changes = {
      categories: [],
      customers: [],
      products: [],
      stock: [],
      units: [],
      variants: [],
    };
    let room = PULL_PAGE;
    let more = false;
    while (cursor.at < ENTITIES.length) {
      const entity = ENTITIES[cursor.at];
      if (!entity) break;
      // Customers go only to a member who may see them.
      const rows =
        entity === "customers" && !allowed.customers
          ? []
          : await read(tx, device, entity, cursor, room + 1);
      const page = rows.slice(0, room);
      for (const row of page) place(changes, entity, row, allowed);
      const last = page.at(-1);
      if (rows.length > room && last) {
        cursor = { ...cursor, after: [last.stamp, last.id] };
        more = true;
        break;
      }
      room -= page.length;
      cursor = { ...cursor, after: null, at: cursor.at + 1 };
    }
    if (!more)
      // The pass is done. The next begins a little before this one did.
      cursor = {
        access,
        after: null,
        at: 0,
        from: stampOf(new Date(Date.parse(cursor.started) - OVERLAP_MS)),
        started: now,
      };

    const stale = new Date(Date.now() - SEEN_EVERY_MS);
    const heartbeat = {
      ...(report.appVersion ? { appVersion: report.appVersion } : {}),
      oldestQueuedAt: report.oldest ? new Date(report.oldest) : null,
      queueLength: report.queued ?? null,
    };
    // Written when it says something new, or the last word is getting old.
    await tx.device.updateMany({
      data: { ...heartbeat, lastSeenAt: new Date() },
      where: {
        id: device.deviceId,
        OR: [
          { lastSeenAt: null },
          { lastSeenAt: { lt: stale } },
          { NOT: { queueLength: heartbeat.queueLength } },
          { queueLength: null },
        ],
      },
    });
    return {
      access: allowed,
      branch,
      business,
      changes,
      cursor: writeCursor(cursor),
      device: { code: device.code },
      me: device.membershipId,
      more,
      reset,
      settings: {
        discountLimitBp: settings?.discountLimitBp ?? 500,
        offlineWindowDays: settings?.offlineWindowDays ?? 7,
        providerPaused: (await setting("pay.provider_paused")) === 1,
        stockTools: settings?.appStockTools ?? false,
        subscriptionSuspended:
          (
            await tx.subscription.findUnique({
              select: { status: true },
              where: { businessId: device.businessId },
            })
          )?.status === "SUSPENDED",
        tax: await phoneTax(tx, device.businessId),
      },
      staff,
    };
  });
}

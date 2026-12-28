import {
  AppError,
  type ShopBasketLine,
  type ShopBasketView,
  type ShopItem,
  type ShopItems,
  Money,
  newId,
  Quantity,
} from "@omari/core";

import { Prisma } from "../../../generated/prisma/client";
import type { Tx } from "../../platform/db";
import { imageUrlOf } from "../catalogue";
import { wouldSellExpired } from "../stock";
import { type Priced, priced } from "./web-sale.usecase";

/*
 * What a customer finds on a shop's own QR page: the shop's products and
 * their prices, and nothing of what is in stock. They have the goods in
 * their hands, so a product the book says is finished can still be paid for.
 */

interface Place {
  branchId: string;
  businessId: string;
}

const { sql } = Prisma;
/** As much as a phone shows before typing more is quicker. */
const SHOWN = 30;
const RECENT = 8;
/** The sales looked through for what was bought lately. */
const LOOKED = 200;

interface Row {
  id: string;
  image_key: null | string;
  name: string;
  price: bigint;
  unit: string;
}
const toItem = (row: Row): ShopItem => ({
  imageUrl: imageUrlOf(row.image_key),
  name: row.name,
  price: row.price.toString(),
  unit: row.unit,
  unitId: row.id,
});

/** Letters of Ghanaian languages as people type them on a phone without them. */
const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replaceAll("ɛ", "e")
    .replaceAll("ɔ", "o")
    .replaceAll("ŋ", "n");

/** Everything on sale at a branch, at the branch's own price. */
const onSale = ({ branchId, businessId }: Place) => sql`
  FROM selling_unit u
  JOIN variant v ON v.business_id = u.business_id AND v.id = u.variant_id
  JOIN product p ON p.business_id = v.business_id AND p.id = v.product_id
  LEFT JOIN category c ON c.business_id = p.business_id AND c.id = p.category_id
    AND c.deleted_at IS NULL
  LEFT JOIN branch_price_override b ON b.business_id = u.business_id
    AND b.selling_unit_id = u.id AND b.branch_id = ${branchId}::uuid
  WHERE u.business_id = ${businessId}::uuid AND u.status = 'ACTIVE'
    AND v.status = 'ACTIVE' AND p.status = 'ACTIVE'
    AND COALESCE(b.price, u.price) > 0`;
const COLUMNS = sql`u.id, u.name AS unit, u.factor, p.image_key,
  p.name || COALESCE(', ' || v.name, '') AS name, COALESCE(b.price, u.price) AS price`;

/** Whether the branch has anything a customer could pick. */
export async function hasShopItems(tx: Tx, place: Place): Promise<boolean> {
  const found = await tx.$queryRaw<unknown[]>`
    SELECT 1 ${onSale(place)} LIMIT 1`;
  return found.length > 0;
}

/**
 * Products by what a customer types: every word must be found, in any
 * order, in the name, the kind or the category. "shoe" finds Green shoes and
 * Shoeler; "cocacola" finds Coca-Cola; and a word nothing holds is matched
 * to the ones spelt most like it. A whole word, or its plural, counts for
 * more than the start of one, and that for more than the middle.
 *
 * ponytail: reads one shop's whole list each time, a few thousand rows; give
 * the name a trigram index when a shop has a hundred thousand.
 */
async function searched(tx: Tx, place: Place, typed: string) {
  const words = plain(typed).split(/\s+/).filter(Boolean).slice(0, 6);
  if (words.length === 0) return [];
  const code = typed.trim();
  // Each thing's words are made plain once, however many words are typed.
  const listed = sql`
    SELECT ${COLUMNS}, u.barcode,
      ' ' || regexp_replace(translate(lower(concat_ws(' ', p.name, v.name, u.name, c.name)),
        'ɛɔŋáàâäãéèêëíìîïóòôöõúùûüñç', 'eonaaaaaeeeeiiiiooooouuuunc'),
        '[^[:alnum:]]+', ' ', 'g') || ' ' AS said
    ${onSale(place)}`;
  const found = await tx.$queryRaw<Row[]>`
    WITH listed AS MATERIALIZED (${listed})
    SELECT l.id, l.unit, l.image_key, l.name, l.price
    FROM listed l
    CROSS JOIN LATERAL (
      SELECT min(s.score) AS worst, sum(s.score) AS total FROM (
        SELECT CASE
          WHEN strpos(l.said, ' ' || w || ' ') > 0
            OR strpos(l.said, ' ' || w || 's ') > 0 THEN 4
          WHEN strpos(l.said, ' ' || w) > 0 THEN 3
          WHEN strpos(l.said, w) > 0 THEN 2
          WHEN strpos(replace(l.said, ' ', ''), w) > 0 THEN 1
          ELSE 0
        END AS score
        FROM unnest(${words}::text[]) AS w
      ) s
    ) m
    WHERE m.worst > 0 OR l.barcode = ${code}
    ORDER BY (l.barcode = ${code}) IS TRUE DESC, m.total DESC,
      strpos(l.said, ${words[0] ?? ""}), l.name, l.factor
    LIMIT ${SHOWN}`;
  if (found.length > 0) return found;
  // Nothing has the words themselves: the ones spelt most like them.
  return tx.$queryRaw<Row[]>`
    WITH listed AS MATERIALIZED (${listed})
    SELECT l.id, l.unit, l.image_key, l.name, l.price
    FROM listed l
    CROSS JOIN LATERAL (
      SELECT min(word_similarity(w, l.said)) AS worst
      FROM unnest(${words}::text[]) AS w
    ) m
    WHERE m.worst >= 0.35
    ORDER BY m.worst DESC, l.name, l.factor LIMIT ${SHOWN}`;
}

/** What this branch sold last, each once: nothing of who bought it. */
const recent = (tx: Tx, place: Place) => tx.$queryRaw<Row[]>`
  WITH lately AS (
    SELECT l.selling_unit_id AS unit_id, max(s.nth) AS nth
    FROM (
      SELECT id, row_number() OVER (ORDER BY id) AS nth FROM (
        SELECT id FROM sale
        WHERE business_id = ${place.businessId}::uuid
          AND branch_id = ${place.branchId}::uuid AND status = 'COMPLETED'
        ORDER BY id DESC LIMIT ${LOOKED}
      ) last
    ) s
    JOIN sale_line l ON l.business_id = ${place.businessId}::uuid AND l.sale_id = s.id
    WHERE l.selling_unit_id IS NOT NULL GROUP BY 1
  )
  SELECT x.id, x.unit, x.image_key, x.name, x.price
  FROM (SELECT ${COLUMNS} ${onSale(place)}) x
  JOIN lately ON lately.unit_id = x.id
  ORDER BY lately.nth DESC, x.name LIMIT ${RECENT}`;

/** The first products by name, for a branch that has sold nothing yet. */
const first = (tx: Tx, place: Place) => tx.$queryRaw<Row[]>`
  SELECT ${COLUMNS} ${onSale(place)} ORDER BY p.name, v.name, u.factor LIMIT ${RECENT}`;

/** What was typed for, or without it what was bought here lately. */
export async function shopItems(
  tx: Tx,
  place: Place,
  search?: string,
): Promise<ShopItems> {
  if (search?.trim())
    return {
      items: (await searched(tx, place, search)).map(toItem),
      recent: false,
    };
  const lately = await recent(tx, place);
  return {
    items: (lately.length > 0 ? lately : await first(tx, place)).map(toItem),
    recent: lately.length > 0,
  };
}

/** The basket a customer picked, at the shop's prices and tax now. */
export async function priceShopBasket(
  tx: Tx,
  { branchId, businessId }: Place,
  picked: readonly ShopBasketLine[],
  now: Date = new Date(),
): Promise<Priced> {
  const sale = await priced(
    tx,
    businessId,
    {
      amount: null,
      branchId,
      lines: picked.map(({ count, unitId }) => ({
        count: Quantity.of(BigInt(count) * 1000n),
        discount: Money.of(0n),
        id: newId(),
        unitId,
      })),
    },
    now,
  );
  // Nobody at a counter is there to let a thing past its date be sold.
  for (const line of sale.lines)
    if (
      await wouldSellExpired(
        tx,
        { branchId, businessId, variantId: line.variantId },
        Quantity.of((line.count * line.factor) / 1000n),
        now,
      )
    )
      throw new AppError("EXPIRED_STOCK", "stock past its date");
  return sale;
}

export const basketView = (sale: Priced): ShopBasketView => {
  const goods = sale.lines.reduce(
    (sum, line) => sum + (line.unitPrice * line.count) / 1000n,
    0n,
  );
  return {
    lines: sale.lines.map((line) => ({
      count: Number(line.count / 1000n),
      name: line.name.replace(/, piece$/, ""),
      total: Money.toWire(line.lineTotal),
      unitId: line.unitId ?? "",
    })),
    taxAdded: sale.taxInclusive ? "0" : (sale.total - goods).toString(),
    total: Money.toWire(sale.total),
  };
};

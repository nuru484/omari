import type { Db } from "./db/db";

/** Something this phone can sell, found in what it holds. */
export interface LocalItem {
  /** What it is counted in. */
  baseUnit: string;
  /** What its colour at the counter is fixed by; null where it is in no category. */
  category: null | string;
  /** The unit's own barcode, when the find was by barcode. */
  barcode: null | string;
  /** 1 when it is counted in stock; 0 for a service or something made to order. */
  counted: number;
  /** Thousandths of the base unit one of the unit holds. */
  factor: string;
  /** Its product's photo, as a path under the API; null while it has none. */
  imageUrl: null | string;
  name: string;
  /** The server's last figure less what this phone has sold and not yet synced. */
  onHand: string;
  /** Pesewas at this branch. */
  price: string;
  productId: string;
  /** What it is taxed under; null for the business's default category. */
  taxCategoryId: null | string;
  unit: string;
  unitId: string;
  variantId: string;
}

const ITEM = `
  SELECT u.id AS unitId, u.name AS unit, u.factor, u.price, u.barcode,
         v.id AS variantId, v.name, v.base_unit AS baseUnit, p.id AS productId,
         p.image_url AS imageUrl,
         p.tax_category_id AS taxCategoryId,
         (p.kind = 'STOCKED') AS counted,
         (SELECT c.name FROM categories c WHERE c.id = p.category_id) AS category,
         CAST(CAST(v.on_hand AS INTEGER) - COALESCE((
           SELECT SUM(CAST(l.quantity AS INTEGER)) FROM sale_lines l
           JOIN sales s ON s.id = l.sale_id
           WHERE s.sync = 'waiting' AND l.variant_id = v.id
         ), 0) AS TEXT) AS onHand
  FROM units u
  JOIN variants v ON v.id = u.variant_id
  JOIN products p ON p.id = v.product_id
  WHERE u.status = 'ACTIVE' AND v.status = 'ACTIVE' AND p.status = 'ACTIVE'`;

/**
 * The selling unit a barcode is on, from what the phone holds: no network,
 * and one indexed read, so a scan lands in the basket at once (design 13,
 * barcode to basket under a second).
 */
export const findBarcode = async (
  db: Db,
  barcode: string,
): Promise<LocalItem | null> =>
  (await db.get<LocalItem>(`${ITEM} AND u.barcode = ? LIMIT 1`, [
    barcode.trim(),
  ])) ?? null;

/**
 * What matches a few typed letters, by name, each with the smallest unit it
 * is sold in. Words may come in any order: "milo tin" finds "Tin of Milo".
 */
export async function searchLocal(
  db: Db,
  text: string,
  limit = 50,
): Promise<LocalItem[]> {
  const words = text.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (words.length === 0) return [];
  // LIKE's own wildcards in what was typed are matched as themselves.
  const like = words.map(
    (word) => `%${word.replace(/[\\%_]/g, (char) => `\\${char}`)}%`,
  );
  return db.all<LocalItem>(
    `${ITEM}
      AND ${words.map(() => "v.name LIKE ? ESCAPE '\\'").join(" AND ")}
      AND u.id = (
        SELECT s.id FROM units s
        WHERE s.variant_id = v.id AND s.status = 'ACTIVE'
        ORDER BY CAST(s.factor AS INTEGER), s.id LIMIT 1
      )
    ORDER BY v.name COLLATE NOCASE LIMIT ?`,
    [...like, limit],
  );
}

/** Every unit a variant is sold in, smallest first: the choices for "Sold as". */
export const unitsOf = (db: Db, variantId: string): Promise<LocalItem[]> =>
  db.all<LocalItem>(
    `${ITEM} AND v.id = ? ORDER BY CAST(u.factor AS INTEGER), u.id`,
    [variantId],
  );

/** What this phone sold last, newest first, each as the unit it was sold in. */
export const recentItems = (db: Db, limit = 12): Promise<LocalItem[]> =>
  db.all<LocalItem>(
    `${ITEM} AND u.id IN (SELECT unit_id FROM sale_lines)
     ORDER BY (SELECT MAX(l.rowid) FROM sale_lines l WHERE l.unit_id = u.id) DESC
     LIMIT ?`,
    [limit],
  );

/**
 * What the phone holds by name, each as the smallest unit it is sold in: the
 * shelf before anything is typed, or one category of it.
 */
export const browseLocal = (
  db: Db,
  categoryId?: string,
  limit = 120,
): Promise<LocalItem[]> =>
  db.all<LocalItem>(
    `${ITEM}
      AND u.id = (
        SELECT s.id FROM units s
        WHERE s.variant_id = v.id AND s.status = 'ACTIVE'
        ORDER BY CAST(s.factor AS INTEGER), s.id LIMIT 1
      )
      ${categoryId ? "AND p.category_id = ?" : ""}
    ORDER BY v.name COLLATE NOCASE LIMIT ?`,
    categoryId ? [categoryId, limit] : [limit],
  );

/** The categories with something to sell in them, in the shop's own order. */
export const localCategories = (
  db: Db,
): Promise<{ id: string; name: string }[]> =>
  db.all<{ id: string; name: string }>(
    `SELECT c.id, c.name FROM categories c
     WHERE EXISTS (
       SELECT 1 FROM products p JOIN variants v ON v.product_id = p.id
       WHERE p.category_id = c.id AND p.status = 'ACTIVE' AND v.status = 'ACTIVE'
     )
     ORDER BY c.position, c.name COLLATE NOCASE`,
    [],
  );

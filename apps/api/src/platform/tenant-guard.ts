import type { Db } from "./db";

/**
 * Tables whose business_id may be null, for rows that belong to no business.
 * They still need forced row-level security and a policy.
 */
const PLATFORM_ROWS_ALLOWED = new Set([
  "audit_event",
  "outbox_event",
  // A dial has no business until its shop code is entered (design 7.14).
  "ussd_session",
]);

interface TenantTable {
  forced: boolean;
  has_id: boolean;
  name: string;
  not_null: boolean;
  policies: number;
  rls: boolean;
}

interface ForeignKey {
  constraint: string;
  from_has_business: boolean;
  from_table: string;
  to_has_business: boolean;
  to_table: string;
}

/**
 * Every rule of design 3.6 the schema can show: each table with business_id
 * has forced row-level security with a policy, a non-null business_id, a
 * (business_id, id) key others can reference, and references other tenant
 * tables only through business_id. Returns one line per breach.
 */
export async function tenantViolations(db: Db): Promise<string[]> {
  const tables = await db.$queryRaw<TenantTable[]>`
    SELECT c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
           a.attnotnull AS not_null,
           (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies,
           EXISTS (SELECT 1 FROM pg_attribute i
                   WHERE i.attrelid = c.oid AND i.attname = 'id' AND NOT i.attisdropped) AS has_id
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'business_id' AND NOT a.attisdropped
    WHERE c.relkind IN ('r', 'p')`;

  const composite = new Set(
    (
      await db.$queryRaw<{ name: string }[]>`
        SELECT c.relname AS name
        FROM pg_index x
        JOIN pg_class c ON c.oid = x.indrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        WHERE x.indisunique AND x.indpred IS NULL AND x.indnkeyatts = 2
          AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
               WHERE a.attrelid = c.oid AND a.attnum = ANY(x.indkey)) = ARRAY['business_id', 'id']`
    ).map((row) => row.name),
  );

  const keys = await db.$queryRaw<ForeignKey[]>`
    SELECT k.conname AS constraint, f.relname AS from_table, t.relname AS to_table,
           EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = k.conrelid
                   AND a.attname = 'business_id' AND a.attnum = ANY(k.conkey)) AS from_has_business,
           EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = k.confrelid
                   AND a.attname = 'business_id' AND a.attnum = ANY(k.confkey)) AS to_has_business
    FROM pg_constraint k
    JOIN pg_class f ON f.oid = k.conrelid
    JOIN pg_class t ON t.oid = k.confrelid
    JOIN pg_namespace n ON n.oid = f.relnamespace AND n.nspname = 'public'
    WHERE k.contype = 'f'`;

  const tenant = new Set(tables.map((table) => table.name));
  const breaches: string[] = [];
  for (const t of tables) {
    if (!t.rls) breaches.push(`${t.name}: row-level security is not enabled`);
    if (!t.forced) breaches.push(`${t.name}: row-level security is not forced`);
    if (t.policies === 0) breaches.push(`${t.name}: has no policy`);
    if (PLATFORM_ROWS_ALLOWED.has(t.name)) continue;
    if (!t.not_null) breaches.push(`${t.name}: business_id may be null`);
    if (t.has_id && !composite.has(t.name))
      breaches.push(`${t.name}: no unique key on (business_id, id)`);
  }
  for (const k of keys)
    if (
      tenant.has(k.from_table) &&
      tenant.has(k.to_table) &&
      !(k.from_has_business && k.to_has_business)
    )
      breaches.push(
        `${k.from_table}: ${k.constraint} reaches ${k.to_table} without business_id`,
      );
  return breaches.sort();
}

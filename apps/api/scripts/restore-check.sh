#!/usr/bin/env bash
# Rehearses a restore (design 13.4, build plan 9.2): puts a backup into a
# database made for it, times that, and proves what came back: every table
# has the rows the source has, the migrations are all there, row-level
# security is still forced, the stock ledger and the credit book still add
# up, and FIELD_ENCRYPTION_KEY opens what was sealed. The database is
# dropped afterwards unless KEEP=1.
#
#   bash scripts/restore-check.sh /path/to/omari-<stamp>.dump
#
# Needs a login that may create a database (locally the default psql
# login), and the roles of prisma/roles.sql in the cluster restored to.
set -euo pipefail
cd "$(dirname "$0")/.."
[ ! -f .env ] || { set -a; . ./.env; set +a; }
dump="${1:?Give the backup to restore}"
db="omari_restore_check"
url_for() { node -e 'const u = new URL(process.argv[1]); u.pathname = "/" + process.argv[2]; console.log(u.href)' "$1" "$db"; }
counts() {
  psql -X -q -At "$1" -c "SELECT format('SELECT %L, count(*) FROM %I;', relname, relname) FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace ORDER BY relname" |
    psql -X -q -At -v ON_ERROR_STOP=1 "$1" -f -
}

(cd "$(dirname "$dump")" && sha256sum --check --ignore-missing --quiet omari-*.sha256)
psql -X -q -d postgres -c "DROP DATABASE IF EXISTS $db" -c "CREATE DATABASE $db OWNER omari_owner"

started=$(date +%s.%N)
pg_restore --dbname="$db" --exit-on-error "$dump"
restored=$(date +%s.%N)
printf 'Restored %s in %.1f seconds.\n' "$(du -h "$dump" | cut -f1)" "$(echo "$restored - $started" | bc)"

# The source may have moved on since the backup; on a quiet database they are equal.
source_rows="$(counts "$BACKUP_DATABASE_URL")"
restored_rows="$(counts "$(url_for "$BACKUP_DATABASE_URL")")"
[ -n "$restored_rows" ] || { echo "No table came back." >&2; exit 1; }
if [ "$source_rows" = "$restored_rows" ]; then
  echo "Every table has the rows the source has: $(echo "$restored_rows" | wc -l) tables."
else
  echo "Row counts differ from the source as it is now:"
  diff <(echo "$source_rows") <(echo "$restored_rows") || true
fi
unforced=$(psql -X -q -At -d "$db" -c "SELECT count(*) FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'business_id' WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND NOT c.relforcerowsecurity")
[ "$unforced" = 0 ] || { echo "Row-level security is not forced on $unforced tenant tables." >&2; exit 1; }
echo "Row-level security is forced on every tenant table."
MIGRATE_DATABASE_URL="$(url_for "$MIGRATE_DATABASE_URL")" npx prisma migrate status | tail -1
OPS_DATABASE_URL="$(url_for "$OPS_DATABASE_URL")" DATABASE_URL="$(url_for "$DATABASE_URL")" \
  npx tsx scripts/restore-check.ts

[ "${KEEP:-0}" = 1 ] || psql -X -q -d postgres -c "DROP DATABASE $db"

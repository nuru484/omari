#!/usr/bin/env bash
# Local only: the roles, then the development and test databases owned by
# omari_owner, migrated. Needs a Postgres superuser on the local cluster (the
# default `psql` connection) and the role passwords from .env.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
password() { node -e 'console.log(decodeURIComponent(new URL(process.argv[1]).password))' "$1"; }

psql -X -q -d postgres \
  -v owner_password="$(password "$MIGRATE_DATABASE_URL")" \
  -v app_password="$(password "$DATABASE_URL")" \
  -v ops_password="$(password "$OPS_DATABASE_URL")" \
  -v backup_password="$(password "$BACKUP_DATABASE_URL")" \
  -f prisma/roles.sql

for url in "$MIGRATE_DATABASE_URL" "$TEST_MIGRATE_DATABASE_URL"; do
  db="$(node -e 'console.log(new URL(process.argv[1]).pathname.slice(1))' "$url")"
  psql -X -q -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$db'" | grep -q 1 ||
    psql -X -q -d postgres -c "CREATE DATABASE \"$db\" OWNER omari_owner"
  MIGRATE_DATABASE_URL="$url" npx prisma migrate deploy
done

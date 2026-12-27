#!/usr/bin/env bash
# Copies the local omari database to omari_worst and fills the copy with the
# worst it could honestly hold: years of trade, and every text at its longest.
# The original is only read. Needs the demo shop (npm run demo).
#   npm run demo:worst -w @omari/api  (about five minutes, 1.5 GB)
# Then point DATABASE_URL and OPS_DATABASE_URL at omari_worst to open it.
set -euo pipefail
cd "$(dirname "$0")/.."
psql -d postgres -qc 'DROP DATABASE IF EXISTS omari_worst' -c 'CREATE DATABASE omari_worst OWNER omari_owner'
pg_dump -d omari -Fc | pg_restore -d omari_worst --exit-on-error
psql -d omari_worst -qf scripts/worst-case.sql &
trade=$!
psql -d omari_worst -qf scripts/worst-case-platform.sql
wait "$trade"
psql -d omari_worst -qf scripts/worst-case-texts.sql
psql -d omari_worst -Atc "SELECT 'sales ' || count(*) FROM sale"

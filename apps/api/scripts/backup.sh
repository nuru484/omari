#!/usr/bin/env bash
# Takes one backup into a folder: the whole database, read as omari_backup,
# and the private files. Each comes with its checksum.
#
#   bash scripts/backup.sh /path/to/folder
#
# ponytail: one backup, kept where it is put. The nightly run, the copy to
# the private bucket and its 7 daily and 4 weekly copies (design 13.4) are
# set up with the hosts (build plan 9.0).
set -euo pipefail
# A backup holds every business's records: only whoever takes it may read it.
umask 077
cd "$(dirname "$0")/.."
[ ! -f .env ] || { set -a; . ./.env; set +a; }
out="${1:?Give the folder to keep the backup in}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$out"

pg_dump "$BACKUP_DATABASE_URL" --format=custom --file="$out/omari-$stamp.dump"
# Verification documents and receipt photos. A backup of the database
# without them, or without FIELD_ENCRYPTION_KEY, cannot show a document
# or a Ghana Card number.
files="${STORAGE_DIR:-.storage}"
[ ! -d "$files" ] || tar -czf "$out/omari-files-$stamp.tar.gz" -C "$files" .
(cd "$out" && sha256sum omari-*"$stamp"* >"omari-$stamp.sha256")
echo "$out/omari-$stamp.dump"

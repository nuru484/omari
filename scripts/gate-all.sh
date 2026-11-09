#!/usr/bin/env bash
# Everything, then a record that it passed on exactly the tree it read: the
# working copy with untracked files, which equals the tree of the commit made
# from it. A release looks the record up by `git rev-parse <sha>^{tree}`.
set -euo pipefail
cd "$(dirname "$0")/.."

tree() {
  local index
  index="$(mktemp)"
  cp "$(git rev-parse --git-path index)" "$index" 2>/dev/null || rm -f "$index"
  GIT_INDEX_FILE="$index" git add -A >/dev/null
  GIT_INDEX_FILE="$index" git write-tree
  rm -f "$index"
}

start="$(tree)"
npx prettier --check .
npm run -s lint
npm run -s typecheck
npm run -s depcruise
npx vitest run

[ "$(tree)" = "$start" ] || { echo "The working copy changed while the gate ran; nothing recorded." >&2; exit 1; }
green="${XDG_CACHE_HOME:-$HOME/.cache}/omari/green"
mkdir -p "$green"
printf '%s gate:all on %s\n' "$(date -u +%FT%TZ)" "$(git rev-parse -q --verify HEAD || echo 'no commit')" >>"$green/$start"
echo "Recorded a passing gate for tree $start."

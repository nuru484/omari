#!/usr/bin/env bash
# The everyday gate: format and lint over the files changed since the base
# (the upstream by default, committed or not), the whole typecheck and layer
# rules, and the tests the changed files reach. Before any commit exists it
# runs the whole gate instead.
set -euo pipefail
cd "$(dirname "$0")/.."
base="${1:-$(git rev-parse --verify -q '@{u}' || echo HEAD)}"
git rev-parse --verify -q "$base" >/dev/null || exec bash scripts/gate-all.sh

mapfile -t changed < <({ git diff --name-only --diff-filter=ACMR "$base"; git ls-files --others --exclude-standard; } | sort -u)
if [ "${#changed[@]}" -eq 0 ]; then echo "Nothing changed since $base."; exit 0; fi
mapfile -t ts < <(printf '%s\n' "${changed[@]}" | grep -E '\.(ts|tsx|mts|cts)$' || true)

npx prettier --check --ignore-unknown "${changed[@]}"
[ "${#ts[@]}" -eq 0 ] || npx eslint --no-warn-ignored "${ts[@]}"
npm run -s typecheck
npm run -s depcruise
npx vitest run --changed "$base"

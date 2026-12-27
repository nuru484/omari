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

# Each check reads the tree and none needs another's result, so they run side
# by side. Each one's words are kept whole and shown when it ends; one that
# fails fails the gate, after the rest have been heard.
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
names=() pids=()
check() {
  local name="$1"
  shift
  "$@" >"$out/$name" 2>&1 &
  names+=("$name") pids+=("$!")
}
check format npx prettier --check --ignore-unknown "${changed[@]}"
[ "${#ts[@]}" -eq 0 ] || check lint npx eslint --no-warn-ignored "${ts[@]}"
check types npm run -s typecheck
check layers npm run -s depcruise
check tests npx vitest run --changed "$base"

failed=()
for i in "${!pids[@]}"; do
  wait "${pids[$i]}" || failed+=("${names[$i]}")
  echo "== ${names[$i]}"
  cat "$out/${names[$i]}"
done
if [ "${#failed[@]}" -gt 0 ]; then echo "Gate failed: ${failed[*]}" >&2; exit 1; fi

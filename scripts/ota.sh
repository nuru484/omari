#!/usr/bin/env bash
# Sends the phone app's JavaScript to the builds already installed, over the
# air: no new APK. Only builds with the same native parts take it (the
# fingerprint in app.config.js); after a native change, make a new build.
#
#   bash scripts/ota.sh preview ["what changed"]
#   bash scripts/ota.sh development ["what changed"]
#
# Signs in with EXPO_TOKEN from the environment (GitHub Actions) or from
# ~/.config/omari/expo.env, else as whoever `eas login` left signed in here.
# Either must be the account that owns @manuru/omari.
set -euo pipefail
channel="${1:?Give the channel: preview or development}"
message="${2:-$(git log -1 --pretty=%s)}"
cd "$(dirname "$0")/../apps/mobile"
if [ -z "${EXPO_TOKEN:-}" ] && [ -f "$HOME/.config/omari/expo.env" ]; then
  EXPO_TOKEN="$(sed -n 's/^EXPO_TOKEN=//p' "$HOME/.config/omari/expo.env")"
fi
# With neither, the account this machine is signed in to is used.
if [ -n "${EXPO_TOKEN:-}" ]; then export EXPO_TOKEN; else unset EXPO_TOKEN; fi

# The bundle reads what the build profile would have given it, so an update
# never points a tester's phone at a developer's machine.
while IFS= read -r pair; do export "${pair?}"; done < <(
  node -e '
    const profile = require("./eas.json").build[process.argv[1]];
    if (!profile) process.exit(1);
    for (const [k, v] of Object.entries(profile.env ?? {})) console.log(`${k}=${v}`);
  ' "$channel"
)
# A developer's own shortcut (.env) must not travel.
export EXPO_PUBLIC_DEV_DEVICE_TOKEN=""
# The locked copy, never a fresh download: this process holds the token.
exec npx --no-install eas update --channel "$channel" --environment "$channel" --message "$message" --platform android --non-interactive

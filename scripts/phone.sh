#!/usr/bin/env bash
# A virtual Android phone on this machine, for walking the app's screens
# without a phone in the hand (RUNNING.md, "The phone app on an emulator").
# It needs the Android SDK and a JDK under ~/Android, and a development
# build of the app (an APK) that includes x86_64.
#
#   bash scripts/phone.sh up                 start the phone, with no window, and wait for it
#   bash scripts/phone.sh install <apk>      put a development build on it
#   bash scripts/phone.sh open               open Omari Dev on the JavaScript served by this machine
#   bash scripts/phone.sh shot <file.png>    a picture of the screen, at half size
#   bash scripts/phone.sh ui                 what is on the screen: each label and where it is
#   bash scripts/phone.sh tap "<label>"      press whatever carries that label
#   bash scripts/phone.sh type "<text>"      type into the field that has the cursor
#   bash scripts/phone.sh back               the back button
#   bash scripts/phone.sh down               stop the phone
set -euo pipefail

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
AVD="${OMARI_AVD:-omari}"
APP="app.omari.merchant.dev"

# Every label on the screen with the middle of its box: "x y label".
labels() {
  adb exec-out uiautomator dump /dev/tty 2>/dev/null |
    python3 -I -c '
import re, sys
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    text = re.search(r" text=\"([^\"]*)\"", node)
    desc = re.search(r" content-desc=\"([^\"]*)\"", node)
    box = re.search(r" bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"", node)
    label = (text.group(1) if text and text.group(1) else desc.group(1) if desc else "")
    if label and box:
        x1, y1, x2, y2 = map(int, box.groups())
        print((x1 + x2) // 2, (y1 + y2) // 2, label.replace("&#10;", " ").replace("&amp;", "&").replace("&apos;", chr(39)))
'
}

case "${1:-}" in
  up)
    if ! adb get-state >/dev/null 2>&1; then
      nohup emulator -avd "$AVD" -no-window -no-audio -no-boot-anim \
        -gpu swiftshader_indirect -no-snapshot -memory 3072 >/tmp/omari-emulator.log 2>&1 &
    fi
    until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 3; done
    echo "The phone is up."
    ;;
  install)
    adb install -r "${2:?Give the APK to install}"
    ;;
  open)
    # 10.0.2.2 is this machine, as the virtual phone sees it.
    adb shell am start -a android.intent.action.VIEW \
      -d "exp+omari://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081" "$APP" >/dev/null
    ;;
  shot)
    out="${2:?Give the file to write}"
    adb exec-out screencap -p >"$out"
    # Half size reads as well and is a quarter of the weight.
    python3 -I -c 'import sys
try:
    from PIL import Image
except ImportError:
    sys.exit(0)
image = Image.open(sys.argv[1]); image.resize((image.width // 2, image.height // 2)).save(sys.argv[1])' "$out"
    ;;
  ui)
    labels
    ;;
  tap)
    want="${2:?Give the label to press}"
    spot="$(labels | awk -v want="$want" '{ label = $0; sub(/^[0-9]+ [0-9]+ /, "", label) } label == want { print $1, $2; exit }')"
    [ -n "$spot" ] || spot="$(labels | awk -v want="$want" '{ label = $0; sub(/^[0-9]+ [0-9]+ /, "", label) } index(label, want) { print $1, $2; exit }')"
    [ -n "$spot" ] || { echo "Nothing on the screen is labelled: $want" >&2; exit 1; }
    # shellcheck disable=SC2086
    adb shell input tap $spot
    ;;
  type)
    adb shell input text "$(printf '%s' "${2:?Give the text to type}" | sed 's/ /%s/g')"
    ;;
  back)
    adb shell input keyevent KEYCODE_BACK
    ;;
  down)
    adb emu kill >/dev/null 2>&1 || true
    ;;
  *)
    sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac

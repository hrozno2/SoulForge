#!/usr/bin/env bash
# The Mac app's self-check on this Mac: what the desktop-selftest job in .github/workflows/ci.yml does, for when GitHub
# has no Mac to give it. The build has its own identity, so its own storage: no character of the released app or of
# Soul Forge Test is read or written. Usage: scripts/app-selftest.sh. Ends with "SELFTEST ok" or fails.
set -euo pipefail
cd "$(dirname "$0")/.."
. "$HOME/.cargo/env"
ID="app.charforge.selftest"
npx tauri build --debug --bundles app --config "{\"identifier\":\"$ID\",\"bundle\":{\"createUpdaterArtifacts\":false}}"
BUILT="${CARGO_TARGET_DIR:-src-tauri/target}/debug/bundle/macos/SoulForge.app"
FOUND=$(plutil -extract CFBundleIdentifier raw "$BUILT/Contents/Info.plist")
if [ "$FOUND" != "$ID" ]; then echo "The build is $FOUND, not $ID: not started, it would use real storage." >&2; exit 1; fi
DIR=$(mktemp -d)
# Out of the project folder, or Spotlight lists it as a second Soul Forge.
mv "$BUILT" "$DIR/SoulForge.app"
SOULFORGE_SELFTEST="$DIR/report.json" "$DIR/SoulForge.app/Contents/MacOS/charforge" &
APP=$!
for _ in $(seq 1 40); do [ -f "$DIR/report.json" ] && break; sleep 3; done
sleep 1
kill "$APP" 2>/dev/null || true
if [ ! -f "$DIR/report.json" ]; then echo "SELFTEST failed: no report after two minutes" >&2; exit 1; fi
cat "$DIR/report.json"
python3 -I -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]))["ok"] else 1)' "$DIR/report.json" || { echo "SELFTEST failed" >&2; exit 1; }
rm -rf "$DIR"
echo "SELFTEST ok"

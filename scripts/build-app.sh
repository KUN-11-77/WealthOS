#!/bin/zsh
# Create a double-clickable macOS app that opens the local terminal.
set -euo pipefail
APP="${1:-$HOME/Applications/WealthOS.app}"
TMP="$(mktemp -d)"
mkdir -p "$TMP/WealthOS.app/Contents/Resources"
cat > "$TMP/WealthOS.app/Contents/Resources/main.applescript" <<'APPLESCRIPT'
on run
  do shell script "curl -fsS --max-time 2 http://127.0.0.1:8765/api/health >/dev/null 2>&1 || launchctl kickstart -k gui/$(id -u)/com.wealthos.terminal"
  delay 0.6
  open location "http://127.0.0.1:8765/"
end run
APPLESCRIPT
/usr/bin/osacompile -o "$APP" "$TMP/WealthOS.app/Contents/Resources/main.applescript"
/usr/bin/codesign --force --deep --sign - "$APP" 2>/dev/null || true
rm -rf "$TMP"
echo "$APP"

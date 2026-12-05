#!/usr/bin/env bash
# Build a self-contained macOS app: bundled Node + core + frontend + migrations/seeds.
# Usage: [NODE_BIN=/path/to/node] [VERSION=1.15.0] scripts/bundle-macos.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist"
APP="$OUT/WealthOS.app"
VERSION="${VERSION:-$(node -p "require('$ROOT/package.json').version" 2>/dev/null || echo 1.17.0)}"
NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
[[ -x "$NODE_BIN" ]] || { echo "missing node binary; set NODE_BIN" >&2; exit 1; }
[[ -f "$ROOT/frontend/dist/app.js" ]] || { echo "frontend not built" >&2; exit 1; }

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/app"
APPRES="$APP/Contents/Resources/app"

cp "$NODE_BIN" "$APP/Contents/Resources/node"
mkdir -p "$APPRES/core"
cp -R "$ROOT/core/src" "$APPRES/core/src"
cp -R "$ROOT/migrations" "$APPRES/migrations"
cp -R "$ROOT/seeds" "$APPRES/seeds"
mkdir -p "$APPRES/frontend"
cp -R "$ROOT/frontend/dist" "$APPRES/frontend/dist"
cp "$ROOT/package.json" "$APPRES/package.json"

# Native window shell (Tauri). If missing, the launcher falls back to the browser.
TAURI_BIN="$ROOT/apps/desktop/src-tauri/target/release/wealthos-desktop"
if [[ -x "$TAURI_BIN" ]]; then
  cp "$TAURI_BIN" "$APP/Contents/Resources/WealthOS-desktop"
fi

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>WealthOS</string>
  <key>CFBundleDisplayName</key><string>WealthOS</string>
  <key>CFBundleIdentifier</key><string>com.wealthos.desktop</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleExecutable</key><string>WealthOS</string>
  <key>CFBundleIconFile</key><string>icon.icns</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

cat > "$APP/Contents/MacOS/WealthOS" <<'LAUNCH'
#!/bin/bash
set -euo pipefail
RES="$(cd "$(dirname "$0")/../Resources" && pwd)"
APPRES="$RES/app"
PORT="${WEALTHOS_PORT:-8765}"
DATA_DIR="${WEALTHOS_DATA_DIR:-$HOME/Library/Application Support/WealthOS/data}"
mkdir -p "$DATA_DIR"
cd "$APPRES"
export WEALTHOS_DATA_DIR="$DATA_DIR" WEALTHOS_PORT="$PORT"
export WEALTHOS_NO_SCHEDULER="${WEALTHOS_NO_SCHEDULER:-}"

if ! curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
  "$RES/node" "$APPRES/core/src/main.ts" >>"$DATA_DIR/app.log" 2>&1 &
  echo $! > "$DATA_DIR/app.pid"
  for _ in $(seq 1 60); do
    curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
    sleep 0.25
  done
fi

if ! curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
  osascript -e 'display alert "WealthOS 启动失败" message "请查看 ~/Library/Application Support/WealthOS/data/app.log"' >/dev/null 2>&1 || true
  exit 1
fi

if [[ -x "$RES/WealthOS-desktop" && "${WEALTHOS_BROWSER:-}" != "1" ]]; then
  export WEALTHOS_HOME="$APPRES" WEALTHOS_NODE="$RES/node"
  exec "$RES/WealthOS-desktop"
fi

[[ "${WEALTHOS_NO_OPEN:-}" == "1" ]] || open "http://127.0.0.1:$PORT/"
LAUNCH
chmod +x "$APP/Contents/MacOS/WealthOS"

if [[ -f "$ROOT/scripts/icon.icns" ]]; then
  cp "$ROOT/scripts/icon.icns" "$APP/Contents/Resources/icon.icns"
elif [[ -f "$ROOT/apps/desktop/src-tauri/icons/icon.icns" ]]; then
  cp "$ROOT/apps/desktop/src-tauri/icons/icon.icns" "$APP/Contents/Resources/icon.icns"
fi

codesign --force --deep --sign - "$APP" >/dev/null 2>&1
echo "built $APP (v$VERSION, bundled node $(du -sh "$APP" | cut -f1))"

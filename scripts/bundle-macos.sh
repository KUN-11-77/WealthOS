#!/usr/bin/env bash
# Assemble a launchable (ad-hoc signed, unsigned-for-distribution) macOS app bundle.
# Usage: scripts/bundle-macos.sh [--no-build]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/apps/desktop/src-tauri"
OUT="$ROOT/dist"
APP="$OUT/WealthOS.app"
CARGO="${CARGO:-$HOME/.cargo/bin/cargo}"

if [[ "${1:-}" != "--no-build" ]]; then
  "$CARGO" build --release --manifest-path "$SRC/Cargo.toml"
fi

BIN="$SRC/target/release/wealthos-desktop"
[[ -x "$BIN" ]] || { echo "missing release binary: $BIN" >&2; exit 1; }

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/wealthos-desktop"

# Icon: derive an .icns from the in-brand PNG.
ICONSET="$(mktemp -d)/icon.iconset"
mkdir -p "$ICONSET"
for size in 16 32 64 128 256 512 1024; do
  sips -z "$size" "$size" "$SRC/icons/icon.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  half=$((size / 2))
  if [[ $half -ge 16 ]]; then
    sips -z "$half" "$half" "$SRC/icons/icon.png" --out "$ICONSET/icon_${half}x${half}@2x.png" >/dev/null
  fi
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/icon.icns" 2>/dev/null || true
rm -rf "$(dirname "$ICONSET")"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>WealthOS</string>
  <key>CFBundleDisplayName</key><string>WealthOS</string>
  <key>CFBundleIdentifier</key><string>com.wealthos.desktop</string>
  <key>CFBundleVersion</key><string>1.0.0</string>
  <key>CFBundleShortVersionString</key><string>1.0.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>wealthos-desktop</string>
  <key>CFBundleIconFile</key><string>icon.icns</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.finance</string>
</dict></plist>
PLIST

# Ad-hoc signature keeps Gatekeeper from refusing the locally built bundle.
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || echo "warning: ad-hoc codesign failed" >&2

echo "built $APP"
du -sh "$APP"

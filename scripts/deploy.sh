#!/bin/zsh
# Deploy WealthOS from this repository into the runtime home and (re)install launchd.
set -euo pipefail

SOURCE="${0:A:h}/.."
TARGET="${WEALTHOS_HOME:-$HOME/Library/Application Support/WealthOS}"
NODE_SRC="$SOURCE/runtime/node-v24.11.0-darwin-arm64"
PLIST="$HOME/Library/LaunchAgents/com.wealthos.terminal.plist"
LABEL="gui/$(id -u)/com.wealthos.terminal"

if [[ ! -x "$NODE_SRC/bin/node" ]]; then
  echo "缺少 Node 运行时：$NODE_SRC/bin/node" >&2
  echo "请先运行 scripts/fetch-runtime.sh" >&2
  exit 1
fi

mkdir -p "$TARGET"/{src,web,content,data,logs,reports,scripts,runtime}

/usr/bin/rsync -a --delete "$SOURCE/src/" "$TARGET/src/"
/usr/bin/rsync -a --delete "$SOURCE/web/" "$TARGET/web/"
/usr/bin/rsync -a --delete "$SOURCE/content/" "$TARGET/content/"
/usr/bin/rsync -a "$SOURCE/scripts/" "$TARGET/scripts/"
cp "$SOURCE/package.json" "$TARGET/package.json"
[[ -f "$SOURCE/README.md" ]] && cp "$SOURCE/README.md" "$TARGET/README.md"
mkdir -p "$TARGET/docs" && /usr/bin/rsync -a "$SOURCE/docs/" "$TARGET/docs/"

if [[ ! -x "$TARGET/runtime/node/bin/node" ]]; then
  echo "安装 Node 运行时…"
  /usr/bin/rsync -a "$NODE_SRC/" "$TARGET/runtime/node/"
fi

if [[ -f "$SOURCE/.secret.json" ]]; then
  cp "$SOURCE/.secret.json" "$TARGET/.secret.json"
  chmod 600 "$TARGET/.secret.json"
fi

if [[ ! -f "$TARGET/.secret.json" ]]; then
  echo "提示：未找到 .secret.json，AI 功能会降级为规则模板。"
fi

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.wealthos.terminal</string>
<key>ProgramArguments</key><array>
<string>$TARGET/runtime/node/bin/node</string>
<string>$TARGET/src/server.mjs</string>
</array>
<key>WorkingDirectory</key><string>$TARGET</string>
<key>EnvironmentVariables</key><dict>
<key>WEALTHOS_HOME</key><string>$TARGET</string>
<key>PORT</key><string>8765</string>
</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>10</integer>
<key>StandardOutPath</key><string>$TARGET/logs/launchd.out.log</string>
<key>StandardErrorPath</key><string>$TARGET/logs/launchd.err.log</string>
</dict></plist>
EOF

/usr/bin/plutil -lint "$PLIST" >/dev/null
/bin/launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
/bin/launchctl bootstrap "gui/$(id -u)" "$PLIST"
/bin/launchctl kickstart -k "$LABEL"
sleep 2
/usr/bin/curl -fsS --max-time 5 "http://127.0.0.1:8765/api/health" >/dev/null
echo "WealthOS 已部署：http://127.0.0.1:8765/"

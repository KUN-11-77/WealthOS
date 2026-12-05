#!/bin/zsh
# Fetch the pinned Node runtime used by the launchd service (no Homebrew required).
set -euo pipefail
ROOT="${0:A:h}/.."
VERSION="v24.11.0"
DIR="$ROOT/runtime/node-$VERSION-darwin-arm64"
if [[ -x "$DIR/bin/node" ]]; then
  echo "Node 已存在：$("$DIR/bin/node" -v)"
  exit 0
fi
mkdir -p "$ROOT/runtime"
cd "$ROOT/runtime"
/usr/bin/curl -fLsS --max-time 600 -o node.tar.xz "https://nodejs.org/dist/$VERSION/node-$VERSION-darwin-arm64.tar.xz"
/usr/bin/tar -xf node.tar.xz
rm node.tar.xz
ln -sfn "node-$VERSION-darwin-arm64" node
"$DIR/bin/node" -v

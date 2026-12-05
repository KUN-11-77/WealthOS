#!/bin/zsh
# Nightly-style SQLite backup; launchd can call this or the in-app button does the same.
set -euo pipefail
TARGET="${WEALTHOS_HOME:-$HOME/Library/Application Support/WealthOS}"
DB="$TARGET/data/wealthos.sqlite"
DEST="$TARGET/data/backups"
mkdir -p "$DEST"
STAMP=$(date +%Y%m%d-%H%M%S)
/usr/bin/sqlite3 "$DB" ".backup '$DEST/wealthos-$STAMP.sqlite'"
ls -1t "$DEST"/wealthos-*.sqlite | tail -n +21 | xargs -I{} rm -f {}
echo "$DEST/wealthos-$STAMP.sqlite"

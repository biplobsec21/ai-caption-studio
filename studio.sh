#!/usr/bin/env bash
# Start Caption Studio, the desktop app (installs it the first time).
#   ./studio.sh
set -euo pipefail
cd "$(dirname "$0")/desktop"

if [ ! -d node_modules/electron/dist ]; then
  echo "==> Installing Caption Studio (one time)"
  npm install --no-audit --no-fund
  # the Electron download sometimes drops; retry it
  for i in 1 2 3; do [ -d node_modules/electron/dist ] && break; node node_modules/electron/install.js || sleep 2; done
fi

exec ./node_modules/.bin/electron .

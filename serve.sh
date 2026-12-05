#!/usr/bin/env bash
# Serve the portfolio locally: ./serve.sh [port]
set -euo pipefail
cd "$(dirname "$0")"
PORT="${1:-${PORT:-4500}}"
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use. Try: ./serve.sh 4501" >&2
  exit 1
fi
echo "Portfolio → http://127.0.0.1:$PORT"
exec python3 -m http.server "$PORT" --bind 127.0.0.1

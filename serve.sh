#!/usr/bin/env bash
# Serve the site and the editor:  ./serve.sh [port] [--no-browser]
set -euo pipefail
cd "$(dirname "$0")"

PORT="${PORT:-4500}"
ARGS=()
for arg in "$@"; do
  case "$arg" in
    -*) ARGS+=("$arg") ;;        # flags pass through to admin.py
    *)  PORT="$arg" ;;           # anything else is the port
  esac
done

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use. Try: ./serve.sh 4501" >&2
  exit 1
fi

exec python3 tools/admin.py --port "$PORT" ${ARGS[@]+"${ARGS[@]}"}

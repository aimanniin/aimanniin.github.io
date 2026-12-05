#!/usr/bin/env bash
# Stop the local portfolio editor server.
set -euo pipefail

PORT="${PORT:-4500}"
notify() { notify-send "Portfolio editor" "$1" 2>/dev/null || true; }

pid="$(ss -ltnpH "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2 || true)"

if [ -z "${pid:-}" ]; then
  notify "Not running."
  exit 0
fi

kill "$pid" 2>/dev/null || true
for _ in $(seq 1 20); do
  sleep 0.15
  kill -0 "$pid" 2>/dev/null || break
done

if kill -0 "$pid" 2>/dev/null; then
  kill -9 "$pid" 2>/dev/null || true
  notify "Force-stopped (pid $pid)."
else
  notify "Stopped (pid $pid)."
fi

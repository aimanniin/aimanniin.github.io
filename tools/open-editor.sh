#!/usr/bin/env bash
# Open the portfolio editor, starting the local server if it isn't already up.
# Used by the desktop launcher; safe to run twice.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-4500}"
URL="http://127.0.0.1:$PORT/admin"
LOG="$ROOT/data/editor.log"
mkdir -p "$ROOT/data"

port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; }

notify() { notify-send "Portfolio editor" "$1" 2>/dev/null || true; }

if port_open; then
  notify "Already running — opening $URL"
  xdg-open "$URL" >/dev/null 2>&1 || true
  exit 0
fi

cd "$ROOT"
setsid nohup python3 tools/admin.py --port "$PORT" --no-browser >>"$LOG" 2>&1 &

for _ in $(seq 1 40); do
  sleep 0.25
  port_open && break
done

if port_open; then
  notify "Running at $URL"
  xdg-open "$URL" >/dev/null 2>&1 || true
else
  notify-send -u critical "Portfolio editor failed to start" "See $LOG" 2>/dev/null || true
  exit 1
fi

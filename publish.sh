#!/usr/bin/env bash
# Rebuild and publish:  ./publish.sh "what changed"
set -euo pipefail
cd "$(dirname "$0")"

MSG="${1:-Update site content}"

python3 tools/build.py

if [ -z "$(git status --porcelain)" ]; then
  echo "Nothing changed — the live site is already up to date."
  exit 0
fi

git add -A
git commit -q -m "$MSG"
git push -q origin main

echo
echo "Pushed: $MSG"
echo "GitHub Pages rebuilds in about 30 seconds:"
echo "  https://aimanniin.github.io/"

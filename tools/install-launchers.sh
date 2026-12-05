#!/usr/bin/env bash
# Install (or reinstall) the desktop launchers for this checkout.
#   ./tools/install-launchers.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APPS="$HOME/.local/share/applications"
ICONS="$HOME/.local/share/icons/hicolor/scalable/apps"
DESKTOP_DIR="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"

mkdir -p "$APPS" "$ICONS" "$DESKTOP_DIR"

chmod +x "$ROOT/tools/open-editor.sh" "$ROOT/tools/stop-editor.sh"
install -m 644 "$ROOT/tools/icons/editor.svg" "$ICONS/portfolio-editor.svg"
install -m 644 "$ROOT/tools/icons/stop.svg" "$ICONS/portfolio-editor-stop.svg"

write_entry() {   # path, name, comment, exec, icon
  cat > "$1" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=$2
Comment=$3
Exec=$4
Icon=$5
Terminal=false
Categories=Development;
Keywords=portfolio;website;editor;screenshots;
StartupNotify=true
EOF
  chmod +x "$1"
}

write_entry "$APPS/portfolio-editor.desktop" \
  "Portfolio Editor" \
  "Edit the portfolio — projects, links, screenshots" \
  "$ROOT/tools/open-editor.sh" \
  "portfolio-editor"

write_entry "$APPS/portfolio-editor-stop.desktop" \
  "Portfolio Editor (Stop)" \
  "Stop the local portfolio editor server" \
  "$ROOT/tools/stop-editor.sh" \
  "portfolio-editor-stop"

# desktop copies so they can be double-clicked
cp "$APPS/portfolio-editor.desktop" "$DESKTOP_DIR/"
cp "$APPS/portfolio-editor-stop.desktop" "$DESKTOP_DIR/"
chmod +x "$DESKTOP_DIR/portfolio-editor.desktop" "$DESKTOP_DIR/portfolio-editor-stop.desktop"

# GNOME only launches desktop files it has been told to trust
for f in "$DESKTOP_DIR/portfolio-editor.desktop" "$DESKTOP_DIR/portfolio-editor-stop.desktop"; do
  gio set "$f" metadata::trusted true 2>/dev/null || true
done

command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" 2>/dev/null || true

echo "Installed:"
echo "  $APPS/portfolio-editor.desktop"
echo "  $APPS/portfolio-editor-stop.desktop"
echo "  $DESKTOP_DIR/portfolio-editor.desktop (+ stop)"
echo "Site + editor: $ROOT/tools/open-editor.sh"

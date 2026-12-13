#!/bin/bash
# postinst-deb.sh - the .deb package's post-install script (referenced
# by package.json -> build.deb.afterInstall; electron-builder runs it
# through fpm as the package's postinst).
#
# #52: the .deb used to register the praxam:// protocol at RUNTIME only
# (the Electron app calls setAsDefaultProtocolClient per launch), which
# leaves no desktop-entry association for file managers, browsers and
# xdg-open until the app has run once - and some environments ignore a
# runtime registration entirely. The postinst installs the REAL
# association now: a freedesktop.org desktop file + xdg-mime + update-
# desktop-database, so a fresh install answers praxam:// links from the
# very first click.
set -e

# The desktop file electron-builder installs for the app.
DESKTOP_FILE="/usr/share/applications/praxam.desktop"
# The deep-link handler desktop file this script owns.
LINK_FILE="/usr/share/applications/praxam-url-handler.desktop"
# The packaged binary's absolute path (electron-builder deb layout).
BIN_PATH="/opt/Praxam/praxam"

# Only proceed when the app's desktop file exists (paranoid guard - the
# binary name is stable across releases).
if [ -f "$DESKTOP_FILE" ]; then
  # Extract the Exec line the builder wrote, then reuse it for the URL
  # handler entry so launcher flags stay consistent.
  EXEC_LINE=$(grep -m1 '^Exec=' "$DESKTOP_FILE" | sed 's/^Exec=//')
  if [ -n "$EXEC_LINE" ]; then
    cat > "$LINK_FILE" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Praxam
Comment=Open praxam:// links in the Praxam IDE
Exec=$EXEC_LINE %u
Terminal=false
NoDisplay=true
MimeType=x-scheme-handler/praxam;
Categories=Development;
DESKTOP
    chmod 644 "$LINK_FILE"
  fi
fi

# Register the scheme handler for every logged-in user session.
if command -v xdg-mime >/dev/null 2>&1; then
  xdg-mime default praxam-url-handler.desktop x-scheme-handler/praxam || true
fi

# Refresh the desktop database so the new association is visible at once.
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications || true
fi

exit 0

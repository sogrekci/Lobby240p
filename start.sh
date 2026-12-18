#!/usr/bin/env bash
# Starts Lobby240p from a terminal: ./start.sh (on macOS, double-click
# start.command instead; a double-clicked .sh only opens in an editor).
cd "$(dirname "$0")/system" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Lobby240p needs Node.js 18 or newer, and this computer has none."
  echo "Install it from https://nodejs.org/ and start Lobby240p again."
  exit 1
fi
major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$major" -lt 18 ]; then
  echo "Lobby240p needs Node.js 18 or newer; this computer has $(node --version)."
  exit 1
fi

# start.js starts the chosen version's server, which opens the browser once
# it listens (LOBBY240P_OPEN_BROWSER=0: not).
LOBBY240P_OPEN_BROWSER="${LOBBY240P_OPEN_BROWSER:-1}" exec node start.js

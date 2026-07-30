#!/usr/bin/env bash
cd "$(dirname "$0")/system"

URL="http://localhost:8080/"
if command -v xdg-open >/dev/null; then xdg-open "$URL" >/dev/null 2>&1 &
elif command -v open >/dev/null; then open "$URL" &
fi

node server.js

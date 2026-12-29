#!/bin/bash
# Starts Audio Reactive: runs a local server and opens Chrome.
# To stop it: Ctrl+C in this window (or close it).
cd "$(dirname "$0")" || exit 1
APP="$PWD/app"
SALIDA="$(mktemp -t audioreactive)"

if command -v python3 >/dev/null 2>&1 && python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 7) else 1)' 2>/dev/null; then
  python3 .servidor/servidor.py "$APP" 5173 >"$SALIDA" 2>&1 &
elif command -v node >/dev/null 2>&1; then
  node .servidor/servidor.mjs "$APP" 5173 >"$SALIDA" 2>&1 &
else
  echo "Neither python3 nor node was found."
  echo "Install Apple's command line tools with:  xcode-select --install"
  echo "and run this file again."
  exit 1
fi
PID=$!
trap 'kill $PID 2>/dev/null; rm -f "$SALIDA"' EXIT INT TERM

for _ in $(seq 1 50); do
  URL="$(grep -m1 '^http' "$SALIDA" 2>/dev/null)"
  [ -n "$URL" ] && break
  kill -0 $PID 2>/dev/null || break
  sleep 0.1
done
if [ -z "$URL" ]; then
  echo ""; echo "Audio Reactive did not start."; cat "$SALIDA"; exit 1
fi

echo ""
echo "  Audio Reactive running:  $URL"
echo "  Keep this window open while you use it. To close: Ctrl+C."
echo ""

if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "$URL"
else
  echo "  Google Chrome does not seem to be installed: open $URL in Chrome yourself (Safari and Firefox do not work well)."
  open "$URL"
fi
wait $PID

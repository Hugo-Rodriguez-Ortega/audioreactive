#!/bin/bash
# Arranca Audio Reactive: levanta un servidor local y abre Chrome.
# Para cerrarlo: Ctrl+C en esta ventana (o cerrarla).
cd "$(dirname "$0")" || exit 1
APP="$PWD/app"
SALIDA="$(mktemp -t audioreactive)"

if command -v python3 >/dev/null 2>&1 && python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 7) else 1)' 2>/dev/null; then
  python3 .servidor/servidor.py "$APP" 5173 >"$SALIDA" 2>&1 &
elif command -v node >/dev/null 2>&1; then
  node .servidor/servidor.mjs "$APP" 5173 >"$SALIDA" 2>&1 &
else
  echo "No encuentro ni python3 ni node."
  echo "Instala las herramientas de línea de comandos de Apple con:  xcode-select --install"
  echo "y vuelve a ejecutar este archivo."
  exit 1
fi
PID=$!
trap 'kill $PID 2>/dev/null; rm -f "$SALIDA"' EXIT INT TERM

for _ in $(seq 1 50); do
  URL="$(grep -m1 '^http' "$SALIDA" 2>/dev/null)"
  [ -n "$URL" ] && break
  sleep 0.1
done
if [ -z "$URL" ]; then
  echo "El servidor no ha arrancado:"; cat "$SALIDA"; exit 1
fi

echo ""
echo "  Audio Reactive en marcha:  $URL"
echo "  Deja esta ventana abierta mientras lo uses. Para cerrar: Ctrl+C."
echo ""

if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
  open -a "Google Chrome" "$URL"
else
  echo "  No veo Google Chrome instalado: abre $URL en Chrome a mano (Safari y Firefox no van bien)."
  open "$URL"
fi
wait $PID

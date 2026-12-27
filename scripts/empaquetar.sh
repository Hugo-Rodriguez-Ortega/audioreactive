#!/bin/bash
# Genera el paquete para terceros: ~/Desktop/audioreactive/ y ~/Desktop/audioreactive.zip.
# App compilada + modelos (stems y profundidad) + servidor local. Funciona sin internet.
# Uso: bash scripts/empaquetar.sh [carpeta-destino]   (por defecto, el Escritorio)
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="$PWD"
DESTINO="${1:-$HOME/Desktop}"
PAQ="$DESTINO/audioreactive"

faltan=0
for f in public/modelos/stems/{vocals,drums,bass,other}.onnx \
         public/modelos/onnx-community/depth-anything-v2-small/onnx/model_{quantized,fp16}.onnx; do
  [ -s "$f" ] || { echo "Falta $f"; faltan=1; }
done
[ $faltan = 0 ] || { echo "Ver docs/SPIKE-STEMS.md y docs/SPIKE-DEPTH-MAP.md para bajarlos."; exit 1; }

pnpm check
pnpm build

VERSION="$(git describe --tags --always) ($(git rev-parse --short HEAD)$( [ -n "$(git status --porcelain -- src)" ] && echo ', con cambios sin commitear' )), $(date '+%Y-%m-%d')"

rm -rf "$PAQ" "$DESTINO/audioreactive.zip"
mkdir -p "$PAQ/.servidor"
cp -R dist "$PAQ/app"
cp scripts/paquete/servidor.py scripts/paquete/servidor.mjs "$PAQ/.servidor/"
cp scripts/paquete/ARRANCAR.command "$PAQ/"
chmod +x "$PAQ/ARRANCAR.command"
sed "s|__VERSION__|$VERSION|" scripts/paquete/README.txt > "$PAQ/README.txt"
# GPL-3.0 and the models' and libraries' own licences travel with the package.
cp LICENSE "$PAQ/LICENSE.txt"
node scripts/notice.mjs "$PAQ/NOTICE.txt"
printf 'Source code: https://github.com/Hugo-Rodriguez-Ortega/audioreactive\nCommit: %s\n' "$(git rev-parse HEAD)" > "$PAQ/SOURCE.txt"
find "$PAQ" -name .DS_Store -delete

cd "$DESTINO"
zip -qr -X audioreactive.zip audioreactive
echo ""
echo "Paquete: $DESTINO/audioreactive.zip ($(du -h audioreactive.zip | cut -f1)) — $VERSION"

---
name: project-audioreactive-paquete-distribuible
description: El paquete para terceros (app compilada, offline, Mac) se genera con scripts/empaquetar.sh; qué lleva, cómo se verifica y quién lo usa.
metadata:
  type: project
---

El paquete para dar a terceros se genera con `bash scripts/empaquetar.sh` → `~/Desktop/audioreactive/`
y `~/Desktop/audioreactive.zip` (~192 MB). Lleva `app/` (el build, con los modelos de stems y de
profundidad dentro), `.servidor/` (Python y Node sin dependencias, COOP same-origin + COEP
require-corp, puerto 5173 o el siguiente), `ARRANCAR.command` y `README.txt`. Las plantillas viven en
`scripts/paquete/`. Funciona **sin internet** desde el 2026-10-07: el script se niega a empaquetar si
faltan los `.onnx` (fuera de Git; ver `docs/SPIKE-STEMS.md` y `docs/SPIKE-DEPTH-MAP.md`).

**Why:** los tests e2e corren contra el dev server, que no empaqueta nada, y el build se comporta
distinto: el 2026-10-07 la separación en stems se colgaba al 0 % solo en el build (los hilos de ONNX
Runtime arrancaban el propio `stems.worker` porque ort iba empaquetado dentro). Se arregló dando a
ort su `.mjs`/`.wasm` aparte (`wasmPaths`) en `stems.worker.ts` y `depth.ts`.

**How to apply:** antes de entregar un paquete, verificar el zip descomprimido con Chrome real
(Playwright `channel: 'chrome'`, el headless de Playwright no está instalado) bloqueando toda
petición fuera de localhost: stems hasta `.stem-grid button`, y profundidad con un build
`NODE_ENV=development vite build --mode development` para tener `window.__depth` (sin WebGPU:
`delete Navigator.prototype.gpu`, camino q8). Nunca con el dev server de Hugo.

Desde el 9 de agosto de 2026 lo usa un amigo de Hugo en su Mac con Chrome, primer usuario externo
(de ahí salió `src/engine/rescateAudio.ts`). Sus fallos se reproducen sirviendo el build, no con el
dev server.

Relacionado: [[project-audioreactive-stack]], [[feedback-audioreactive-dev-server]], [[project-audioreactive-stems]], [[project-audioreactive-profundidad]].

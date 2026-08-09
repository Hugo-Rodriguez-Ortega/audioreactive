---
name: project-audioreactive-paquete-distribuible
description: Existe un paquete redistribuible del visualizador en ~/Desktop/audioreactive; cómo se regenera y quién lo usa.
metadata: 
  node_type: memory
  type: project
  originSessionId: d34da028-e61c-4cf9-b7b3-1b456bfef45d
  modified: 2026-08-09T08:54:35.137Z
---

Hay un paquete listo para dar a terceros en `~/Desktop/audioreactive/` (y su
`~/Desktop/audioreactive.zip`), fuera del repositorio: `app/` con el build,
`.servidor/` con un servidor estático en Python y Node sin dependencias,
`ARRANCAR.command` y `LEEME.txt`. Arranca en `http://localhost:5173` (o el
siguiente puerto libre) y no descarga nada.

Regenerarlo tras tocar el código:

    pnpm build
    rsync -a --delete dist/ ~/Desktop/audioreactive/app/
    cd ~/Desktop && rm -f audioreactive/.DS_Store audioreactive/app/.DS_Store
    zip -qr audioreactive.zip audioreactive -x '*.DS_Store'

No hay script de empaquetado en el repositorio: si se repite mucho, merece uno.

Desde el 9 de agosto de 2026 lo usa un amigo de Hugo en su propio Mac, con
Chrome. Es el primer usuario externo del proyecto, y de ahí salió el arreglo de
los formatos de audio que Chrome no decodifica (ver `src/engine/rescateAudio.ts`
y `tests/e2e/audio-formatos.mjs`). Cualquier fallo que reporte se reproduce
sirviendo `dist/` con `python3 -m http.server` y no con el dev server: los
hooks `window.__store` / `window.__audio` sólo existen en desarrollo.

Relacionado: [[project-audioreactive-stack]], [[feedback-audioreactive-dev-server]].

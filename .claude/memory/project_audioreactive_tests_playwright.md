---
name: project_audioreactive_tests_playwright
description: Suite Playwright de audioreactive en ~/Claude/playwright-lab/ (audioreactive-*.js) — cómo correrla y qué cubre cada test.
metadata: 
  node_type: memory
  type: project
  originSessionId: 88b9d0d0-6023-45f6-abc2-dccc41d811e7
  modified: 2026-07-27T17:37:13.014Z
---

**Suite de verificación de Audio Reactive** (proyecto [[project_audioreactive_stack]]):
scripts reutilizables en `~/Claude/playwright-lab/audioreactive-*.js`.

**Cómo correr**: `pnpm dev --port 5199 --strictPort` en el proyecto y luego
`node audioreactive-<test>.js 5199` desde el lab. Salen `PASS/FAIL` y exit code.

| Script | Cubre |
|---|---|
| `audioreactive-filter-clip.js` | Los filtros no se recortan al rectángulo de la imagen (filterArea = mesa). OJO: el discriminador debe ser un filtro SIN padding propio (zoomBlur); Difuminar declara padding 2×fuerza y se derrama incluso con el bug. |
| `audioreactive-freeze.js` | Pausa congela señales/estelas; scrub en pausa recoloca el visual (FFT offline + precalentar envolventes con reset). |
| `audioreactive-trail-export.js` | El PNG ×2 exportado en pausa conserva la estela (blit al rehacer texturas). |
| `audioreactive-multiselect.js` | Selección múltiple: ⇧ rango, ⌘C/⌘V/⌘D/⌫, agrupar, mover bloque, pegar efectos en varias capas. |
| `audioreactive-projects.js` | Proyectos: migración legado, autoguardado+recarga, cambiar/duplicar/borrar. |
| `audioreactive-arproj.js` | Export/import `.arproj` completo + rechazo de fichero corrupto. |
| `audioreactive-drag.js` | Arrastrar la selección por el lienzo: delta con zoom, ⇧/⌥, flechas, multiselección, hijo de grupo girado, grupo+hijo sin doble movimiento, tope ±100 y deshacer de un paso. |
| `audioreactive-handles.js` | Marco de selección y asas: escalar por esquina, estirar por lado, girar por fuera (⇧ a 15°), el marco remidiéndose cada fotograma y fuera del lienzo. |
| `audioreactive-fonts.js` | Fuentes: que las de fábrica, un fichero suelto y una del sistema (simulada) cambian de verdad la letra dibujada. |

Desde la Fase 0 hay además tests **dentro del repo**: `pnpm test` (65 tests de Vitest sobre
lógica pura, ~200 ms) y `pnpm test:visual` (golden-frame: monta una escena fija, dibuja un
fotograma determinista y compara el hash de píxeles). `pnpm check` corre tsc+lint+vitest.

**Trucos que usan**: `window.__store` / `window.__projects` (solo dev),
WAV/PNG sintetizados en memoria vía `setInputFiles` con buffer, y lectura de
píxeles del canvas (necesita `preserveDrawingBuffer`, ya activo).

**E2E del directo (2026-09-12), dentro del repo:** `tests/e2e/directo-audio.mjs` y `tests/e2e/grabar-directo.mjs` lanzan Chromium con dispositivos falsos (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream --auto-select-desktop-capture-source=Entire screen`). El micrófono falso **pita a intervalos**: cualquier lectura de nivel hay que muestrearla durante un rato y tomar el máximo, o cae en el silencio entre pitidos.

**Fallos intermitentes de la batería completa (2026-09-12, causa sin confirmar):** con el Mac muy cargado (carga media ~17: Spotlight, Apple Intelligence, Creative Cloud), tres pasadas de `pnpm test:e2e` fallaron en tests DISTINTOS con la página recargándose a mitad (`Execution context was destroyed`, un botón que se desmonta sin parar, una capa que desaparece). Cada script pasaba solo y la pasada siguiente salió limpia. Sospecha no confirmada: el cliente de Vite recarga al perder la conexión con el servidor. Antes de dar por buena una regresión, correr el script afectado solo; y si se repite, poner una página testigo que apunte `framenavigated` y los mensajes `[vite]`.

**Tres scripts están DESFASADOS, no rotos por el código (comprobado el 2026-09-12):**
`arproj` (1 fallo: «importar: capa»), `multiselect` (1: «mover bloque multi conserva el orden») y
`projects` (3: capas tras recargar, cambiar y duplicar). Esperan que una capa se llame como su
fichero («roja»), y desde el 2026-08-07 (`siguienteNombre`, commit `9ce4bf0`) las capas nacen
«Capa N». Se verificó sacando un worktree en `v0.07` con otro dev server en el 5198: fallan
exactamente igual. Mientras nadie los actualice, esos fallos son el punto de partida y NO una
regresión; lo que hay que vigilar es que no aparezcan fallos NUEVOS.

**Why:** cada mejora del visualizador se verificó con estos scripts; correrlos
tras tocar motor/store evita regresiones sin QA manual.
**How to apply:** antes de dar por buena una feature del motor o del store,
correr la suite entera (las 6) contra el dev server.

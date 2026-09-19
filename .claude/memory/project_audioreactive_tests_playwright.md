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

**E2E del directo (2026-09-12/14), dentro del repo:** `tests/e2e/directo-audio.mjs`, `tests/e2e/grabar-directo.mjs` y `tests/e2e/camara.mjs` lanzan Chromium con dispositivos falsos (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream --auto-select-desktop-capture-source=Entire screen`). El micrófono falso **pita a intervalos**: cualquier lectura de nivel hay que muestrearla durante un rato y tomar el máximo, o cae en el silencio entre pitidos.

**Fallos intermitentes de la batería completa — causa CONFIRMADA el 2026-09-14:** con el Mac cargado, `pnpm test:e2e` fallaba en scripts distintos cada vez (capas que desaparecían, el botón «Colocación» que no salía, «el WAV no publicó su duración», `null.position` en `LayersPanel`). No era una recarga de Vite: era una **carrera al arrancar**. `useProjects.init` pone `activeId` y DESPUÉS lee el documento de IndexedDB y lo vuelca (`openRecord` → `hydrate`, que además vacía el audio); los tests esperaban a `activeId` (o a nada) y montaban su escena en ese hueco, y la carga la pisaba al aterrizar. Se reprodujo siempre ralentizando la CPU ×6 por CDP (`Emulation.setCPUThrottlingRate`). Arreglo: `useProjects.loadedId` (id del proyecto cuyo documento ya está en el store) y **todos los e2e esperan a `loadedId`**, nunca a `activeId`; `tests/e2e/arranque.mjs` lo vigila a CPU ×6. `activeId` no se puede retrasar: `fonts/project.ts` y `useSession` lo leen durante la carga.

**Otro fallo de entorno, distinto (2026-09-14, carga 14–16):** `directo-audio` falló dos veces seguidas con el reloj del contexto de audio clavado en `baseLatency` (0,0058 s): analizador sin energía, medidor a 0, tiempo de canción quieto. Un `AudioContext` pelado y el micro falso en una página vacía sí avanzaban, y dos horas después, con carga 4, el script pasó entero. No se pudo reproducir (ralentizar la CPU por CDP no toca el hilo de audio). Si vuelve: comprobar primero la sonda pelada y la carga antes de tocar `audio.ts`.

**How to apply (e2e nuevos):** tras `goto`/`reload`, `waitForFunction(() => !!window.__projects?.getState().loadedId)` antes de tocar el store. Si un fallo intermitente vuelve, reproducirlo con la CPU ralentizada antes de sospechar de la carga del Mac.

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

**Correr la suite contra el dev server de Hugo (2026-09-19):** todos los e2e del repo y los scripts del lab aceptan el puerto como argumento, así que se pueden pasar contra el 5173 que Hugo ya tiene levantado sin arrancar otro: `for f in $(grep -o 'tests/e2e/[a-z0-9-]*\.mjs' package.json); do node $f 5173 >/dev/null 2>&1 || echo "FALLA $f"; done`. Sin argumento buscan el 5199. Los golden: `node tests/visual/golden-frame.mjs 5173` y `golden-shaders.mjs 5173` (`--update` para aceptar un cambio intencionado; mirar la imagen antes). Juzgar por el **código de salida**, no por la última línea: `audio-formatos.mjs` termina con una línea en blanco.

**Desde el 2026-09-19 el lienzo selecciona con clic** (ver [[project_audioreactive_lienzo_directo]]): `audioreactive-drag.js` arrastra desde el centro de lo SELECCIONADO, no del lienzo, y los scripts que pulsan «+ Efecto» abren antes el selector «Añadir efecto» (`abrirSelector`). `arproj` y `multiselect` comparan por ids o por patrón: las capas nacen como «Capa N», no con el nombre del fichero.

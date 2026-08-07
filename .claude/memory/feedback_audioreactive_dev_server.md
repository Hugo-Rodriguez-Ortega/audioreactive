---
name: feedback_audioreactive_dev_server
description: No arrancar ni rearrancar solo el dev server de Audio Reactive — Hugo lo pide cuando toca trabajar.
metadata: 
  node_type: memory
  type: feedback
  originSessionId: 6ef3d135-0658-43d9-aeab-cf11b7266414
  modified: 2026-07-28T08:15:59.099Z
---

**No levantar el dev server por iniciativa propia, ni volver a levantarlo si se cae.**
Hugo lo pide explícitamente cuando vamos a trabajar ("arranca el server" o similar).

**Why:** en la sesión del 2026-07-28 el servidor se cayó cuatro veces y lo fui rearrancando
cada vez. Algo lo estaba cerrando en su máquina, así que era un bucle inútil: yo levantándolo
y algo tumbándolo. Prefiere controlarlo él.

**How to apply:** cuando haga falta el navegador para verificar algo (tests visuales, e2e,
la suite de Playwright), **pedirle que lo arranque** o avisar de que hace falta, en vez de
lanzarlo. Si se cae a mitad de una verificación, decirlo y esperar — no rearrancar.

El comando es `pnpm dev --port 5199 --strictPort` (el puerto 5199 es el que esperan los
scripts de prueba; ver [[project_audioreactive_tests_playwright]]).

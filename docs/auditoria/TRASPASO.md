# Traspaso de la auditoría (2026-12-28)

## Estado

- Auditoría fusionada en `main` (merge `32e47c4`), **sin subir a GitHub** (`git push` pendiente; el repositorio es público).
- Versión anterior: etiqueta `pre-auditoria`. El worktree de la auditoría ya está borrado; la rama `auditoria` sigue.
- En `main` hay cambios de Hugo sin commit (`CLAUDE.md`, `ROADMAP.md`, `.claude/memory/MEMORY.md`, `.claude/skills/plan-tfg/SKILL.md` y `reference_stageshow_puente.md`). No hacer `git commit -a`.
- Detalle de la auditoría en `INFORME.md`.

## Comprobado

- 557 tests unitarios, 68 de 68 de navegador y los dos golden, desde caché de Vite vacía.
- 48 `.arproj` de `~/Desktop` revisados antes y después; detalle en `INFORME.md`. `directo1` y `directo2` no son comparables (solo capas de cámara).

## Cómo probar

- Mac recién reiniciado y enchufado: con el intercambio de memoria en 20 de 21 GB las pruebas de vídeo se colgaban. Si se cierra la tapa o se duerme, no avanzan.
- Servidor: `NODE_ENV=development VITE_DEFAULT_LANG=es pnpm exec vite --port 5199 --strictPort` (los tests leen en español).
- Para comparar versiones: `git archive pre-auditoria` a una carpeta temporal, con `node_modules` enlazado y un `cacheDir` de Vite propio, en otro puerto. Arrancar Vite con `node node_modules/vite/bin/vite.js`: `pnpm exec` ahí intenta rehacer `node_modules`.
- Proyectos pesados: Chromium con `channel: 'chromium'` y `--use-angle=metal`; sin GPU no llegan a cargar.
- Cargar los `.arproj` por un selector de archivos (`setInputFiles`); los de 92 MB tumban el navegador si se sirven con `route.fulfill`.

## Pendiente de la auditoría

- Resto de `VisualEngine.ts` (cámaras, vídeo, eco, vista).
- Identificadores, tests y documentos internos en inglés.
- AUD-7 (pistas separadas en memoria), UI-11, REN-7, PES-7.
- Deciden Hugo: PES-3 (modelos más ligeros, hay que escucharlos) y PES-8 (puerto del lanzador; cambiarlo oculta los proyectos guardados).

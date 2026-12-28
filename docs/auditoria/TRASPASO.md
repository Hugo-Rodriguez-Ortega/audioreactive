# Traspaso de la auditoría (2026-12-28)

## Estado

- Auditoría fusionada en `main` (merge `32e47c4`), **sin subir a GitHub** (`git push` pendiente; el repositorio es público).
- Versión anterior: etiqueta `pre-auditoria`. El worktree `../audioreactive-auditoria` sigue ahí y ya se puede borrar (`git worktree remove`).
- En `main` hay cambios de Hugo sin commit (`CLAUDE.md`, `ROADMAP.md`, `.claude/memory/MEMORY.md`, `.claude/skills/plan-tfg/SKILL.md` y `reference_stageshow_puente.md`). No hacer `git commit -a`.
- Detalle de la auditoría en `INFORME.md`.

## Comprobado

- 557 tests unitarios y los dos fotogramas de referencia.
- 46 proyectos `.arproj` de `~/Desktop`, antes y después: 33 idénticos y 9 con una diferencia media de 1 sobre 255 como mucho.
- Fallo anterior a la auditoría, corregido: exportar sin el volumen medido daba otro vídeo (`tests/e2e/export-loudness.mjs`).

## Sin cerrar

1. Repetir la batería completa (`pnpm test:e2e` y `pnpm test:visual 5199`) tras el arreglo del export. Última pasada en `main`: 65 de 67 (uno corregido después, `stems-modulacion` falla a veces dentro de la batería y pasa solo).
2. `P3_unificado.arproj` difiere 3,8 entre versiones en una pasada: medir la versión anterior contra sí misma antes de concluir nada.
3. `P3_unificado_oscuro`, `directo1` y `directo2` sin comparar (`directo1` no tiene audio; en `directo2` la prueba no llegó a pulsar exportar, en ambas versiones).

## Cómo probar

- Reiniciar el Mac antes y enchufarlo: con el intercambio de memoria en 20 de 21 GB las pruebas de vídeo se colgaban. Si se cierra la tapa o se duerme, no avanzan.
- Servidor: `NODE_ENV=development VITE_DEFAULT_LANG=es pnpm exec vite --port 5199 --strictPort` (los tests leen en español).
- Para comparar versiones: `git archive pre-auditoria` a una carpeta temporal, con `node_modules` enlazado y un `cacheDir` de Vite propio, en otro puerto.
- Cargar los `.arproj` por un selector de archivos (`setInputFiles`); los de 92 MB tumban el navegador si se sirven con `route.fulfill`.

## Pendiente de la auditoría

- Resto de `VisualEngine.ts` (cámaras, vídeo, eco, vista).
- Identificadores, tests y documentos internos en inglés.
- AUD-7 (pistas separadas en memoria), UI-11, REN-7, PES-7.
- Deciden Hugo: PES-3 (modelos más ligeros, hay que escucharlos) y PES-8 (puerto del lanzador; cambiarlo oculta los proyectos guardados).

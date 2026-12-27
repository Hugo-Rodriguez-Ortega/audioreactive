# Traspaso de la auditoría (2026-12-27)

Trabajo en la rama `auditoria`, worktree `../audioreactive-auditoria`. Nada en `main` ni subido.
Estado detallado en `INFORME.md`.

## Cómo trabajar aquí

- Servidor y pruebas siempre con `NODE_ENV=development` (la sesión trae `production` y oculta los ganchos de prueba).
- Servidor de pruebas: `NODE_ENV=development VITE_DEFAULT_LANG=es pnpm exec vite --port 5199 --strictPort` (las pruebas de navegador leen en español).
- Después: `pnpm check`, `pnpm test:e2e` y `pnpm test:visual 5199`.
- Línea base: falla `bolas-svg` desde antes de la auditoría. Inestables: `duplicar-retardo` y `stems-separar`.
- Medidas: `scripts/bench.mjs`, `bench-waste.mjs`, `bench-ui.mjs`.

## Decisiones de Hugo

- Sin subagentes; un commit por bloque. Nada entra en `main` sin su OK.
- Cambios de motor solo si los fotogramas de referencia no cambian.
- Inglés por defecto y español elegible, sin librería nueva.

## Lo que queda

1. Probar la rama con un proyecto real y decidir si se fusiona. `ROADMAP.md` tiene cambios sin commit en `main`: guardarlos antes.
2. Oleada 4: resto de `VisualEngine.ts` (ARQ-22 primero), dominios de `useStore.ts` y `EffectsPanel.tsx`.
3. Oleada 5: identificadores, tests y documentos en inglés; `diagnostico.html` y `LEEME.txt`.
4. Sueltos: AUD-7 (memoria), BUG-9, BUG-10, UI-11, REN-7, PES-3, PES-7, PES-8.

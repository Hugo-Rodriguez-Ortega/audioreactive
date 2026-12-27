# Traspaso de la auditoría (2026-12-27)

Trabajo en la rama `auditoria`, worktree `../audioreactive-auditoria`. Nada en `main` ni subido.
Estado detallado en `INFORME.md`.

## Cómo trabajar aquí

- Servidor y pruebas siempre con `NODE_ENV=development` (la sesión trae `production` y oculta los ganchos de prueba).
- `pnpm dev --port 5199 --strictPort`, luego `pnpm check`, `pnpm test:e2e` y `pnpm test:visual 5199`.
- Línea base: falla `bolas-svg` desde antes de la auditoría. `stems-modulacion` falló una vez dentro de la batería y pasa solo.
- Medidas: `scripts/bench.mjs`, `bench-waste.mjs`, `bench-ui.mjs`.

## Decisiones de Hugo

- Sin subagentes; un commit por bloque. Nada entra en `main` sin su OK.
- Cambios de motor solo si los fotogramas de referencia no cambian.
- Inglés por defecto y español elegible, sin librería nueva.

## Lo que queda

1. Oleada 4: dividir `VisualEngine.ts`, `useStore.ts`, `App.css` y `EffectsPanel.tsx` (ARQ-8 a 20), empezando por el registro de tipos de capa (ARQ-12).
2. Oleada 5: identificadores y tests en inglés, y diccionario `en`/`es` (ARQ-22 primero: los tests buscan texto en español).
3. Sueltos: AUD-7 (memoria), AUD-8 (se puede editar durante el export), BUG-9 y BUG-10, UI-11, REN-7, PES-3, PES-7, PES-8.

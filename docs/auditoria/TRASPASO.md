# Traspaso de la auditoría (2026-12-27)

Fusionado en `main` el 2026-12-27 (commit `32e47c4`), sin subir a GitHub. La versión anterior está en la etiqueta `pre-auditoria`.
Estado detallado en `INFORME.md`.

## Cómo trabajar aquí

- Servidor y pruebas siempre con `NODE_ENV=development` (la sesión trae `production` y oculta los ganchos de prueba).
- Servidor de pruebas: `NODE_ENV=development VITE_DEFAULT_LANG=es pnpm exec vite --port 5199 --strictPort` (las pruebas de navegador leen en español).
- Después: `pnpm check`, `pnpm test:e2e` y `pnpm test:visual 5199`.
- Última batería: 67 de 67 en el navegador y los dos golden idénticos.
- Medidas: `scripts/bench.mjs`, `bench-waste.mjs`, `bench-ui.mjs`.

## Decisiones de Hugo

- Sin subagentes; un commit por bloque. Nada entra en `main` sin su OK.
- Cambios de motor solo si los fotogramas de referencia no cambian.
- Inglés por defecto y español elegible, sin librería nueva.

## Lo que queda

1. Probar con un proyecto real y decidir cuándo se sube (`git push`).
2. Oleada 4: cámaras, vídeo, eco y vista dentro de `VisualEngine.ts`.
3. Oleada 5: identificadores, tests y documentos internos en inglés.
4. Sueltos: AUD-7 (pistas separadas en memoria), UI-11, REN-7, PES-3 (hay que escuchar), PES-7, PES-8 (decide Hugo).

import { defineConfig } from 'vitest/config'

/**
 * Tests de la lógica PURA: árbol de capas, migraciones del documento, moldeado
 * de la señal y FFT. Nada de esto toca el DOM ni WebGL, así que corre en Node y
 * tarda milisegundos — la idea es poder ejecutarlos en cada guardado.
 *
 * Lo que sí necesita pintar (el motor de PixiJS) se comprueba aparte con la
 * suite de Playwright; ver `tests/visual/`.
 */
export default defineConfig({
  test: {
    environment: 'node',
    // También los de `tests/`, que miran el DISCO en vez del documento (que las
    // fuentes de fábrica sean el trozo que dicen ser). Viven fuera de `src`
    // porque necesitan los tipos de Node.
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
  },
})

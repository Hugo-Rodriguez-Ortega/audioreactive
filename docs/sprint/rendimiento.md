# Sprint: rendimiento y memoria

Rama `sprint/rendimiento`. Cada mejora lleva su medida antes y después, en la misma máquina (M4 Pro) y con otros cuatro agentes trabajando a la vez.

## Línea base (2026-12-28, carga 4-7)

| Medida | Valor | Script |
|---|---:|---|
| Arrastrar un mando, script por edición | 7,39 ms | `bench-ui.mjs` |
| Reproducir, script por segundo | 20 ms | `bench-ui.mjs` |
| 10 capas con Difuminar a 0 | 7,78 ms | `bench-waste.mjs` |
| 10 capas con Difuminar a 20 | 25,12 ms | `bench-waste.mjs` |
| Dibujos por segundo en reposo | 10 | `bench-waste.mjs` |

## Hecho


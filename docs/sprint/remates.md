# Remates (rama `sprint/remates`, 2026-12-29)

Sin fusionar ni subir.

## 1. «Superponer» se dibujaba como «Normal» (`2904155`)

- Causa: Pixi necesita registrar los modos avanzados y un búfer intermedio; sin ellos pinta «Normal» sin avisar.
- Con capas recortadas por máscara fallaban además Sumar, Trama y Multiplicar: la mezcla se aplicaba dentro de la textura vacía del filtro. Ahora la hace el propio filtro de máscara.
- El búfer intermedio solo se activa si alguna capa usa «Superponer», porque mueve el grano y los bordes. Los proyectos sin él salen idénticos (los dos golden no cambian).
- En un proyecto que sí lo use, el grano y los bordes pueden salir algo distintos que antes en todo el lienzo.
- Prueba: `tests/e2e/mezclas.mjs` compara el color real con la fórmula de los cinco modos, en PNG y en el render de vídeo (sola, en grupo, con estela, con filtro, imagen con filtro y recortada).

## 2. Orbe con un SVG de una sola copia (`14072c2`)

- Decisión de Hugo (entre cuatro opciones con capturas): con una sola copia, detrás al 70 % como mínimo.
- «Opacidad del fondo del orbe» sigue mandando por encima de 70 %. Con dos o más copias no cambia nada.
- Capturas: `img/orbe-una-copia-*.png` (la elegida es `opaco`).

## 3. Stems con 10 minutos de audio sintético

`node scripts/bench-stems.mjs <puerto> 600`. Chromium sin ventana, separación en WASM, M de 12 núcleos y 24 GB.

| Medida | Valor |
|---|---|
| Separar (incluye cargar los modelos) | 707 s (11 min 47 s) |
| Memoria del proceso en reposo | 140 MB |
| Con la canción cargada | 457 MB |
| Pico al separar | 2,8 GB |
| 10 s después | 1,2 GB |
| Carga del equipo (1 min) | 4,2 al empezar, 11,5 al acabar |

- El tiempo es orientativo: la separación usa 8 hilos y la carga subió durante la medida, así que puede haber competido con otros agentes.
- El pico se muestrea cada segundo, así que puede haber picos más cortos sin recoger.
- Sin medir: el equipo en reposo total, una canción real y la app de Mac.

## Pruebas

- `pnpm check`: 640 unitarios.
- e2e: 78 pruebas. En la pasada completa fallaron las dos de stems por faltar los modelos en el worktree; enlazados, pasan. El cambio del Orbe se probó después con `orbe.mjs`.
- Golden de fotograma y de shaders: idénticos, sin regenerar.
- `public/modelos/stems` es un enlace al checkout principal (fuera de Git).

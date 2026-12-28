# Sprint: rendimiento y memoria

Rama `sprint/rendimiento`, al día con `main` (`895afd2`). Cada mejora lleva su medida antes y después, en la misma máquina (M4 Pro). Había otros agentes trabajando a la vez (carga de 5 a 34), así que los tiempos se comparan alternando versión anterior y nueva, no con la línea base.

## La memoria: 119 → 728 MB tras crear y borrar 100 capas

**No hay fuga por capa, pero sí un defecto que explica un salto de ese tipo.** Las cifras exactas (119 y 728) no se han reproducido: no se sabe con qué imágenes se midieron.

`node scripts/bench-layer-memory.mjs <puerto> <ciclos> [image|mixed|dataurl]` crea y borra 100 capas por ciclo y mide el heap tras forzar la recogida de basura.

| Caso | Inicio | Ciclo 1 | Ciclo 2 | Ciclo 3 | Historial vaciado |
|---|---:|---:|---:|---:|---:|
| Imágenes normales (`blob:`), antes | 18,9 MB | 23,7 | 24,1 | 24,4 | 23,1 |
| Imágenes como texto (`data:`), antes | 19,1 MB | **1.023,8** | 1.024,4 | 1.024,6 | 22,9 |
| Imágenes como texto (`data:`), después | 19,1 MB | 22,2 | 22,7 | 23,0 | 22,9 |
| Imágenes normales (`blob:`), después | 19,1 MB | 22,4 | 22,8 | 23,1 | 22,9 |

- Se estabiliza en el primer ciclo y desaparece al vaciar el historial de deshacer: es retención por el historial, no una fuga que crezca.
- **Causa:** `structuralKey` (`src/store/tree.ts`) guardaba una huella en texto de todo el documento por cada estado del historial, hasta 80. Con imágenes incrustadas como texto, cada huella copiaba todas las imágenes. Lo introdujo la auditoría (`c3441a6`).
- **Arreglo:** se recuerda solo la última huella.
- **Alcance real:** la aplicación carga los archivos como `blob:`, así que un usuario apenas lo notaba (1,3 MB). Los bancos de pruebas sí usan `data:`, y ahí se disparaba.
- Sin forzar la recogida, el heap llega a picos muy altos (2.700 MB antes con `data:`, 270 después; 30-55 con imágenes normales). Una medida sin forzarla no distingue basura de fuga.
- La memoria del proceso de GPU sube de unos 146 a 170 MB en el primer ciclo y no sigue creciendo. Con formas, textos, degradados, grupos y estelas (`mixed`) ocurre lo mismo.

## Hecho

| Qué | Antes | Después | Medida |
|---|---:|---:|---|
| Heap tras 100 capas con imágenes `data:` | 1.024 MB | 22 MB | `bench-layer-memory.mjs` |
| Canción de 5 min con los cuatro stems en uso (AUD-7) | 899 MB | 494 MB | `bench-memory.mjs` |
| Lo mismo, tras cambiar el auto-gain | 1.052 MB | 494 MB | `bench-memory.mjs` |
| Canción de 12 s recién separada | 1.363 MB | 168 MB | `bench-memory.mjs` |
| Arrastrar un mando con 40 capas (UI-11), CPU por edición | 6,7 ms | 4,1 ms | tres pasadas alternadas |
| Arrastrar un mando con 10 capas y keyframes, script por edición | 14,2 ms | 11,2 ms | tres pasadas alternadas |
| Paso del motor con 40 trazados de 160 puntos (REN-19) | 0,71 ms | 0,13 ms | dos pasadas por versión |

- **Stems:** las pistas se guardan a 16 bits, que es como ya se redondeaban, así que las muestras son las mismas. El worker de análisis ya no retiene una copia, solo queda una tabla por instrumento y el worker de separación se cierra al acabar.
- **Coste de cerrar el worker:** separar otra canción en la misma sesión vuelve a cargar los modelos, entre 0,5 y 1 s (5 s la primera vez).
- **Capas:** solo se repinta la fila editada. Los rombos de los carriles tampoco se repintan al mover un mando ni el cabezal.

## Descartado

| ID | Motivo |
|---|---|
| AUD-22, FFT con tabla de factores | Da los mismos bytes, pero no es más rápida: 135 y 136 ms de CPU por 1.200 ventanas |
| REN-10, vaciar las texturas de filtro | Por lectura, sin probarlo: destruirlas inutiliza el `BindGroup` que PixiJS comparte entre todos los filtros |
| REN-12, anillo de retardo | Cambia la imagen: hoy el retardo se vacía al modular columnas |

## Pendiente

- 👉 **REN-5, decide Hugo.** Con 20 capas pequeñas con «Brillo», limitar el filtro a la caja de la capa baja de 15,9 a 7,2 ms por fotograma (×2,2), y a ×2 de 41,9 a 12,4. Con un margen de 2 px el resultado es idéntico a ×1, pero a ×2 y ×3 cambian entre 35 y 52 valores del fotograma, en 1 o 2 niveles de 255. No se ve, pero no es «idéntico», así que no se ha aplicado. Solo serviría para efectos de color.
- `EffectCard` se repinta entera en cada tic (resto de UI-11). No se toca porque la rama del emisor está cambiando ese archivo.
- REN-7 (caché de capas quietas) sigue aplazada, por los motivos de la auditoría.
- Los stems siguen ocupando unos 180 MB en una canción de 5 min: 106 de pistas y el resto de tablas.

## Comprobación

- `pnpm check`: tipos y lint limpios, 557 tests unitarios. Es uno menos que en `main` porque se borró `claveStem` con su test.
- Los dos golden, idénticos y sin regenerar.
- Navegador: 69 de 70 con el Mac cargado. Falló `psd-import`, que con el código de `main` también falla (3 de 3 con carga 30): el test comprobaba el PSD antes de que terminara de importarse. Se corrige la espera y pasa 3 de 3. La batería completa no se ha repetido después, porque solo cambió ese test.
- Selección con ⇧ y ⌘ y reordenar arrastrando filas, probados aparte en el navegador.
- Sin probar: canciones reales largas (las pistas del banco son sintéticas) ni la versión compilada.

## Línea base (2026-12-28, carga 4-7)

| Medida | Valor | Script |
|---|---:|---|
| Arrastrar un mando, script por edición | 7,39 ms | `bench-ui.mjs` |
| Reproducir, script por segundo | 20 ms | `bench-ui.mjs` |
| 10 capas con Difuminar a 0 | 7,78 ms | `bench-waste.mjs` |
| 10 capas con Difuminar a 20 | 25,12 ms | `bench-waste.mjs` |
| Dibujos por segundo en reposo | 10 | `bench-waste.mjs` |

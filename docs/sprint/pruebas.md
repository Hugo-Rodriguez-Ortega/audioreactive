# Pruebas con material real (2026-12-29)

Sin cambios en el código de la app. Todo en navegador headless con GPU (Apple M4 Pro). El Mac estaba compartido con otros agentes: los tiempos son orientativos.

## Versiones probadas

| Qué | Commit |
|---|---|
| Emisor, muestra de `.arproj`, canción larga, repetición de fallos | `c09f95e` (main) |
| Versión compilada y comparación de los 48 `.arproj` | `7866baf` |
| Orbe XY | `6221d9c` (`sprint/orbe`) |

## 1. Emisor y Orbe XY

Canción real, tramo de 12 s, 1080×1350. Vídeos y capturas fuera del repo, en `~/Desktop/audioreactive-pruebas/`.

| Comprobación (píxeles distintos) | Emisor | Orbe |
|---|---|---|
| Exportar dos veces el mismo instante | 0 % | 0 % |
| Saltar al instante contra exportar | 0 % | 0 % |
| Reproducir 4 s y pausar contra exportar | 0 % | 0 % |
| Control: otro instante | 30 % | 9 % |

- Emisor: las cuatro formas, una por cuadrante (grupo recortado con una máscara). Aceptado por Hugo antes de esta pasada; el vídeo queda como prueba.
- Orbe: Órbita, Anillos, Vectorscopio y SVG. **Aceptado por Hugo (2026-12-29)**, sin fusionar. Observación: con un SVG de 1 copia y giro automático, la figura queda casi invisible mientras pasa por la cara de atrás.
- No probado: modulación manual de los mandos, audio en directo.

## 2. Versión compilada

Empaquetada con `scripts/empaquetar.sh` (557 tests y build en verde, zip de 192 MB) y usada solo desde la interfaz, sin red.

Funciona: arrancar, crear, cargar audio, reproducir, guardar y reabrir, `.arproj`, MP4 H.264/H.265, WebM AV1/VP9, PNG, JPEG, secuencia PNG, stems (con caché al recargar) y profundidad (vista previa).

## 3. Los `.arproj` reales

48 proyectos, 4 s de cada uno, `pre-sprint-opus` contra `7866baf`: ninguno falla al abrir ni al exportar.

- 46 cambian (media 0,97 a 2,6 sobre 255); 2 idénticos (solo tienen cámaras).
- Intencionado, `d13df26`: la búsqueda de vídeo va 1 ms más adelante y se borra la historia de estelas y ecos tras el calentamiento. Aislado en 7 proyectos; el resto, sin aislar.
- Un proyecto reexportado no sale idéntico al vídeo anterior.
- Muestra de 5 proyectos (grupos y vídeo) entre `7866baf` y `c09f95e`: 0 de diferencia.
- Detalle con imágenes (privadas, fuera del repo): `/private/tmp/ar-pruebas/arproj/resultado.md`.

## 4. Canción de 10 minutos

Escena: tres capas en un grupo con emisor y Bloom, 1080×1920. Carga de la máquina entre 11 y 30.

| Paso | Resultado |
|---|---|
| Sonoridad medida | 1,6 a 4 s |
| Análisis de la escena | 3,6 a 8,3 s |
| Saltar a 5, 300 y 590 s | 9 a 15 ms |
| Reproducción, 30 s | 116 a 120 fps; peor fotograma 22 a 114 ms |
| Export MP4 30 fps, canción entera | 395 s, 433 MB, dura 600,1 s, sin errores |
| Memoria del navegador (suma de RSS) | pico 2,4 GB al analizar y reproducir, 1,5 GB al exportar |
| Stems | **sin medida fiable**: 7 % a los 4,6 min (otro intento, más de 20 min sin acabar), carga de 16 a 110; se cortó |

Los stems cargan mucho la máquina por sí solos: sin ellos la carga bajó de 50 a 18. Repetir en reposo.

## Fallos

### Crítico: profundidad sobre una capa de vídeo exporta mal
1. Proyecto nuevo, una capa de vídeo 640×360 y un audio.
2. Añadir «View depth» o «Fog». La vista previa es correcta.
3. Exportar vídeo o secuencia PNG.

El mapa sale al tamaño nativo del vídeo, centrado; el resto, negro (con Fog, dos imágenes desalineadas). Repetido 3/3 en la compilada y en `c09f95e`. **Ya pasaba en `pre-sprint-opus`.** Con imagen fija no pasa.

### Alto: reiniciar el lanzador en menos de 30 s deja la app sin proyectos
1. `python3 .servidor/servidor.py app <puerto>`, abrir, Ctrl+C y volver a arrancar.

Sale en el puerto siguiente (3/3), que es otro origen. `libre()` hace `bind` sin `SO_REUSEADDR`. Abrirlo dos veces hace lo mismo.

### Alto: el lanzador puede abrir otro proyecto
Con otro servidor en `[::1]:<puerto>` (Vite por defecto), el lanzador escucha en `127.0.0.1`, imprime `localhost` y Chrome abre el otro. Pasa con `servidor.py` y `servidor.mjs`.

### Medio: con Trails, la capa sale negra en pausa y al reabrir
Imagen + «Trails» estando parado, o recargar. Negro hasta dar a play; «Guardar PNG» en 0:00 sale sin la capa. 3/3; **ya pasaba en `pre-sprint-opus`**. El vídeo exportado sale bien.

### Medio a bajo
- Export no siempre reproducible: el mismo proyecto da tramos distintos (6 casos en `7866baf`, 1 en la anterior, con la máquina muy cargada). Causa sin investigar.
- Textos en español con la interfaz en inglés (export, proyectos, Gradient, Text, Duplicate y otros) y `diagnostico.html`.
- Imagen dañada: capa vacía sin aviso.
- `servidor.mjs` se cae con `/%ZZ`.

## No probado
- Nada que necesite ventana: `ARRANCAR.command`, Gatekeeper, diálogos nativos de guardar.
- Micrófono, cámara, Record, importar SVG/PSD/AI/PDF en la compilada.
- Stems de una canción larga con la máquina en reposo.

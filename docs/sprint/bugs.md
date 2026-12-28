# Segunda caza de bugs (2026-12-28)

Rama `sprint/bugs`. «Antes» es el resultado del test con el código anterior.

## Arreglado

| ID | Qué pasaba | Test | Antes → después |
|---|---|---|---|
| B2-1 | Una capa de vídeo a 30 fps, exportada a 30 fps, repetía fotogramas: la búsqueda caía justo antes del inicio del fotograma | `export-fidelity` | 20 de 45 mal → 0 |
| B2-2 | Los efectos por encima de «Estelas» desaparecían al exportar, y también de la preview después | `export-fidelity` | 0 filtros → 1 |
| B2-3 | Al exportar desde el segundo 0, los fotogramas de calentamiento quedaban en estelas y ecos | `export-fidelity` | brillo 184 → 51 (el correcto) |
| B2-4 | El export no esperaba a las imágenes y vídeos que aún cargaban: salían en negro | `export-fidelity` | 0 → 255 |
| B2-5 | Con un efecto de profundidad, la captura ×2 (la calidad por defecto) lanzaba un error | `export-fidelity` | error → igual que a ×1 |
| B2-6 | Apagar y encender un efecto de profundidad rompía el dibujo del lienzo | `export-fidelity` | error → bien |
| B2-7 | El eco se dibujaba a ×1 aunque el export fuera a ×2 o ×3 | `export-fidelity` | sin medir → ×2 |
| B2-8 | Cancelar mientras se medía la sonoridad salía como error | `export-fidelity` | sin medir → cancelado |
| B2-9 | Mover el cabezal en pausa no actualizaba formas, textos ni degradados que siguen al sonido | `export-fidelity` | sin medir → bien |
| BUG-16 | Los arcos compactos de SVG desaparecían al importar | `svgPath.test.ts` | falla → pasa |
| BUG-4 | La segunda pestaña no podía tomar el control del proyecto; ahora tiene un botón, abre lo último guardado y la primera deja de guardar | `two-tabs` | sin botón → bien |

«Sin medir»: con el código anterior el test se detenía en B2-5, antes de llegar a ese caso.

## Arreglado sin test propio

- En pausa, el modo golpe solo veía el primer golpe de los 1,5 s de calentamiento: su reloj no avanzaba.
- Al terminar un export, la preview en pausa se quedaba con los valores del último fotograma exportado.
- El tramo previo del export no esperaba al mapa de profundidad del vídeo; y si ese mapa falla, el export ahora se detiene con un mensaje.
- «CRT» y «Onda expansiva» usan el tiempo de la canción, así que la preview y el vídeo coinciden. En pausa se quedan quietos.

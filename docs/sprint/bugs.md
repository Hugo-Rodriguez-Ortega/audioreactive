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

## Límites de lo arreglado

- Al tomar el control se descartan los cambios hechos en la segunda pestaña, y los de la primera que aún no se hubieran guardado (menos de medio segundo).
- El orden de los fotogramas se ha probado con MP4 (VP9) a 30 fps en Chromium. Falta probarlo con vídeos H.264 reales y a 24, 25 y 29,97 fps.

## Pendiente (visto al leer el código, sin reproducir)

| ID | Qué falta |
|---|---|
| REN-15 | El supermuestreo no llega a las capas con filtros: se procesan a ×1. Cambia el aspecto, conviene decidirlo con imágenes delante |
| REN-16 | Las fotos grandes se reducen sin mipmaps: parpadeo en el detalle fino |
| REN-12 | «Duplicar» con retardo y columnas moduladas pierde su historia en cada cambio de número |
| Eco modulado | Si la separación del eco cambia con el sonido, el eco se vacía en cada cambio |
| Ritmo del eco | La separación se redondea a fotogramas: varía entre la preview a 60 fps y un export a 24 o 30 |
| AUD-9 | El modo golpe depende de los fps del export |
| AUD-12, AUD-14 | Un fallo al empezar a grabar no limpia el motor ni el archivo; el export en tiempo real no vigila la pestaña oculta |
| AUD-15 | Si el modelo de profundidad falla una vez, no se reintenta hasta recargar |
| AUD-16 | Los códecs se comprueban a 1080p30, no con la configuración elegida |
| AUD-20, 21, 24 | Archivo de 0 bytes al cancelar, espacio en disco sin comprobar y «0:60» en el resumen |
| BUG-11 | Importar un SVG o PSD llena el historial de deshacer |
| BUG-12, 14, 15 | Campos sin validar en `.arproj`, migración antigua que borra antes de confirmar y PSD/PDF sin límite de memoria |
| BUG-19, 20, 21 | Ids enormes, SVG gigantes y presets perdidos con el almacenamiento lleno |

## Comprobación

- 558 tests unitarios y los dos golden idénticos.
- Batería de navegador: 65 de 70 a la primera, con otros agentes trabajando a la vez.
  - `secuencia-png` copiaba el bucle del export sin el nuevo reinicio tras el calentamiento; se añade ese paso al test y pasa.
  - `camara`, `canvas-robust`, `profundidad-guardada` y `psd-import` fallaron en la batería y pasaron al repetirlos solos. No se ha buscado la causa; hay que repetirlos con el Mac sin carga antes de fusionar.

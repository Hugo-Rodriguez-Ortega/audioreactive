---
name: project_audioreactive_importar_ficheros
description: Cómo entra cada formato (SVG, PSD, AI/PDF) y qué NO se puede importar de cada uno.
metadata:
  type: project
---

**Qué hay (2026-09-19):** además de imagen, vídeo y audio, el proyecto importa tres formatos, cada uno por su camino. El selector de capas (🖼️ Capa) **desvía solo** por extensión y tipo, así que da igual el botón que se use; los botones ⬡ SVG, ⧉ PSD y ◭ AI son atajos.

- **SVG → capas de TRAZADO** (`shapes/svgPath.ts` y `shapes/svgImport.ts`, puros, con tests). Un subtrazado por capa, todas en un grupo. Las curvas se muestrean y se simplifican (Douglas-Peucker): máximo 40 trazados y 160 puntos, quedándose con los más largos. El suavizado entra a 0 porque los puntos ya describen la curva. **No entra:** texto (hay que convertirlo a curvas en Illustrator), degradados, máscaras ni color — se importa la geometría.
- **PSD → una capa por capa** (`store/psdImport.ts` + `ag-psd`). Recortada a su caja y colocada con `colocar()`, con opacidad, modo de fusión, visibilidad, grupos y **máscara de capa aplicada** (el gris de la máscara pasa a ser el alfa). Tope de 60 capas.
- **AI / PDF → rasterizado** (`store/aiImport.ts` + `pdfjs-dist`). Un `.ai` solo se puede leer por la copia PDF que Illustrator guarda al marcar «Crear archivo PDF compatible»; sin ella, no se abre y se avisa. Si el documento trae capas de PDF, entra una capa por cada una.

**Lo que NO se puede importar de un PSD, y por qué:** los estilos de capa (sombra, resplandor, trazo, bisel), las capas de ajuste (curvas, niveles, tono) y las capas recortadas están en el fichero como PARÁMETROS que Photoshop interpreta al pintar, no como píxeles. Reproducirlos sería reimplementar su motor. Se avisa con el nombre de las capas y con qué hacer en Photoshop (rasterizar el estilo, combinar el ajuste). **No volver a intentar importarlos «a medias»:** el montaje saldría distinto sin explicación, que es justo lo que Hugo reportó el 2026-09-19.

**De un `.ai` NO salen trazados editables.** Para eso está el SVG, que Illustrator exporta en dos clics. El aviso al importar lo dice.

**Why:** son tres caminos con limitaciones distintas que se olvidan enseguida, y dos de ellas (SVG por el botón normal, máscaras del PSD) ya costaron un fallo reportado.

**How to apply:** los tests son `tests/e2e/svg-import.mjs`, `psd-import.mjs` y `ai-import.mjs`; los dos últimos **fabrican su propio fichero** (ag-psd escribe PSD; Chrome imprime el PDF y hay uno con capas escrito a mano), así que no hay binarios en el repo. `vite.config.ts` pre-optimiza `ag-psd` y `pdfjs-dist`: sin eso, Vite recarga la página a mitad de la primera importación. Ver [[project_audioreactive_retomar]].

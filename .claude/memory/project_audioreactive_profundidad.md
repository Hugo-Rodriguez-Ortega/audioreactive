---
name: project_audioreactive_profundidad
description: Cómo funciona la profundidad (mapa, ajustes, efectos) y los invariantes que no se pueden romper.
metadata:
  type: project
---

**Qué hay (2026-09-19):** mapa de profundidad con Depth Anything V2 Small (Apache-2.0) vía transformers.js, en `engine/depth.ts`. Fotos: se calcula una vez. Vídeo: `VideoDepth`, un mapa por fotograma (252 px asíncrono en la vista previa, 518 px esperando a cada uno al exportar, ~140 ms/fotograma). Seis efectos en la categoría «Profundidad»: desenfoque, niebla, recorte, paralaje, **Luz de relieve** y **Ver la profundidad**. Ajustes por capa en `store/depthAdjust.ts` («Fondo», «Primer plano», «Invertir» y «Pegar a la imagen», un bilateral guiado por color que afina los bordes), que se aplican en `prof()` dentro del shader, así que los ven todos los efectos a la vez. El mapa se guarda en el proyecto (`p:<proyecto>:depth:<capa>` en IndexedDB) y viaja en el `.arproj`.

**Invariantes que fallan en silencio si se rompen:**
- Cada fotograma se normaliza SOLO (nada de medias con los anteriores). Es lo que mantiene el export determinista: mismo fotograma → mismo mapa.
- El export espera a los mapas (`depthFramesReady()` por fotograma, `depthReady()` para las fotos). Quitar esa espera mete fotogramas sin efecto al principio.
- Los ajustes van en el shader (`prof()`) y en `remapDepth()`, que tienen que hacer la MISMA cuenta; la de TypeScript es la que está probada.
- La cámara en directo queda fuera a propósito.
- Subir la calidad del mapa NO pasa por cambiar de modelo: Depth Anything V2 Base y Large son CC-BY-NC. Las vías buenas son «Pegar a la imagen» (ya hecha) y subir el tamaño de entrada del modelo.

**No volver a intentar sin decidirlo antes:** «Cristal esmerilado» (`BackdropBlurFilter`) necesita arrancar PixiJS con `useBackBuffer`, y eso cambia el 74 % de los píxeles del fotograma de referencia. Medido el 2026-09-19.

**Why:** son decisiones medidas que no se ven en el código, y dos de ellas (determinismo y espera del export) son justo las que hacen que la vista previa y el fichero coincidan.

**How to apply:** antes de tocar profundidad, leer esta ficha y `docs/SPIKE-DEPTH-MAP.md`; los tests son `tests/e2e/profundidad.mjs` y `profundidad-guardada.mjs`, con un doble del modelo (`window.__depth.stub`) para no descargar 50 MB. Ver [[project_audioreactive_retomar]].

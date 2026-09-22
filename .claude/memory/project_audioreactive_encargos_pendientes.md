---
name: project_audioreactive_encargos_pendientes
description: Funcionalidades que Hugo pidió el 2026-08-07 y que quedan pendientes, con el motivo por el que no se hicieron en el momento.
metadata:
  type: project
---

Hugo pidió seis funcionalidades el **7 de agosto de 2026**. Dos se hicieron en el momento (renombrar capas con doble clic y el efecto Sombra paralela) y una ya existía (el LFO aleatorio). **Estas son las que quedan**, y el análisis completo de cada una vive en `ROADMAP.md`, en «Encargos pedidos el 2026-08-07».

**Why:** son peticiones directas suyas, no ideas del roadmap, y ninguna es urgente — pero se pierden con facilidad porque cada una está bloqueada por un trabajo previo distinto y no aparecen solas en ningún sitio del código.

**How to apply:**

- ~~**Mapa de degradado**~~ ✅ hecho el 2026-08-08.
- ~~**Bolas con un carácter de texto en vez de la esfera**~~ ✅ hecho el 2026-09-12 (tag previo `v0.07`): mando «Forma», cadena de caracteres, fuente, «Reparto» En orden / Al azar y Grosor modulable; el Relieve no actúa con carácter. Detalle y trampas de PixiJS en `ROADMAP.md`, «Bolas con carácter».
- ~~**Bolas con SVG**~~ ✅ hecho el 2026-09-22 (idea suya fuera del plan, tag previo `v0.22`): tercera Forma «SVG», uno o varios SVG importados repartidos con «Reparto», y mando «Color» Imagen / A elegir que vale para las tres formas. Los SVG viven saneados en el propio efecto (texto JSON). Detalle en `ROADMAP.md`, «Bolas con SVG».
- **Cola acordada el 2026-09-12:** Bolas con carácter ✅ y moverse por el lienzo con Espacio y zoom ✅ se hicieron ese mismo día. La entrada de audio en directo (pestaña, sistema, micro) y ⏺ Grabar se hicieron también el 2026-09-12 (Fase A, ver [[project_audioreactive_directo]]). La capa de cámara (Fase B) entró el 2026-09-14. El punto de control a mano se superó el 2026-09-18 (micrófono incluido). Desde entonces el orden lo marca «Por dónde seguir» de `ROADMAP.md`. (⌘1, zoom al 100 %, se comprobó a mano en su Chrome: llega a la app.)
- ~~**Editor visual de LFO**~~ ✅ hecho el 2026-09-19: onda «Dibujada a mano» (`custom`), puntos fase/valor que se arrastran en el recuadro del oscilador. Se mantuvo la condición innegociable: la curva sigue siendo una función del tiempo de canción.
- ~~**LFO aleatorio suavizado**~~ ✅ hecho el 2026-08-09: es la onda `drift` (mismo hash que `random`, interpolado con smoothstep).
- **Efecto «Blop» de TouchDesigner** — **pendiente de que Hugo pase una referencia visual**. No existe ningún operador con ese nombre en TouchDesigner. Si es el look de gotas que se funden, probablemente ya se puede hacer sin escribir código, encadenando Difuminar + Umbral (+ Estelas debajo): sería un preset. Si son metaballs de verdad, crea contenido en vez de transformar píxeles y cae del lado de las capas generativas — fase entera.

**Encargos nuevos del 2026-09-19** (notas de «Ideas rápidas» de Notion, valoradas en `ROADMAP.md` → «Notas de Hugo del 2026-09-19»):

- ~~**Retardo de Duplicar copia a copia**~~ ✅ 2026-09-19: eligió el orden de lectura; el anillo pasó de 6 ranuras a 11 (9 pasos) y se crea solo hasta el paso que se use.
- ~~**Importar SVG como capa de trazado**~~ ✅ 2026-09-19: botón «⬡ SVG», un trazado por subtrazado y todos en un grupo.
- ~~**Desplazamiento de tiempo con mapa**~~ ✅ 2026-09-19: mapa generado (lineal, radial, diagonal, ruido o la propia imagen) para que sus mandos se puedan modular; el pasado sale del anillo de retardo.
- ~~**Importar .psd con las capas separadas**~~ ✅ 2026-09-19 (`ag-psd`, MIT). Y el **`.ai` también** ✅: se lee la copia PDF que guarda Illustrator (pdf.js), rasterizado, con una capa por cada capa de PDF si las trae. Trazados editables siguen siendo cosa del SVG.
- ~~**Calidad del mapa de profundidad**~~ ✅ 2026-09-19: mando «Pegar a la imagen» (bilateral guiado por color). Ver [[project_audioreactive_profundidad]].

Relacionado: [[project_audioreactive_roadmap]], [[feedback_audioreactive_versionado_tags]].

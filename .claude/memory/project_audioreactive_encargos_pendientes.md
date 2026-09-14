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
- **Cola acordada el 2026-09-12:** Bolas con carácter ✅ y moverse por el lienzo con Espacio y zoom ✅ se hicieron ese mismo día. La entrada de audio en directo (pestaña, sistema, micro) y ⏺ Grabar se hicieron también el 2026-09-12 (Fase A, ver [[project_audioreactive_directo]]). La capa de cámara (Fase B) entró el 2026-09-14. Queda el punto de control a mano de las dos fases con Hugo y su veredicto sobre el retardo del micrófono; después, preguntarle qué sigue (la cola acordada ya está vacía). (⌘1, zoom al 100 %, se comprobó a mano en su Chrome: llega a la app.)
- **Editor visual de LFO** — dibujar la curva a mano. Va **junto a los keyframes y la línea de tiempo** de la Fase 3, porque comparten toda la maquinaria de dibujar y arrastrar curvas; hacerlo antes sería construirla dos veces. Condición innegociable: la curva tiene que seguir siendo una **función del tiempo de canción** (lista de puntos interpolada), o se caen pausar, el scrub, la igualdad preview/export y los tests sin navegador.
- ~~**LFO aleatorio suavizado**~~ ✅ hecho el 2026-08-09: es la onda `drift` (mismo hash que `random`, interpolado con smoothstep).
- **Efecto «Blop» de TouchDesigner** — **pendiente de que Hugo pase una referencia visual**. No existe ningún operador con ese nombre en TouchDesigner. Si es el look de gotas que se funden, probablemente ya se puede hacer sin escribir código, encadenando Difuminar + Umbral (+ Estelas debajo): sería un preset. Si son metaballs de verdad, crea contenido en vez de transformar píxeles y cae del lado de las capas generativas — fase entera.

Relacionado: [[project_audioreactive_roadmap]], [[feedback_audioreactive_versionado_tags]].

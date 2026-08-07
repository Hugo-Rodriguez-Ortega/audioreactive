---
name: project_audioreactive_encargos_pendientes
description: Funcionalidades que Hugo pidió el 2026-08-07 y que quedan pendientes, con el motivo por el que no se hicieron en el momento.
metadata:
  type: project
---

Hugo pidió seis funcionalidades el **7 de agosto de 2026**. Dos se hicieron en el momento (renombrar capas con doble clic y el efecto Sombra paralela) y una ya existía (el LFO aleatorio). **Estas son las que quedan**, y el análisis completo de cada una vive en `ROADMAP.md`, en «Encargos pedidos el 2026-08-07».

**Why:** son peticiones directas suyas, no ideas del roadmap, y ninguna es urgente — pero se pierden con facilidad porque cada una está bloqueada por un trabajo previo distinto y no aparecen solas en ningún sitio del código.

**How to apply:**

- **Mapa de degradado** — mapear el brillo de cada píxel a una rampa de colores (el duotono de Photoshop). Bloqueado por la **2.10** (parámetros que no son números): necesita un tipo *rampa*. Ojo: `ColorGradientFilter` de `pixi-filters` está instalado pero **no sirve** — pinta un degradado posicional, no mapea el brillo. Hay que escribir el shader. Abre después tinte, duotono y reemplazo de color.
- **Bolas con un carácter de texto en vez de la esfera** — la bola sigue siendo el valor por defecto. Bloqueado por la **2.10** *y* por el problema de las fuentes: si el proyecto guarda «Helvetica» y se abre en otra máquina, el vídeo exportado sale distinto. Es el primer sitio donde aparece el problema de fuentes de las capas generativas.
- **Editor visual de LFO** — dibujar la curva a mano. Va **junto a los keyframes y la línea de tiempo** de la Fase 3, porque comparten toda la maquinaria de dibujar y arrastrar curvas; hacerlo antes sería construirla dos veces. Condición innegociable: la curva tiene que seguir siendo una **función del tiempo de canción** (lista de puntos interpolada), o se caen pausar, el scrub, la igualdad preview/export y los tests sin navegador.
- **LFO aleatorio suavizado** — el de saltos (`wave: 'random'`, sample & hold) ya existe con hash reproducible. Falta la variante que interpola entre valores para dar deriva orgánica. Es barata y no depende de nada.
- **Efecto «Blop» de TouchDesigner** — **pendiente de que Hugo pase una referencia visual**. No existe ningún operador con ese nombre en TouchDesigner. Si es el look de gotas que se funden, probablemente ya se puede hacer sin escribir código, encadenando Difuminar + Umbral (+ Estelas debajo): sería un preset. Si son metaballs de verdad, crea contenido en vez de transformar píxeles y cae del lado de las capas generativas — fase entera.

Relacionado: [[project_audioreactive_roadmap]], [[feedback_audioreactive_versionado_tags]].

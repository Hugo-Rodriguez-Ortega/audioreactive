---
name: project_audioreactive_posicionamiento
description: "Decisiones de producto de Audio Reactive fijadas el 2026-07-27: para quién es, editor antes que directo, licencia copyleft, comunidad de descarga y no de código, +80 h/mes."
metadata:
  node_type: memory
  type: project
---

Decisiones de producto que Hugo fijó el **2026-07-27** al preparar la investigación de
mercado (`docs/BRIEF-INVESTIGACION-MERCADO.md`, §1.b). No se deducen del código.

| Tema | Decisión |
|---|---|
| Producto | **Editor offline primero**, directo/VJ como fase posterior. Son dos productos, no uno. |
| Usuario | **Diseñadores y creadores visuales**: saben de imagen, **no quieren programar shaders ni montar grafos de nodos**. |
| Brújula de diseño | **Figma + Ableton Live**: accesibilidad e inmediatez del primero, potencia de instrumento del segundo. |
| Objetivo | Open source con comunidad. **No busca vivir de ello.** |
| Dedicación | **+80 h/mes** — es prácticamente su trabajo. Los plazos se estiman con esta cifra. |
| Plataformas | **macOS y Windows** (no solo Mac). |
| Licencia | **Copyleft** (GPL/AGPL): que nadie cierre un fork comercial. |
| Comunidad | *"Que se descargue y ya."* Abierto y gratis, pero **él decide y desarrolla**; sin gestionar PRs ni prometer soporte. |
| Alcance creativo | **Material propio + generativo mezclados** (capas con fotos/vídeo del usuario junto a capas generadas). |
| Export | **Versatilidad**: el mismo proyecto sirve para un reel y para una pieza que se monta en After Effects/Resolve. |
| Presets | Nutrirse de lo que existe (MilkDrop, ISF…) **reimplementándolo desde cero**, formato propio. No importar formatos ajenos. |

**Por qué importa:** su queja original con TouchDesigner/Max/etc. no es que no sepa usarlos
—llegó a sacar resultados— sino que **programar + nodos** hacen que cualquier resultado cueste
muchísimas horas. La accesibilidad que persigue es *tiempo hasta el primer resultado bueno*.

**Cómo aplicarlo:** al proponer arquitectura o features, favorecer lo que sirva al editor y a
un diseñador sin código; mantener la puerta del directo abierta sin encarecer el editor (capa
de modulación agnóstica de la fuente, análisis fuera del hilo principal). Señalarle las tres
tensiones de su plan cuando toquen: copyleft sin comunidad de código = todos los costes del OSS
sin su principal beneficio; reimplementar una biblioteca de presets es la partida oculta más
grande; y "material propio + generativo" es probablemente su verdadero diferencial, no la
palabra "accesibilidad".

## Conclusiones de la investigación de mercado (2026-07-27)

El estudio completo con fuentes vive en **`docs/INVESTIGACION-MERCADO.md`** (encargo en
`docs/BRIEF-INVESTIGACION-MERCADO.md`). Lo que no conviene olvidar:

- **Posicionamiento elegido (H1):** *"tus imágenes y vídeos, movidos por tu música, con control
  real y sin programar"*. El hueco no es la accesibilidad —está ocupada por arriba (Synesthesia
  $199) y por abajo (Vizzy gratis)— sino la **profundidad de composición sobre material propio
  con export offline**. Nadie lo cubre: lo gratis son visualizadores de barras, lo profundo son
  nodos o código, y Synesthesia **no exporta vídeo**.
- **Decisión técnica adelantada:** el export debe salir del webview. Tauri usa **WKWebView** en
  macOS y WebCodecs completo solo existe desde Safari 26. Abstraer `exporter.ts` tras una
  interfaz `FrameSink` **antes** de la Fase 1; luego backend Rust/FFmpeg. Precedente: Wav2Bar
  (Tauri + Rust + FFmpeg).
- **Micro / Ableton / FL es barato**: lo resuelve el ecosistema (BlackHole, VB-Cable) — basta con
  elegir dispositivo de entrada. Va **después** del refactor, como fuente de modulación.
- **Licencia: GPL-3.0**, no AGPL — la cláusula de red no se dispara en escritorio. Solo cambiaría
  si sigue habiendo versión web pública.
- **Donaciones ≠ ingresos**: Krita, con fundación y 4 devs, recauda ~2.623 $/mes. Coherente con
  "no busco vivir de esto", incompatible con cualquier otra expectativa.
- **Techo de tracción realista del nicho**: TiXL (MIT, 9.161 commits) = 5.000 estrellas;
  r/vjing = 43.000 miembros.

Ver [[project_audioreactive_prioridades]] y [[project_audioreactive_roadmap]].

## Lo que Hugo concluyó al probar los directos (2026-10-12/13, I0)

Probó Ladybug, Mosh-Pro, Beatsee y Sketch Tools. Por cercanía: **1 Sketch Tools · 2 Beatsee ·
3 Mosh-Pro · 4 Ladybug**. El detalle está en la base «Competidores directos» de Notion (UDIT).

- **Ganamos en potencia de audio, perdemos en claridad.** Nadie controla curva, ataque y
  sensibilidad por parámetro como nosotros, pero el modal «React to» de Sketch Tools se entiende
  mejor que nuestra modulación. Al diseñar la UI de modulación, lo simple va delante y lo fino
  detrás. **Matiz (contraste con su código, 2026-10-13):** su «React to» SÍ tiene curva,
  attack/decay/release, umbral y LFO; lo que pasa es que lo esconde bien. No vender «más potencia»
  como diferencial frente a Sketch Tools sin comprobarlo.
- **Audio-reactivo al 50/50 con lo visual.** Ningún competidor lo pone en el centro.
- **Construir desde cero, no presets de trends.** Todos van de plantillas: arrastras, tocas dos
  parámetros y exportas. Hugo no quiere eso. Los presets sí, pero como punto de partida editable
  y separados con claridad de los efectos.
- **Centrarse en 2D.** Varios se dispersan en 3D y en «tools» generativas. Hugo lo ve como
  debilidad suya, no como hueco nuestro.
- **El branding del sector está por hacer**: naming literal y vacío, sin narrativa ni ideal. El
  diferencial de marca es vender un ideal, una narrativa y un lifestyle, con el branding coherente
  en usabilidad, narrativa e interfaz.
- **El target es compartido** (diseñadores y gente del audiovisual que quieren resultados potentes
  con poco esfuerzo). No se diferencia por el público, sino por la propuesta.

**Cómo aplicarlo:** ante una feature, preguntarse si la hace más legible o solo más potente; la
potencia ya la tenemos. No proponer packs de presets de moda como reclamo. Ideas concretas de
software en ROADMAP.md, «Ideas que salen del análisis de competencia».

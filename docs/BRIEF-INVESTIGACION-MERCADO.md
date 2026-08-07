# Brief de investigación — Audio Reactive: mercado, competidores y posicionamiento

> **Qué es este documento.** Un encargo cerrado para que **otro chat de Claude** (con búsqueda
> web activada) produzca una investigación de mercado. No es el resultado: es el pliego.
>
> **Cómo usarlo.** Abrir un chat nuevo, pegar el bloque `PROMPT DE ARRANQUE` del final y
> adjuntar/referenciar este fichero completo. La investigación debe entregarse como un
> documento nuevo, `docs/INVESTIGACION-MERCADO.md`, sin tocar nada más del repo.

---

## 0. Reglas de la investigación (no negociables)

1. **Buscar de verdad.** Nada de responder de memoria. Todo dato de producto (precio,
   licencia, plataforma, si sigue vivo) sale de una búsqueda con URL y **fecha de consulta**.
   Los precios y las licencias cambian: si no se ha verificado hoy, se marca como no verificado.
2. **Tres etiquetas obligatorias por afirmación**: `[verificado: URL, fecha]`,
   `[inferido: razonamiento]`, `[no verificado]`. Una tabla llena de datos sin fuente es
   peor que una tabla con huecos.
3. **Prohibido hacer la pelota.** El encargo no es validar la idea, es intentar tumbarla.
   Cada hipótesis de posicionamiento se entrega **con su contraargumento más fuerte**. Si la
   conclusión honesta es "este hueco no existe" o "está ocupado", eso es el entregable.
4. **Nada de listas de nombres sin analizar.** Un competidor mencionado sin precio, sin
   plataforma y sin un punto débil concreto no cuenta como cubierto.
5. **Distinguir lo que hoy existe de lo que está planeado.** El estado real del proyecto está
   en `ROADMAP.md` y en el código; lo que se compara con los competidores es **lo que hay
   hoy**, y aparte, lo que habría en la Fase 3.
6. **Fecha de referencia: 2026-07-27.** Marcar como obsoleto cualquier dato anterior a 2025
   que no se haya podido reconfirmar.

---

## 1. El proyecto que se investiga (estado real, leído del código)

**Audio Reactive** — editor visual audio-reactivo. Hoy es una **app web** (React 19 + Vite 8
+ **PixiJS 8** / WebGL + zustand + `mediabunny`), ~8.000 líneas, que corre en local con
`pnpm dev`. Proyecto personal de un diseñador; **no publicado, sin usuarios, sin repo público**.

Lo que **ya hace**:

- Árbol de **capas y grupos** con imágenes/vídeo, deshacer/rehacer, persistencia en IndexedDB,
  proyectos con miniaturas y fichero propio `.arproj` (import/export).
- **~20 efectos** WebGL (blur, brillo, contraste, saturación, pixelate, semitono, umbral,
  ruido/grano, glitch, rgbSplit, twist, zoomBlur, edges, key blanco/negro, estelas con
  ping-pong de texturas, transform: escala/rotación/posición).
- **Modulación por audio**: un análisis FFT (`fftSize = 1024`) con selector de banda por
  efecto, moldeado de señal (curva, decay, umbral de golpe), medidores y espectro en la UI.
- **Export**: PNG / JPEG / **MP4 (códec avc)** vía `mediabunny`, con dos caminos —
  render **offline** con espectrograma pre-calculado (bueno) y MediaRecorder en tiempo real
  (peor). Formatos 1080×1080, 1080×1350, 1080×1920, 2000×2000.
- Tests: 65 unitarios (vitest) + un test visual golden-frame + 6 scripts Playwright.

Lo que **no hace hoy** (importante para no comparar de más):

- No hay entrada de micro/línea/instrumento en vivo, **no hay MIDI, ni OSC, ni Ableton Link**.
- No hay salida a otra app (**sin Syphon / Spout / NDI**), ni multi-pantalla, ni proyección.
- No hay keyframes ni timeline real, no hay LFOs: **la única fuente de modulación es el audio**.
- Un efecto = **un solo parámetro** modulable. Sin detección de BPM ni de onsets por spectral
  flux. Sin normalización de loudness. Sin compensación de latencia audio↔visual.
- No hay secuencia PNG ni export con alfa. Un solo códec. En la práctica **Chrome-only**.
- **No es descargable**: es un dev server. El empaquetado (Tauri) está en Fase 3.

**El horizonte declarado por el autor** (esto es intención, no producto): app **open source
descargable** para trabajar en local; muchos más efectos, capas y animación; y —posiblemente—
entrada de audio en directo (instrumentos, micros) para **visuales de conciertos y performance**.

**La tesis del autor, que hay que poner a prueba, no dar por buena:**

> "Los softwares audio-reactivos son complejos, difíciles, cero accesibles y con poca
> información fácil. Mi propuesta de valor es accesibilidad y sencillez, sin renunciar a ser
> potente y útil."

---

## 1.b Decisiones ya tomadas por el autor (2026-07-27)

Esto es contexto **dado**, no materia a debatir por defecto — pero si la investigación
encuentra evidencia fuerte en contra de alguna, tiene mandato explícito para decirlo.

| Tema | Decisión |
|---|---|
| **Producto** | **Editor offline primero**, directo como fase posterior. Se asume que son dos productos. |
| **Usuario** | **Diseñadores y creadores visuales**: saben de imagen, quieren control y buen resultado, **no quieren programar shaders ni montar grafos de nodos**. |
| **Objetivo** | Proyecto **open source con comunidad**; no busca vivir de ello. |
| **Dedicación** | **+80 h/mes** — es prácticamente su trabajo. La viabilidad hay que evaluarla con esta cifra, no con la de un proyecto de fin de semana. |
| **Plataformas** | **macOS y Windows**. |
| **Licencia** | Quiere **blindarlo**: copyleft (GPL/AGPL) o equivalente; que nadie cierre un fork comercial. |
| **Modelo de comunidad** | *"Que se descargue y ya."* Código abierto y gratis, pero **él decide y desarrolla**; nada de gestionar un flujo de PRs ni prometer soporte. |
| **Alcance creativo** | **Material propio + generativo, mezclados**: capas con fotos/vídeos del usuario conviviendo con capas generadas por la app. |
| **Export** | **Versatilidad de calidad**: mismo proyecto sirve para un reel de Instagram o para una pieza que se monta después en After Effects/Resolve. |
| **Presets** | **Nutrirse de lo que ya existe pero reimplementándolo desde cero**, con formato propio y control total. No importar formatos ajenos. |
| **Límites** | Ninguno: acepta conclusiones que contradigan su plan, incluida "el hueco no existe". |

**Experiencia previa del autor con la competencia:** ha llegado a sacar resultados con esas
herramientas, no se quedó en los tutoriales. Lo que le expulsó fueron **dos cosas a la vez**:
que hay que programar y que el paradigma de nodos no se entiende — resumido por él como
*"sacar resultados es muy complejo y tienes que dedicarle muchas horas"*. **Su brújula de
diseño es Figma + Ableton Live**: la accesibilidad y la inmediatez del primero, la potencia
de instrumento profesional del segundo.

**Tres tensiones internas que la investigación debe señalar sin suavizar:**

1. **Copyleft + "que se descargue y ya".** Quiere protección de comunidad sin querer comunidad
   de código. Es coherente, pero significa asumir **todos los costes del open source** (releases
   firmadas en dos sistemas, notarización de Apple, bugs de GPU ajenas, issues) **sin su
   principal beneficio** (que otros escriban efectos). Cuantificar ese coste con las +80 h/mes
   sobre la mesa y decir si compensa frente a alternativas (binarios gratis con fuente visible,
   source-available, abrir el código más tarde).
2. **"Reimplementar presets desde cero".** Estudiar técnicas es legítimo; portar el código de un
   preset GPL sin respetar su licencia, no. Aclarar la línea legal, y estimar cuántas horas
   cuesta de verdad reconstruir una biblioteca propia comparable — es el trabajo que hoy
   regalan MilkDrop/projectM y que sería la mayor partida oculta del proyecto.
3. **Material propio + generativo.** Es la decisión más interesante y hay que verificar si es
   un hueco real: la mayoría de la competencia accesible (Synesthesia, MilkDrop, Specterr) es
   **generativa pura** o **plantilla pura**, y la que sí acepta tu material (Resolume,
   TouchDesigner, After Effects) es cara o difícil. Si eso se confirma, el posicionamiento no
   es "más fácil que TouchDesigner" sino **"tus imágenes, movidas por tu música, sin programar"**.

---

## 2. La tensión central que la investigación tiene que resolver

> **Actualización:** el autor ya ha elegido **editor primero, directo después** (§1.b). La
> pregunta ya no es "cuál de los dos", sino: **¿qué decisiones de arquitectura hay que tomar
> ahora para que la puerta del directo siga abierta sin encarecer el editor?** (capa de
> modulación agnóstica de la fuente, análisis fuera del hilo principal, latencia, abstracción
> de entrada para MIDI/OSC…), **y merece la pena esa fase 2 o no?** La investigación debe
> responder ambas. La tabla siguiente sigue siendo el mapa de lo que separa a los dos mundos.

Son **dos productos distintos**, con mercados, competidores y requisitos técnicos que no se
parecen en nada:

| | **A · Editor offline** | **B · Instrumento en directo** |
|---|---|---|
| Qué haces | cargas un tema, montas visuales, **exportas un vídeo** | tocas/pinchas y el visual sale **en tiempo real** |
| Quién paga | músicos, sellos, creadores de contenido, diseñadores | VJs, salas, técnicos de gira, artistas de performance |
| Qué exige | calidad de export, alfa, códecs, integración con AE/Resolve | latencia baja, MIDI/OSC, Syphon/NDI, multi-salida, **no puede crashear en directo** |
| Dónde está hoy Audio Reactive | **aquí, entero** | nada |

**La investigación debe pronunciarse explícitamente sobre cuál de los dos es el producto**, o
si existe un camino real para ser los dos (y qué cuesta). Un editor offline que "algún día
también hará directos" es la forma más común de que un proyecto de este tipo no destaque en
ninguno de los dos.

---

## 3. Bloques de investigación

### Bloque 1 — Mapa del mercado por segmentos

Segmentar por **quién es el usuario y qué produce**, no por tecnología. Como mínimo:

- **A. Pro / gira / instalación**: TouchDesigner, Notch, Resolume Arena, Millumin, Smode,
  disguise, MadMapper, Modul8, VDMX.
- **B. Prosumer / VJ de club y bedroom**: Synesthesia, Magic Music Visuals, Resolume Avenue,
  Plane9, apps de VJ móviles.
- **C. Vídeo musical exportado (probablemente el mercado que más paga)**: Specterr, Vizzy,
  Renderforest, Headliner, Kapwing, **ZGameEditor Visualizer** (gratis dentro de FL Studio),
  y el flujo incumbente real: **After Effects + Trapcode/Sound Keys**, **Blender** con audio
  bakeado a F-curves, **DaVinci Resolve/Fusion**.
- **D. Creative coders / live coders**: Hydra, p5.js + p5.sound, Processing, openFrameworks,
  cables.gl, KodeLife, Bonzomatic, VEDA, vvvv, Max/MSP + Jitter, Vuo, Isadora.
- **E. Streamers / OBS**: plugins y overlays audio-reactivos para OBS.
- **F. Consumo / hobby**: MilkDrop / **projectM** / **Butterchurn** (el ecosistema de presets
  open source más grande que existe), visualizadores de Winamp/AIMP, Wallpaper Engine.
- **G. Generativo con IA**: Neural Frames, Kaiber, flujos Deforum audio-reactivos.

> Esta lista es un **punto de partida a verificar**, no una verdad: confirmar cuáles siguen
> vivos en 2026, cuáles han muerto o cambiado de modelo, y **añadir los que falten** —
> especialmente lo que haya nacido en 2024-2026, que es justo lo que un listado de memoria
> se pierde. Buscar también en español/otros idiomas y en itch.io, GitHub trending y Product Hunt.

Entregable del bloque: una tabla-mapa `segmento × herramientas × precio × plataforma ×
licencia × ¿vivo?`, y una frase por segmento: *"el que manda aquí es X porque Y"*.

### Bloque 2 — Fichas de competidor (8-12, en profundidad)

Elegir los que de verdad se solapan con Audio Reactive (hoy o en Fase 3). Ficha obligatoria:

1. Qué es en una frase y **para quién**.
2. **Precio y licencia** exactos, con fuente y fecha. Si es open source: qué licencia y quién
   lo sostiene (fundación, empresa, una persona).
3. Plataformas y requisitos. ¿Descargable, web, plugin?
4. **Entrada de audio**: fichero, sistema, línea/micro, MIDI, OSC, Link, análisis que hace
   (bandas, onsets, BPM, normalización).
5. **Salida**: tiempo real, export a vídeo, códecs, alfa, secuencia de imágenes, Syphon/Spout/NDI,
   multi-pantalla.
6. **Curva de aprendizaje**, con evidencia: ¿hace falta programar? ¿nodos? ¿cuánto tarda un
   novato en el primer resultado según tutoriales/reseñas reales? *(Es el eje que expulsó al
   autor: programar **y** nodos. Puntuar cada herramienta en los dos.)*
6.b **¿Admite material propio del usuario** (fotos, vídeo, capas) o solo genera desde cero?
   ¿Se pueden mezclar ambas cosas y con qué facilidad? **Columna obligatoria**: es la apuesta
   central de Audio Reactive.
7. **Comunidad y ecosistema**: tamaño, dónde vive, si hay economía de presets/plantillas.
8. **Su punto débil concreto y explotable** — no "es caro", sino algo que un producto nuevo
   pueda hacer mejor de forma sostenida.
9. **Qué hace mejor que Audio Reactive y que duele admitir.**

Cubrir sí o sí, aunque incomoden: **Synesthesia** y **Magic Music Visuals** (ambos se venden
exactamente como "lo accesible frente a TouchDesigner" → si son buenos, el hueco declarado ya
tiene dueño), **Specterr/Vizzy** (accesibilidad total, cero curva, mercado C),
**Butterchurn/projectM** (gratis, infinitos presets, audio-reactivo puro), **cables.gl** (nodos
en el navegador, freemium), **Hydra** (open source, navegador, comunidad viva) y
**TouchDesigner** (el techo con el que se compara todo el mundo).

### Bloque 3 — Contraste con Audio Reactive (matriz honesta)

Matriz de capacidades: filas = capacidades (las de la §1 de este brief), columnas = Audio
Reactive **hoy**, Audio Reactive **Fase 3 según ROADMAP**, y 5-6 competidores. Tres estados:
tiene / no tiene / parcial-con-matiz.

De ahí sacar:

- **Deuda de paridad**: qué es *ticket de entrada* por segmento — lo que si no tienes, no te
  toman en serio (p. ej. para el segmento B: Syphon/NDI y MIDI; para el C: alfa y secuencia PNG).
- **Ventajas reales que ya existen**, si las hay, y por qué son ventajas (no "está en la web",
  sino qué gana el usuario).
- **Ventajas falsas**: cosas que el autor puede creer diferenciales y en realidad son
  estándar en la competencia.

### Bloque 4 — Someter la tesis a juicio

La afirmación "los audio-reactivos son inaccesibles" hay que tratarla como hipótesis
falsable. Preguntas concretas:

- ¿**Qué** es lo difícil exactamente? ¿Programar shaders? ¿El paradigma de nodos? ¿Que no
  entiendes qué banda mueve qué? ¿Que hay que configurar el audio del sistema? ¿El precio?
  ¿La instalación? Buscar **evidencia real**: reseñas, hilos de r/vjing, r/TouchDesigner,
  foros, comentarios de tutoriales, preguntas de principiantes que se repiten.
- ¿Qué han intentado ya los que atacaron ese problema (Synesthesia, Magic, cables.gl) y **por
  qué no ha bastado**? ¿O sí bastó y el hueco no existe?
- ¿La gente que dice "es muy difícil" **pagaría/usaría** una alternativa más simple, o lo que
  quiere es un tutorial mejor / una plantilla? (Distinguir problema de herramienta de problema
  de aprendizaje: si el segundo, el producto correcto podría ser otro.)
- ¿"Sencillo" y "potente" se han conseguido a la vez en otro dominio creativo? Casos a mirar:
  Figma vs Illustrator, Blender 2.8, Ableton Live vs Pro Tools, Rive, Krita, Cavalry vs After
  Effects. **Qué decisión concreta de diseño** hizo posible esa combinación en cada uno.

### Bloque 5 — Dónde está el hueco (con su contraargumento)

Entregar **3 hipótesis de posicionamiento**, cada una con: a quién sirve, qué habría que
construir, qué se renuncia, en qué competidor golpea, **y por qué podría estar equivocada**.

Explorar al menos estos ángulos (sin casarse con ninguno):

- **La modulación legible.** El hueco no es "hacer efectos bonitos" sino *entender por qué se
  mueve lo que se mueve*: qué señal, qué banda, qué curva, y verlo. Es lo que en TouchDesigner
  requiere montar una cadena de CHOPs. ¿Es defendible una "matriz de modulación" visual y
  didáctica como núcleo del producto?
- **"Funciona con cualquier canción".** Normalización de loudness + onsets + BPM hacen que un
  preset se comporte igual con un demo mal masterizado que con un máster de sello. Es
  invisible en una feature list y es lo que separa "juguete" de "herramienta". ¿Lo hacen bien
  los competidores? (Comprobarlo, es un punto débil frecuente.)
- **El puente al editor.** Alfa, secuencia PNG, ProRes, exportar capas por separado para
  montar en AE/Resolve/Premiere. El segmento C está mal servido justo aquí.
- **Tus imágenes, movidas por tu música.** El autor quiere mezclar material propio y
  generativo (§1.b). Verificar el hueco: ¿quién más deja traer tus fotos/vídeos y modularlos
  con audio **sin programar y sin nodos**? Si la respuesta es "solo las caras y difíciles",
  este es probablemente el posicionamiento más fuerte del proyecto, y "accesibilidad" pasa a
  ser el *cómo*, no el *qué*.
- **Biblioteca de presets propia.** El autor descarta importar formatos ajenos y quiere
  reimplementar desde cero. Analizar: (a) qué hace bueno a un preset de MilkDrop/ISF/Synesthesia
  —técnicas, no código—, (b) dónde está la línea legal entre estudiar y portar, (c) cuántas
  horas cuesta de verdad una biblioteca propia que aguante la comparación, y (d) si conviene
  una capa de importación como puente pese a todo.
- **Seguridad fotosensible.** Estroboscopios y flashes son un riesgo real (epilepsia
  fotosensible) y casi ninguna herramienta lo gestiona. Un limitador de flash y un aviso
  serían **accesibilidad de verdad**, no solo facilidad de uso — y un diferencial ético
  citable. Investigar si existe normativa/guía aplicable (p. ej. criterios tipo WCAG 2.3.1,
  guías de Harding) y qué hacen los competidores.
- **Accesibilidad literal**: teclado, contraste, lectores de pantalla, daltonismo. Nadie en
  este nicho lo hace. ¿Es un diferencial real o solo una virtud?

### Bloque 6 — Viabilidad técnica del plan declarado

- **Web vs descargable.** Qué se gana y qué se pierde con **Tauri** frente a Electron o
  nativo. ¿Qué sigue siendo **imposible desde el navegador** aunque lo empaquetes (Syphon/
  Spout/NDI, multi-GPU, captura de audio del sistema, latencia)? Estado real de **WebGPU**,
  **WebMIDI**, **WebCodecs** y latencia de **WebAudio** en 2026, y qué implica que hoy sea
  Chrome-only.
- **El salto al directo.** Qué hace falta técnicamente para que sirva en un concierto:
  latencia de extremo a extremo, entrada de línea/instrumento, MIDI/OSC/Ableton Link,
  modo pantalla completa en segunda salida, robustez (no crashear en directo), *blackout*
  de emergencia. Estimar la magnitud del trabajo frente a la arquitectura actual (PixiJS,
  análisis en el hilo principal, render offline con espectrograma pre-calculado).
- **Estándares que dan credibilidad**: ISF, Syphon/Spout/NDI, Art-Net/DMX, OSC, Ableton Link,
  MIDI. Cuáles son imprescindibles por segmento.

### Bloque 7 — Sostenibilidad del open source

- Modelos que funcionan en herramientas creativas open source: Blender (fundación +
  patrocinio), Krita, Ardour (pago voluntario), Godot, Obsidian (no OSS pero modelo relevante),
  cables.gl (freemium). **Qué recauda cada uno y con qué mecanismo**, con fuentes.
- **Elección de licencia.** El autor quiere copyleft (§1.b). Comparar **GPL-3.0 vs AGPL vs
  MPL vs source-available** (BSL, Elastic, licencias no-comerciales) *para una app de
  escritorio*: qué protege cada una de verdad, qué obliga, y qué efecto tiene sobre un futuro
  ecosistema de presets y plugins. Casos reales de forks comerciales de herramientas creativas
  open source y cómo acabaron.
- **Coste real de mantener open source con usuarios y sin colaboradores** — el modelo que ha
  elegido (§1.b, tensión 1): issues, bugs en GPUs ajenas, releases firmadas para macOS **y**
  Windows, notarización de Apple, certificado de firma, actualizaciones. Estimar **horas/mes**
  y **euros/año**, y contrastarlo con sus +80 h/mes disponibles.
- ¿Existe una versión de este proyecto que **no** sea open source, o que lo sea más tarde, y
  tenga más sentido dado ese modelo? Darla como opción argumentada aunque contradiga al autor.

### Bloque 8 — Riesgos y pre-mortem

Escribir desde 2029: *"el proyecto fracasó; ¿por qué?"*. Al menos 8 causas, ordenadas por
probabilidad, cada una con **la señal temprana** que la delataría y **la contramedida barata**
que se puede tomar ya. Incluir explícitamente el escenario "un competidor con equipo lo hace
igual de bien y con presupuesto de marketing" y el escenario "la generación de vídeo por IA se
come el segmento C entero".

### Bloque 9 — Horizonte

Ligado a las fases reales de `ROADMAP.md` (Fase 1 refactor del núcleo, Fase 2 calidad, Fase 3
producto). Tres horizontes — **6, 18 y 36 meses** — y para cada uno: qué es el producto, para
quién, con qué se compara, y **qué hito demuestra que la tesis es cierta o falsa**. Nada de
"conseguir usuarios": hitos falsables.

---

## 4. Formato del entregable

Un solo fichero `docs/INVESTIGACION-MERCADO.md`, en español, con:

1. **Resumen ejecutivo — 1 página.** Lo primero: las 5 conclusiones que cambian decisiones.
   Que la primera frase sea la respuesta a "¿tiene sentido este proyecto y bajo qué forma?".
2. Los bloques 1-9 en ese orden.
3. **Bibliografía** con todas las URLs y fechas de consulta.
4. **"Lo que no he podido verificar"** — lista explícita de huecos y por qué.
5. **"Decisiones que solo puede tomar Hugo"** — las preguntas que la investigación deja
   abiertas a propósito, con las opciones y sus consecuencias.

Tono: analista escéptico. Frases cortas. Tablas donde haya comparación. Cero relleno, cero
"en el vibrante panorama de las herramientas creativas". Si un apartado se resuelve en tres
líneas, tres líneas.

---

## 5. Contexto extra que el chat de investigación debe leer del repo

- `ROADMAP.md` — el estado técnico real y el plan por fases. **Es la fuente de verdad** sobre
  qué existe y qué no.
- `.claude/memory/project_audioreactive_stack.md` — stack y estructura.
- `.claude/memory/project_audioreactive_prioridades.md` — calendario y prioridades del autor.
- `src/effects/meta.ts` — la lista literal de efectos.
- `src/engine/audio.ts`, `src/engine/shaping.ts` — qué análisis de audio hay de verdad.
- `src/engine/exporter.ts` — qué se puede exportar hoy.

---

## PROMPT DE ARRANQUE

> Copiar tal cual en el chat nuevo (con búsqueda web disponible):

```
Eres un analista de mercado escéptico. Tu encargo está en
docs/BRIEF-INVESTIGACION-MERCADO.md de este repo: léelo entero antes de nada, junto
con ROADMAP.md y los ficheros que el brief lista en su §5.

Es una investigación de mercado sobre Audio Reactive, un editor visual audio-reactivo
open source que quiero lanzar. Tu trabajo NO es validarme la idea: es intentar
tumbarla con datos y decirme qué queda en pie.

Presta atención especial a la §1.b: son decisiones que ya he tomado y a las tres
tensiones internas que el brief señala en ellas. Si encuentras evidencia fuerte
contra alguna, quiero oírla.

Reglas: busca en la web de verdad (nada de responder de memoria), cita cada dato con
URL y fecha, marca lo no verificado, y cada hipótesis de posicionamiento va con su
contraargumento más fuerte. Si la conclusión es que el hueco no existe, dímelo.

Entrega docs/INVESTIGACION-MERCADO.md con la estructura de la §4 del brief. No toques
ningún otro fichero del repo.

Antes de empezar, dime en 5 líneas cómo vas a estructurar la búsqueda y avísame si
algo del brief te parece mal planteado.
```

**Notas de ejecución para ese chat:**

- Es un trabajo largo. Conviene hacerlo por bloques (1-2, luego 3-5, luego 6-9) y revisar
  entre medias, en vez de pedir los nueve de una tacada.
- Si se quiere paralelizar de verdad, decirle explícitamente *"usa un workflow"* o
  *"lanza agentes en paralelo"*, uno por segmento del Bloque 1. Sin pedirlo, no lo hará.
- Si el chat empieza a elogiar la idea, cortarle y recordarle la regla 3.

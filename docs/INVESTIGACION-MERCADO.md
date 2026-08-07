# Investigación de mercado — Audio Reactive

> **Estado: en curso.** Bloques 1-3 y parte del 6 hechos. Encargo en
> `BRIEF-INVESTIGACION-MERCADO.md`. Fecha de las consultas: **2026-07-27**.
> Etiquetas: `[V]` verificado con fuente · `[I]` inferido · `[?]` no verificado.

---

## Bloque 1 — Mapa del mercado

El error de partida era pensar en un solo mercado. Hay **cinco** que se tocan poco entre sí, y
Audio Reactive cae en el tercero.

### A · Pro / gira / instalación

| Herramienta | Precio `[V]` | Notas |
|---|---|---|
| TouchDesigner | Gratis no-comercial (**limitado a 1280×1280**) · $600 comercial · $300 educativa | Nodos. El techo técnico y la referencia de "difícil". |
| Resolume | Avenue **€299** · Arena **€799** (upgrade €500) | Estándar de club/gira. Mismo motor; Arena añade mapping, DMX, timecode, SDI. |
| Notch, Millumin, Smode, disguise | `[?]` gama alta | No investigados a fondo: fuera del alcance realista. |

Fuentes: [Derivative](https://derivative.ca/UserGuide/TouchDesigner_Products) ·
[VJ Academy](https://vjacademy.info/learn/resolume-arena-vs-avenue) ·
[Resolume](https://resolume.com/software/avenue-arena)

### B · Prosumer / VJ accesible

| Herramienta | Precio `[V]` | Lo que importa |
|---|---|---|
| **Synesthesia** | Trial gratis con marca de agua · **$199** Standard · **$399** Pro | 100+ escenas, shaders sin programar, MIDI mapeable. Pro añade Syphon/Spout/**NDI** y OSC. Importa desde Shadertoy/ISF. Mac y Windows. Licencia perpetua. |
| Magic Music Visuals | ~$45 perpetua `[?]` (fuentes contradictorias: también aparece $9,99/mes) | Interfaz modular. Ediciones Studio (vídeo musical) y Performer (VJ). Web con 403 al bot: **pendiente de verificar precio real**. |
| HeavyM | `[?]` | Plug-and-play, mapping + efectos audio-reactivos. |

**Hallazgo central del bloque:** [Synesthesia **no tiene export de vídeo**](https://app.synesthesia.live/docs/faq/video.html).
La documentación oficial te manda a **Syphon Recorder (Mac)** o a grabar un stream **Spout con
OBS (Windows)**. Pagas $199 y para sacar un fichero grabas la pantalla. `[V]`

Fuentes: [Synesthesia pricing](https://synesthesia.live/pricing) ·
[Synesthesia FAQ vídeo](https://app.synesthesia.live/docs/faq/video.html)

### C · Vídeo exportado — **donde vive Audio Reactive**

Es el segmento más poblado y el más gratuito. Casi todo es **visualizador**, no editor.

| Herramienta | Precio `[V]` | Qué es | Techo |
|---|---|---|---|
| **Vizzy.io** | Gratis, sin marca de agua, sin registro | Navegador. Capas, filtros (glitch, VHS, fisheye), 40+ puntos de partida | 1440p, H.264 en cliente |
| **Audioframe** | Gratis | Navegador. 7 estilos (barras, círculo, onda, espiral, partículas…) | **4K con canal alfa**, WebM/MP4, 60 fps |
| **VVavy** | Gratis | Navegador. 150+ escenas, **micro + audio de sistema + MIDI**, integración OBS | 9:16 y 16:9 |
| **WaveForge** | Gratis | Navegador, 9 modos, detección de beat | 4K sin marca de agua |
| **Wav2Bar** | Gratis, **MPL-2.0** (antes GPL-3) | **Escritorio** (Tauri + SvelteKit + Rust + FFmpeg). Objetos: visualizadores, texto, cronómetro, imágenes, partículas, fondos. Guarda proyecto con assets | MP4, resolución y fps a elegir |
| ZGameEditor Visualizer | Gratis **dentro de FL Studio** | Plugin en el máster; shaders propios | Render a vídeo desde el DAW |
| Specterr | Gratis 1 vídeo/día 720p · €11,99–15,99 por export · €16,51–49/mes | SaaS de plantillas | 1080p+ |
| Renderforest, Headliner, Kapwing | `[?]` | SaaS de plantillas | — |

Fuentes: [Vizzy](https://vizzy.io/) · [SaaSHub Vizzy](https://www.saashub.com/vizzy-io) ·
[Audioframe](https://www.audioframe.app/) · [VVavy](https://vvavy.io/) ·
[Wav2Bar](https://github.com/picorims/wav2bar-reborn) ·
[web Wav2Bar](https://picorims.github.io/wav2bar-website/) ·
[ZGE Visualizer](https://www.image-line.com/fl-studio-news/render-videos-from-fl-studio) ·
[Specterr](https://www.toolworthy.ai/tool/specterr-music-visualizer)

### D · Creative coders / nodos / open source

| Herramienta | Licencia `[V]` | Notas |
|---|---|---|
| **cables.gl** | **MIT**, gratis | Nodos. Navegador **y standalone Mac/Win/Linux**. "Una de las formas más fáciles de visualizar audio". |
| **TiXL** (antes Tooll3) | **MIT**, gratis | Motion graphics realtime. **5.000 estrellas, 9.161 commits**. Nodos + keyframes, MIDI/OSC/Spout, exporta ejecutables. Windows `[I]`. |
| Hydra | Open source, gratis | Live coding en navegador. Objeto `a` con FFT integrado. Comunidad internacional. |
| p5.js, openFrameworks, vvvv, Max/Jitter, Vuo, KodeLife | Varios | Código o nodos. |

Fuentes: [CDM sobre cables](https://cdm.link/cables-gl-open-offline/) ·
[TiXL](https://github.com/tixl3d/tixl) · [Hydra](https://github.com/hydra-synth/hydra)

### E · Ecosistemas de presets y consumo

- **projectM / MilkDrop / Butterchurn** — **130.000+ presets** en el MegaPack (4 GB), 4.000+ en la
  colección clásica. Núcleo bajo **LGPL-2.1**. Butterchurn es la implementación WebGL2 en
  JavaScript, instalable por npm. `[V]`
- **ISF (Interactive Shader Format)** — especificación abierta de VIDVOX para generadores y
  filtros GLSL portables entre programas. La colección oficial son **poco más de 200** shaders,
  no miles. `[V]`

Fuentes: [projectM](https://github.com/projectM-visualizer/projectm) ·
[Butterchurn](https://github.com/jberg/butterchurn) · [ISF-Files](https://github.com/Vidvox/ISF-Files) ·
[ISF spec](https://vidvox.github.io/isf/)

### F · IA generativa

Neural Frames ($19–99/mes, agrega Kling/Seedance/Runway con reactividad al audio encima,
timeline tipo DAW, stems reales) · Kaiber (desde $29/mes). `[V]`
Fuente: [Neural Frames](https://www.neuralframes.com/pricing) ·
[comparativa Cybernews](https://cybernews.com/ai-tools/ai-music-video-generator/)

---

## Bloque 2 — Fichas de los que de verdad importan

### Wav2Bar — el que más se le parece por fuera, el que menos por dentro

- **Qué es**: creador de visualizaciones de audio para "la industria del audio y la música".
  Objetos: visualizadores de espectro, texto, cronómetros, imágenes (usables como rectángulos y
  elipses), flujos de partículas y fondos. `[V]`
- **No es un compositor de efectos GPU.** No hay cadena de filtros encadenables sobre material
  propio; hay objetos con parámetros. La reactividad es del objeto visualizador. `[I, con base
  en la lista oficial de objetos y en los topics del repo: `audio-spectrum-visualizer`,
  `audio-visualizer-creator`]
- **Estado**: v0.3.4 **beta**. Reescritura completa en curso (`wav2bar-reborn`), "usable pero en
  desarrollo temprano". El autor avisa: *"este proyecto es un side project y se ofrece tal cual,
  sin garantía de mantenimiento a largo plazo"* y *"tu trabajo está sujeto a bugs, haz copias"*. `[V]`
- **Tracción**: **58 estrellas** en el repo original. Es un proyecto pequeño. `[V]`
- **Stack**: Tauri + SvelteKit + **Rust + FFmpeg**. Licencia MPL-2.0. `[V]`
- **Veredicto**: la intuición de Hugo se confirma — **mismo formato, otro producto**. Compite en
  el segmento C con barras y texto, no en composición. **Pero su stack es el mapa del camino
  que Audio Reactive tiene por delante**: Tauri para el escritorio y **FFmpeg en el lado nativo
  para codificar**, no en el webview. Eso importa mucho (ver Bloque 6).

### Synesthesia — el hueco que deja abierto

- $199 / $399. Escenas de shaders de gran calidad visual sin escribir código. Mac + Windows.
  MIDI, y en Pro Syphon/Spout/NDI y OSC. Importa de Shadertoy e ISF. `[V]`
- **No exporta vídeo.** Es su límite estructural: nació como instrumento de directo. `[V]`
- **Implicación**: el par *"calidad visual de VJ"* + *"render offline a fichero decente"* **no lo
  cubre hoy ningún producto accesible**. Arriba (Resolume/TouchDesigner) sí, pagando y aprendiendo.

### cables.gl y TiXL — los open source serios

- cables: **MIT**, gratis para siempre, "lo que hagas es tuyo", navegador + standalone para las
  tres plataformas. `[V]`
- TiXL: **MIT**, 5.000 estrellas, 9.161 commits, keyframes + nodos + MIDI/OSC/Spout. `[V]`
- **Ambos son node-based.** Es exactamente el paradigma que expulsó a Hugo, y es la razón por la
  que su existencia no anula el proyecto: **son la competencia en potencia, no en accesibilidad.**
- **Aviso**: son la referencia de "hasta dónde llega un open source de este nicho". TiXL con
  5.000 estrellas marca el techo realista de tracción para algo así.

### Vizzy.io — el rival directo del segmento C

- Gratis, sin registro, sin marca de agua, navegador, capas, filtros con FX por capa,
  codificación H.264 en cliente, hasta 1440p, MP4 en menos de 30 s. Sube tu propio audio y
  admite material propio junto a una biblioteca de stock. `[V]`
- Reseñas: *"el único visualizador gratis legítimo"*, y a la vez *"tiene una curva de
  aprendizaje"*. Límite reportado: **1080p** en algunas fuentes frente a 1440p en otras `[?]`.
- **Implicación incómoda**: la parte de "navegador + capas + export MP4 sin coste" **ya está
  resuelta y gratis**. Audio Reactive no puede diferenciarse por ahí.

---

## Bloque 3 — Contraste con Audio Reactive

### Lo que la investigación **derriba** del plan

| Hipótesis previa | Realidad `[V]` |
|---|---|
| "Export con alfa es un hueco" | **Audioframe lo da gratis en 4K** (WebM/MP4, 60 fps) |
| "Navegador + capas + MP4 es diferencial" | **Vizzy.io ya lo hace, gratis y sin registro** |
| "Importar MilkDrop/ISF regala miles de presets" | MilkDrop sí (130k), **ISF solo ~200**. Y MilkDrop es LGPL-2.1: hay que respetarlo |
| "El hueco es la accesibilidad" | Ocupado por arriba (Synesthesia, Magic) y por abajo (Vizzy, Specterr). **No basta como propuesta** |

### Lo que la investigación **sostiene**

1. **Nadie combina profundidad de composición sobre material propio con export offline.** Lo
   gratuito son visualizadores de barras/escenas cerradas; lo profundo es nodos o código; lo de
   calidad visual (Synesthesia) no exporta. `[I, sólido]`
2. **La franja intermedia existe y está vacía**: entre el visualizador de plantilla y el grafo de
   nodos. Es donde cae la apuesta de Hugo.
3. **El diferencial no es "fácil", es "tus imágenes, movidas por tu música, con control real"**.

### Deuda de paridad — tickets de entrada del segmento C `[V]`

| Capacidad | Quién la tiene ya | Audio Reactive |
|---|---|---|
| Export sin marca de agua | Vizzy, Audioframe, VVavy, WaveForge, Wav2Bar | ✅ |
| 4K | Audioframe, WaveForge | ⬜ (2000×2000 máx.) |
| **Canal alfa** | **Audioframe** | ⬜ |
| Secuencia de imágenes | — `[?]` | ⬜ |
| Entrada de micro / audio de sistema | **VVavy** | ⬜ |
| MIDI | VVavy, Synesthesia, TiXL | ⬜ |
| Multiplataforma real | Wav2Bar, cables, Synesthesia | ⬜ (Chrome-only) |

---

## Bloque 6 (parcial) — Viabilidad técnica

### El riesgo grande del plan Tauri `[V]` — y su solución

Tauri **no empaqueta Chromium**: usa el webview del sistema — **WKWebView en macOS**, WebView2
(Chromium) en Windows. Audio Reactive depende hoy de APIs Chrome-only:
`VideoEncoder`/WebCodecs para el render offline y `preference: 'webgl'` en Pixi.

- **WebCodecs completo en Safari solo desde la 26.0** (macOS/iOS). De la 16.4 a la 18.7 hubo
  implementación **parcial, solo las interfaces de vídeo**. `[V]`
- Consecuencia: empaquetar con Tauri **rompería o degradaría el export en Macs con sistema
  anterior**, sin avisar. Y la guía general es explícita: *si tu UI depende de APIs recientes
  solo-Chromium o de canvas/WebGL pesado, necesitas pruebas reales en todas las plataformas
  antes de elegir Tauri*. `[V]`
- **La salida es la que ya tomó Wav2Bar**: codificar **fuera del webview**, en Rust/FFmpeg del
  lado nativo. Eso además desbloquea de golpe ProRes, secuencia PNG, alfa, más códecs y quita
  el techo de `mediabunny`. **Es una decisión de arquitectura que conviene tomar antes de la
  Fase 2.6, no después.**

Fuentes: [WebKit Safari 26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) ·
[WebCodecs browser support](https://www.testmuai.com/learning-hub/webcodecs-browser-support/) ·
[Tauri vs Electron](https://www.pkgpulse.com/guides/electron-vs-tauri-2026)

### Coste real de distribuir en Mac y Windows `[V]`

- **Apple Developer Program: $99/año.** Sin él no se puede notarizar; la notarización en sí es
  gratis.
- **Windows: certificado EV desde ~$400**, y desde junio de 2023 obliga a token hardware/HSM.
  Sin él, el instalador sale con avisos de seguridad.
- Total de partida: **~$500 el primer año, ~$100–200/año después** `[I]`, más el tiempo de montar
  la firma en CI.

Fuentes: [Tauri macOS signing](https://v2.tauri.app/distribute/sign/macos/) ·
[KeyQ sobre firma y notarización](https://www.keyq.cloud/blog/code-signing-and-notarization-for-macos-desktop-apps/)

### Micro y DAW (Ableton / FL): mucho más barato de lo que parece `[V]`

El problema del enrutado **ya está resuelto por el ecosistema, no por la app**:

- macOS: **BlackHole** o Loopback. Windows: **VB-Cable**. O una salida física del interfaz
  conectada a una entrada. Es el procedimiento estándar y documentado por [la propia Ableton](https://help.ableton.com/hc/en-us/articles/360010526359-How-to-route-audio-between-applications).
- El tempo se sincroniza con **Ableton Link**, que "la mayoría de estas apps hablan de forma
  nativa".

**Implicación:** para que Audio Reactive acepte micro, línea, un instrumento o la salida de
Ableton/FL, basta con **elegir dispositivo de entrada y analizarlo en tiempo real**
(`getUserMedia` + el analizador que ya existe). No hace falta VST, ni ReWire, ni driver propio.
Es **una fracción del coste** de "hacer una app de directo", y desbloquea buena parte del valor
percibido. Ableton Link ya sería un paso más — trabajo real, pero acotado.

### El coste oculto: la biblioteca de presets

- MilkDrop regala 130.000 presets; ISF, ~200 de calidad. Reconstruir desde cero una biblioteca
  propia que aguante la comparación es **la partida de trabajo más grande y menos visible** del
  proyecto, y hoy no está en `ROADMAP.md`. `[I]`
- Existe una **economía real de presets y loops** en Gumroad alrededor de TouchDesigner,
  Resolume y VDMX. `[V]` Señal de que la biblioteca es producto, no adorno.

---

## Bloque 4 (parcial) — La tesis a juicio

- **La queja es real y está documentada**: TouchDesigner "una de las piezas de software más
  difíciles", curva muy pronunciada, *"totalmente basado en nodos, se siente como programar
  backend"*, y los vídeos de YouTube "no ofrecían un camino de aprendizaje coherente". `[V]`
  Fuente: [Olivia Ema, *My Journey with TouchDesigner*](https://oliviaema.substack.com/p/navigating-audio-reactive-visuals)
- **Pero la queja ya tiene respuestas comerciales** (Synesthesia, Magic, HeavyM se venden
  literalmente como "sin programar"). Que la queja exista no prueba que el hueco exista.
- **Lo que sí parece no tener respuesta**: quien quiere *sus propios materiales* con *control
  fino* y *un fichero de salida bueno*, hoy sube a Resolume/TouchDesigner o baja a un
  visualizador de barras. No hay escalón intermedio.

### Tamaño y demanda `[?] — con reservas`

- **r/vjing: 43.000 miembros, +11.000 al año (+32%)**. Temas dominantes: visuales, técnicas de
  VJ, loops, música, TouchDesigner. `[V]`
  Fuente: [GummySearch r/vjing](https://gummysearch.com/r/vjing/)
- Informes de mercado dan cifras muy dispares para "music visualizer" (0,27 B$ en 2026 vs
  210 M$ en la misma fecha, CAGR 27-31%). **Son informes de baja calidad y no deben usarse para
  decidir nada**; se anotan solo para dejar constancia de que no hay una cifra fiable. `[?]`

---

---

## Bloque 5 — Tres posicionamientos posibles, cada uno con su contra

### H1 · El compositor audio-reactivo — **recomendado**

> *"Tus imágenes y tus vídeos, movidos por tu música, con control real y sin programar."*

Capas y grupos, efectos encadenables sobre material propio, y una **matriz de modulación
legible**: ver qué señal mueve qué parámetro, con qué curva y con qué retardo. Export offline de
calidad profesional.

- **A quién sirve**: diseñadores y creadores visuales que ya tienen material y quieren que se
  mueva con la música sin montar un grafo de nodos.
- **Contra quién golpea**: contra Resolume y TouchDesigner por precio y curva; contra Vizzy y
  Specterr por profundidad.
- **Qué hay que construir**: es literalmente la Fase 1 del `ROADMAP.md` (registro de efectos,
  multi-parámetro, transform de capa, capa de moduladores) más el export nativo.
- **Por qué podría estar equivocado**: es **más difícil de vender** que "sube tu MP3 y descarga
  un vídeo". Exige que el usuario traiga material y tenga criterio; si no lo tiene, el resultado
  es peor que el de una plantilla de Specterr. Y el público de diseñadores que quiere control
  fino es **más pequeño** que el de músicos que quieren un vídeo rápido.

### H2 · El Synesthesia que sí exporta

> *"Escenas generativas de calidad, y un fichero de vídeo de verdad al final."*

- **El hueco es real y está documentado**: Synesthesia cuesta $199 y no exporta vídeo. `[V]`
- **Por qué podría estar equivocado**: compites en **biblioteca de escenas**, que es su ventaja
  acumulada durante años y justo la partida que Hugo ha decidido posponer ("el motor primero").
  El usuario juzga estas herramientas por la primera captura de pantalla, no por la arquitectura.
  Entrar aquí sin biblioteca es entrar perdiendo.

### H3 · El instrumento visual (micro, línea, Ableton/FL)

- **Barato de construir** (ver Bloque 6) y suena muy bien en una demo.
- **Por qué podría estar equivocado**: la ventaja es **efímera** — VVavy ya ofrece micro, audio de
  sistema y MIDI gratis en el navegador. Y el mercado que de verdad paga por directo exige lo
  que Hugo ha aparcado: Syphon/Spout/NDI, fiabilidad de escenario, segunda salida.

### Síntesis

**H1 como núcleo. H2 como capa fina** — media docena de escenas generativas buenas que sirvan de
punto de partida a quien no traiga material. **H3 como fuente de modulación más adelante**, no
como producto.

---

## Bloque 7 — Sostenibilidad y licencia

### Donaciones: los números reales `[V]`

Hugo ha elegido **donaciones y patrocinio**. Conviene saber lo que eso significa:

- **Krita** — proyecto con más de una década, cuatro desarrolladores a tiempo completo y una
  fundación detrás — se sostiene con **~2.623 $/mes de 233 patrocinadores**, más subvenciones
  puntuales (50.000 $ de FLOSS/fund en 2025, 25.000 $ de Epic MegaGrant en 2019).
- Su fundador estuvo años trabajando **tres días por semana** en Krita y tres en otro empleo
  porque *"Krita todavía no da lo suficiente para pagar su hipoteca"*.
- **GitHub Sponsors**: 100 M$ repartidos desde 2019 entre **más de 70.000** maintainers. **Menos
  del 12 % de los desarrolladores open source ingresa algo**. Quienes llegan a 1.000 $/mes
  suelen combinar Sponsors con **al menos otra fuente**.

**Conclusión honesta:** las donaciones no son un modelo de ingresos, son un modelo de
**supervivencia del proyecto**. Encaja perfectamente con el objetivo declarado ("no busco vivir
de esto") y es incompatible con cualquier expectativa distinta.

Fuentes: [Krita Development Fund](https://krita.org/en/posts/2021/join-the-new-development-fund/) ·
[Funding Krita](https://krita.org/en/posts/2016/funding-kritas-development/) ·
[GitHub Sponsors 100M](https://github.blog/open-source/maintainers/100-million-for-open-source-a-milestone-built-by-the-community/) ·
[Help Net Security](https://www.helpnetsecurity.com/2026/07/21/open-source-github-sponsors-100-million/)

### Licencia: **GPL-3.0**, no AGPL `[V]`

La cláusula que distingue a la AGPL **solo se activa cuando el usuario interactúa con el
software a través de una red**. En una app de escritorio no se dispara nunca: la AGPL no añade
protección, solo fricción y dudas.

- **Si Audio Reactive sigue siendo también una web pública** que la gente usa sin descargar,
  entonces la AGPL sí importa: sin ella, cualquiera puede coger el código, montar su versión
  alojada y no devolver nada. **Esta es la única pregunta que decide entre las dos.**
- Aviso sobre "código abierto, binario de pago": la GPL **permite cobrar** por los binarios, pero
  **no impide** que otros los redistribuyan gratis. Ese modelo solo funciona cuando el valor está
  en la comodidad (instalador firmado, actualizaciones, tienda). No es un candado.

Fuentes: [FOSSA sobre AGPL](https://fossa.com/blog/open-source-software-licenses-101-agpl-license/) ·
[Wikipedia AGPL](https://en.wikipedia.org/wiki/GNU_Affero_General_Public_License)

### Coste anual de existir como app de escritorio `[V]`

| Concepto | Coste |
|---|---|
| Apple Developer Program (necesario para notarizar) | **99 $/año** |
| Certificado EV de Windows (evita los avisos) + token HSM | **desde ~400 $** |
| Notarización de Apple | Gratis |

---

## Bloque 8 — Pre-mortem: es 2029 y el proyecto murió

Ordenado por probabilidad. Cada causa con su **señal temprana** y su **contramedida barata**.

| # | Por qué murió | Señal temprana | Contramedida |
|---|---|---|---|
| 1 | **El refactor de la Fase 1 no terminó nunca.** La arquitectura se convirtió en el proyecto | Pasan 3 meses y añadir un efecto sigue costando 4 archivos | Cerrar 1.1 con un efecto nuevo de prueba y una fecha. Si no cabe en un archivo, no está hecho |
| 2 | **La app se veía vacía.** Motor excelente, nada que enseñar | Todas las demos usan el mismo material | Diez escenas "de portada" forman parte de la definición de terminado, no son un extra |
| 3 | **Se fue el tiempo en empaquetar y firmar** | Semanas sin tocar el motor | Retrasar Tauri hasta tener algo que merezca instalarse. Al principio, zip sin firmar con instrucciones |
| 4 | **Acabó siendo uno más del montón gratuito** | No sabes decir en una frase por qué no es Vizzy | Escribir la frase antes que el código y comprobarla con gente real |
| 5 | **Un competidor con equipo lo hizo igual.** Synesthesia añadió export | Su changelog | La ventaja tiene que ser arquitectura (composición sobre material propio), no una casilla que se rellena en una release |
| 6 | **La IA se comió el segmento** | Neural Frames añade capas y control fino | Lo que la IA no da: control determinista, repetible, y que el material sea tuyo |
| 7 | **El webview del sistema mató el escritorio** | El export falla en un Mac que no es el tuyo | Encoder nativo — ya decidido |
| 8 | **Quemarse.** +80 h/mes durante meses sin nadie mirando | Dejas de usar tu propia app | Usarla en trabajo real todos los meses y publicar los resultados aunque el software no esté listo |

---

## Bloque 9 — Horizonte

### 0-6 meses · *"que la herramienta deje de estorbar"*

Fase 1 completa (1.1 registro de efectos, 1.2 multi-parámetro, 1.3 transform de capa, 1.4 capa de
moduladores) + **abstracción del encoder** + 2.1 calidad de previsualización.

**Hitos falsables:**
- Añadir un efecto nuevo cuesta **un archivo y menos de una hora**.
- Hugo **publica al menos una pieza real** hecha íntegramente con la app.

### 6-18 meses · *"que sea mejor que la alternativa"*

Fase 2 de calidad (FFT 4096 y bandas logarítmicas, auto-gain por LUFS, offset de latencia,
spectral flux y BPM, análisis en worker) + **export nativo** (secuencia PNG, alfa, ProRes, más
códecs) + 10-15 escenas generativas + empaquetado Tauri para Mac y Windows.

**Hito falsable:** **tres personas que no son Hugo terminan una pieza sin ayuda** y la publican.
Si eso no ocurre, el problema no es de features.

### 18-36 meses · *"que exista sin ti"*

Entrada de audio en vivo (micro, línea, Ableton/FL) como fuente de modulación · keyframes y
timeline real · presets como archivos compartibles · decisión sobre comunidad y donaciones.

**Hito falsable:** alguien que no conoces publica un preset o una pieza y la comparte.
Referencia de techo: **TiXL, con 9.161 commits, tiene 5.000 estrellas**. `[V]`

---

## Plan de ataque — los próximos 3 meses

Ordenado con las decisiones que Hugo ya ha tomado: *encoder adelantado*, *motor primero*,
*entrada en vivo después del refactor*.

1. **Escribir la frase.** Una línea que explique por qué esto no es Vizzy ni TouchDesigner.
   Todo lo demás se juzga contra ella. *(1 día, y vuelve a tocarse cada mes)*
2. **Abstraer la salida de fotogramas antes de tocar la Fase 1.** Que `exporter.ts` deje de
   hablar con `mediabunny` directamente y hable con una interfaz `FrameSink`. Hoy hay una
   implementación WebCodecs; mañana hay otra en Rust/FFmpeg y **no se reescribe el export**.
   Es barato ahora y carísimo después. *(pocos días)*
3. **Fase 1.1 → 1.4** tal como está en `ROADMAP.md`. Es el cuello de botella de todo. Y es el
   momento de pasar el código a inglés, como el propio roadmap señala.
4. **2.1 Calidad de previsualización (25/50/100 %) + HUD de fps.** Barato, se nota a diario,
   y es lo que hace que la app aguante capas de verdad.
5. **Al cerrar la Fase 1: seis escenas de portada.** No quince. Seis buenas, para comprobar que
   el sistema de efectos multi-parámetro da resultados que uno enseñaría.

**Lo que NO hay que hacer en estos tres meses:** empaquetar con Tauri, comprar certificados,
escribir LICENSE/CONTRIBUTING, ni añadir entrada de micro. Todo eso es correcto y todo eso es
posterior.

---

## Lo que no he podido verificar

- **Reddit es inaccesible al agente** (bloqueo de user-agent). La evidencia de demanda viene de
  agregadores (GummySearch) y blogs, no de hilos leídos directamente. Es la mayor debilidad de
  esta investigación: **no hay voz de usuario de primera mano**.
- **Magic Music Visuals**: la web devuelve 403 al bot. El precio de **45 $ perpetuos, Mac y
  Windows, propietario** viene de AlternativeTo, no de la fuente oficial. `[?]`
- Cifras de tamaño de mercado: los informes disponibles se contradicen entre sí en un orden de
  magnitud. **No usar para decidir nada.**
- No se han investigado a fondo Notch, Millumin, Smode ni disguise (gama alta, fuera de alcance).
- No hay datos de uso real de Vizzy, Audioframe ni VVavy (ni tráfico ni usuarios activos).

## Decisiones que solo puede tomar Hugo

1. **¿Sigue habiendo versión web pública?** Es lo único que decide entre GPL-3 (escritorio) y
   AGPL (si hay web que otros podrían clonar y alojar).
2. **¿Cuántas escenas son "suficientes" para enseñar la app?** De ahí sale si la biblioteca es
   un mes de trabajo o seis.
3. **La frase del punto 1 del plan de ataque.** Nadie la puede escribir por él.

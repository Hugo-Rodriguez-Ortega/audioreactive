# Investigación de mercado — Audio Reactive

> **Estado: en curso.** Bloques 1-3 y parte del 6 hechos. Encargo en
> `BRIEF-INVESTIGACION-MERCADO.md`. Fecha de las consultas: **2026-07-27**.
> Etiquetas: `[V]` verificado con fuente · `[I]` inferido · `[?]` no verificado.
>
> **Revisión del 2026-09-06 — leer el Bloque 10 antes que nada.** Aparece un competidor,
> **Ladybug**, que ocupa exactamente el hueco que los Bloques 3 y 5 daban por vacío. Las
> conclusiones de esos dos bloques quedan corregidas; se dejan escritas tal cual estaban, con
> el aviso al lado, porque la equivocación forma parte del recorrido y se cuenta en la memoria.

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
   > ⚠️ **CORREGIDO el 2026-09-06.** Falso. **Ladybug** lo combina: navegador, capas, keyframes,
   > timeline, efectos sobre material propio, cualquier control atado al audio, y export 4K con
   > alfa y secuencia PNG por 12 $/mes. Ver Bloque 10.
2. **La franja intermedia existe y está vacía**: entre el visualizador de plantilla y el grafo de
   nodos. Es donde cae la apuesta de Hugo.
   > ⚠️ **CORREGIDO el 2026-09-06.** La franja existe, pero **ya no está vacía**. Está ocupada
   > por Ladybug y, con el mismo discurso, por Sketch Tools. Ver Bloque 10.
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

> ⚠️ **REVISADO el 2026-09-06.** H1 sigue siendo el posicionamiento correcto, pero **ya no es
> terreno libre**: la frase de abajo describe a Ladybug con la misma exactitud que a Audio
> Reactive. Lo que cambia no es la apuesta, es que ahora hay que ganarla contra alguien.
> Ver Bloque 10.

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

---

## Bloque 10 — Revisión de competidores (2026-09-06)

> Origen: siete notas de Hugo en Notion ("Ideas rápidas", 6 de septiembre) más los cinco enlaces
> que llevaban desde el 16 de agosto en la página **Competidores | Directos** sin analizar.
> Fecha de las consultas: **2026-09-06**. Mismas etiquetas: `[V]` `[I]` `[?]`.

### El criterio, por fin escrito

Hasta ahora "directo" e "indirecto" eran una intuición. Queda fijado así — es directo solo quien
cumple **los tres** filtros:

1. **Mismo trabajo** — el usuario trae su material (fotos, vídeos) y sale movido por su música,
   con fichero de salida.
2. **Misma puerta de entrada** — capas y parámetros. **No** nodos, **no** programar.
3. **Misma fricción** — gratis o barato, y accesible hoy.

Falla el 2 → *frontera nodal*: puede ser mucho más potente y aun así no quitar usuarios, porque
es justo el paradigma que expulsó a Hugo del mercado. Falla el 1 o el 3 → indirecto.

La base de datos con las fichas vive en Notion:
`UDIT / Asignaturas / Trabajo Fin de Grado / TFG / Branding / Competidores / Competidores directos`.

### 10.1 · Ladybug — el hallazgo que cambia el documento `[V]`

[theladybug.app](https://theladybug.app/) · [studio](https://app.theladybug.app/home/) ·
[pricing](https://theladybug.app/pricing/)

| | |
|---|---|
| Qué es | "Live studio for designers and animators": vídeo, imagen fija y webcam → efectos, animación, composición por capas, motion tracking, export listo para producción |
| Dónde | **Navegador**, optimizado para Chrome. **Local-only**: *"nothing uploads · your media never leaves this computer"* |
| Cómo se maneja | Capas (medios + efectos + máscaras), **keyframes sobre timeline real**, parámetros. Sin nodos |
| Efectos | ASCII, halftone, dither, glass, glitch, contour mapping, kinetic trace, glyph matrices, depth map y un **3D Lab** para montar escenas con tipografía, formas o modelos importados |
| Audio | *"Every part of the visual can answer to the music"* — cualquier control es bindable a la señal; *"the look moves with the kick, snare, bass, or highs"* |
| Precio | Gratis: **720p ilimitado y sin marca de agua**, con todos los efectos y controles. Pro **12 $/mes** |
| Export Pro | HD y **4K**, **SVG**, **secuencia PNG**, **vídeo transparente**, presets guardados con sincronización |

**Lo que esto derriba.** El Bloque 3 afirmaba que *"nadie combina profundidad de composición
sobre material propio con export offline"* y que *"la franja intermedia existe y está vacía"*.
Las dos frases son falsas desde hoy. Ladybug **es H1 construido, en producción y monetizado**, y
además con las tres cosas que la "deuda de paridad" del Bloque 3 marcaba como pendientes en
Audio Reactive: 4K, canal alfa y secuencia de imágenes.

**Lo que no derriba.** Tres diferencias reales, y conviene no inflarlas:

- **Licencia y techo.** Ladybug es propietaria y freemium: gratis significa 720p y dos exports
  Pro al mes. Audio Reactive es copyleft, sin techo, y el que se lo descarga se lo queda. Es la
  diferencia más sólida porque no es una casilla que Ladybug pueda rellenar en una release —
  tendría que cambiar de modelo de negocio.
- **Escritorio y encoder nativo.** Ladybug vive en el navegador. El plan de Audio Reactive
  (Tauri + Rust/FFmpeg, Bloque 6) desbloquea ProRes y control del contenedor, que es lo que pide
  quien monta la pieza en After Effects o Resolve — el "export versátil" que Hugo fijó como
  decisión de producto el 2026-07-27.
- **Profundidad de modulación.** "Bind any control to the signal" no es lo mismo que una matriz
  de modulación legible con curvas, retardo y moduladores encadenables (LFO con deriva, BPM),
  que es lo que Audio Reactive ya tiene construido en las fases 1 y 2. **Pero esto es `[?]`**:
  no se ha probado Ladybug de primera mano y la web no lo detalla.

**Acción, y es la única urgente de este bloque:** usar Ladybug de verdad, una tarde, con material
propio, y volver aquí a escribir qué hace mejor y qué no hace. Sin eso, la tercera diferencia es
una suposición, y las otras dos no bastan para "escribir la frase" del plan de ataque.

**Señales de pre-mortem activadas:** la **#4** ("acabó siendo uno más del montón gratuito" —
señal temprana: *no sabes decir en una frase por qué no es Vizzy*; ahora tampoco por qué no es
Ladybug) y la **#5** ("un competidor con equipo lo hizo igual").

### 10.2 · Sketch Tools — el mismo discurso, palabra por palabra `[?]`

[sketchdesign.club](https://sketchdesign.club/) · [tools.sketchdesign.club](https://tools.sketchdesign.club/) ·
[Ko-fi](https://ko-fi.com/sketchdesign)

Estudio de diseño que publica herramientas online. Su producto se anuncia como *"design motion
and audio-reactive visuals right in your browser"* y se define como *"the design tool for audio
lovers"*. Mismo trabajo, mismo sitio, mismo público, mismo canal (Instagram) y aparentemente el
mismo modelo de sostenibilidad que Hugo tiene en mente, con Ko-fi en vez de donaciones.

La web es una SPA que no devuelve contenido a un lector automático: **catálogo, límites de
export y precio están sin verificar**. Es la segunda verificación pendiente, después de Ladybug.

### 10.3 · Infinite — el techo de lo que hace un autor solo `[V]`

[n1m21n.github.io/Infinite](https://n1m21n.github.io/Infinite/) ·
[github.com/n1m21n/Infinite](https://github.com/n1m21n/Infinite)

Workstation audiovisual **nodal** de escritorio (macOS y Windows). C++ y Objective-C++, OpenGL
3.2 Core, CoreAudio/WASAPI, CMake. 140-160 nodos entre vídeo, efectos, 3D, síntesis y MIDI.
Hospeda plugins **AU y VST3**. Síntesis wavetable, resonadores modales, granular, PaulStretch,
secuenciador de batería, slicer con detección de onsets. Render PBR (Cook-Torrance GGX + ACES +
HDRI de 32 bits), 31 modos de fusión, reacción-difusión, física de telas y cuerpos blandos,
eliminación de fondo con ML en el dispositivo. **Syphon/Spout**. Modulación cruzada universal:
cualquier parámetro de shader, transform 3D o control de sintetizador, movido por LFO, CV o
análisis de audio (FFT de 8 bandas + onsets). **Exporta H.264/MOV con audio sincronizado.**
Lenguaje embebido "Field" que compila kernels al backend que toque. **MIT** (GPLv3 si se activa
el hosting VST3). **67 estrellas, 6 forks, 647+ commits.**

**Frontera nodal, no competidor** — falla el filtro 2. Su valor es otro, y es incómodo:
es la prueba de que **un autor solo puede construir en abierto la Fase 3 entera de Audio
Reactive y más**, incluido lo que el roadmap tiene aparcado (Syphon/Spout, VST, directo). Con 67
estrellas y 647 commits, además, recalibra a la baja la referencia de tracción del Bloque 9
(TiXL, 9.161 commits → 5.000 estrellas): la mayoría de estos proyectos no llegan ni cerca.

### 10.4 · Noise Canvas — no compite, pero es el espejo del proyecto `[V]`

[github.com/robclouth/noise-canvas](https://github.com/robclouth/noise-canvas)

Diseño sonoro espectral: se pintan los efectos directamente sobre el espectrograma, *"kind of
like Photoshop but for sound"*. Electron + TypeScript + React + Zustand + Mantine, React Three
Fiber y shaders GLSL para la vista, DSP nativo con Gaborator (CQT), ffmpeg para decodificar,
Tone.js para reproducir y **Ableton Link** para el tempo. Once efectos espectrales, sistema de
modulación con macros y moduladores 2D, soporte de presión e inclinación de lápiz, historial
ramificado, separación de stems. Extensión para **Ableton Live 12** (beta) que embebe el editor
entero. **Gratis** en macOS, Windows y Linux. **AGPL-3.0.** 258 estrellas, 823 commits,
**un solo desarrollador**.

**No es competidor** — falla el filtro 1: la salida es audio, no vídeo. Se guarda porque aporta
evidencia de primera mano a tres decisiones abiertas del proyecto:

- **Licencia.** Es AGPL-3.0 en una app de escritorio, justo lo que el Bloque 7 desaconseja
  ("la cláusula de red no se dispara en escritorio"). Merece mirar por qué su autor la eligió
  igualmente antes de cerrar GPL-3.0 en Audio Reactive.
- **Tracción de un autor solo.** 258 estrellas y 823 commits, con v1.0 marcada como primera
  release "acabada". Es una referencia más realista que TiXL para calibrar expectativas.
- **Integrarse en vez de vivir aparte.** Su mejor jugada de distribución no es la app: es la
  extensión de Ableton Live 12, que mete la herramienta dentro del sitio donde ya está el
  usuario. El Bloque 6 daba por barata la entrada de audio desde el DAW; esto sugiere que la
  jugada fuerte no es *leer* el DAW sino *vivir dentro* de él. `[I]`

### 10.5 · Los que rozan y no chocan

- **Toolbox.Design** ([toolbox.isthishenry.com](https://toolbox.isthishenry.com/), de Is This
  Henry Studio) — motion design por grafo de nodos. **Frontera nodal**, falla el filtro 2. Ya
  clasificado por Hugo el 2026-08-27 y confirmado el 2026-09-06: *"muy complejo, junta After
  Effects con TouchDesigner y va por nodos, pero es muy top, súper innovador y profesional,
  aunque el diseño de interfaz no es demasiado bonito"*. Referencia de qué **no** hacer en
  complejidad de interfaz. `[V]`
- **MRKD / TOOLS INDEX** ([markdo27.github.io](https://markdo27.github.io/)) — índice de 16
  microherramientas gratis de navegador: *"EVERYTHING RUNS IN YOUR BROWSER. NO INSTALL, NO
  ACCOUNT, NO COST."* Solo dos tocan sonido (un step sequencer MIDI y un VJ Audio Visualizer con
  webcam y gestos). **Indirecto**, falla el filtro 1: son juguetes de una función, no un editor.
  Interesa el **formato de difusión**, no el producto. `[V]`
- **Greyland Audio · Visual Lab** ([greylandaudio.com](https://www.greylandaudio.com/)) —
  *"Made by Musicians"*, seis modos de visualización (Oscilloscope, Lava Lamp, Arcade,
  Interstellar, Code, Basic Colors) con *"drag and drop your own images"*. Pasa los tres filtros,
  pero son escenas cerradas parametrizadas, no composición por capas, y su público son músicos y
  productores, no diseñadores con material propio. **Directo, amenaza media.** Precio y export
  sin verificar. `[V]` / `[?]`
- **Colin Reid** ([colinreid.me](http://colinreid.me/)) — **no es un producto.** Portfolio de
  creative technologist: arte generativo, tipografía, ropa digital, visualización de datos,
  piezas web (`blobSketch`, `echoDoodle`), NFTs. Sale de la lista de competidores y pasa a
  inspiración. `[V]`

- **Throwie** (app web, vista en [este reel](https://www.instagram.com/reel/DcbnDsxueYi/)) — *corregido en §11.3: tiene mucha más variedad de la que aquí se le da* —
  aplicada a texto o imagen, genera en tiempo real patrones de garabato / hifas de hongo sobre el
  material del usuario, gratis y en el navegador. **Indirecto**, falla el filtro 1: es un
  generador de UNA textura, no un editor por capas, y no tiene nada de audio. Interesa por dos
  cosas: (1) confirma otra vez el formato de difusión que funciona en este nicho —herramienta web
  gratis, sin cuenta, resultado en diez segundos, difundida por reel—; y (2) el patrón de
  crecimiento orgánico sobre la imagen es un EFECTO que Audio Reactive no tiene y que encajaría en
  su catálogo (crecimiento modulado por el sonido), donde ellos lo venden como producto entero.
  Traído por Hugo el 2026-09-19. `[V]` / `[?]` (precio y export sin verificar)

### 10.6 · Visu.Haus cierra — y es el mejor material de toda la revisión `[V]`

[visu.haus](https://visu.haus/) anuncia su cierre:

> *"We've made the decision to phase out the current platform as we rethink what Visu.Haus could
> become."*

A partir del **10 de octubre de 2026** el acceso queda limitado y **se borran los datos de las
cuentas**; piden a los usuarios que exporten su trabajo antes.

> **Corrección del 2026-10-04.** Hugo entró en la web: no es un cierre definitivo, sino una
> reinvención. El aviso se titula *"Visu.Haus is changing"* y termina con *"We're exploring what
> might come next for Visu.Haus"*. La plataforma actual se retira y los proyectos se borran el
> 10 de octubre, pero la marca sigue. **Vuelve a ser competidor directo posible**: cuando abra la
> nueva versión, Hugo la prueba y da su análisis. Los argumentos 2 y 3 de abajo siguen en pie: a
> los usuarios les borran el trabajo igual. El 1 queda en el aire hasta ver qué relanzan.

Como competidor pasa a amenaza nula. Como argumento vale mucho más:

1. Es un competidor directo del segmento que **no ha sobrevivido**. Permite hablar de mortalidad
   de plataformas creativas pequeñas con un caso real y fechado, en vez de con los informes de
   mercado de baja calidad que el Bloque 4 desaconseja usar.
2. Es la **defensa del local-first**, que ya es la arquitectura de Audio Reactive (proyectos en
   IndexedDB, `.arproj` con los assets en el disco del usuario). A los usuarios de Visu.Haus les
   borran el trabajo con fecha; a los de Audio Reactive no puede pasarles porque su proyecto
   nunca estuvo en un servidor ajeno.
3. Es la **defensa del copyleft**: cuando el dueño apaga la luz, un producto propietario
   desaparece; uno copyleft lo puede continuar otro.

### 10.7 · Qué queda sin resolver

- **`solartap.io`** — llegado desde un reel de Instagram. La web **no responde a ninguna
  petición**. Sin clasificar. `[?]`
- **Reel de Instagram `Dc6PjWHMk6P`** — la nota llegó **sin enlace de producto** e Instagram no es
  accesible desde el agente. **Sin identificar: hace falta el nombre de la herramienta.** `[?]`
- **Ladybug de primera mano** — lo más importante de esta lista. Sin probarlo, la ventaja de
  "profundidad de modulación" es una suposición.
- **Sketch Tools de primera mano** — catálogo, límites y precio.

### 10.8 · Qué cambia en el plan

No cambia la Fase 1 ni la Fase 2: el motor sigue siendo el cuello de botella y el trabajo hecho
sigue siendo el correcto. Lo que cambia es el **punto 1 del plan de ataque** —"escribir la
frase"— que pasa de ser un ejercicio a ser el problema:

> Antes había que explicar en una línea por qué esto no es Vizzy ni TouchDesigner. Ahora hay que
> explicar por qué no es **Ladybug**, que hace lo mismo, en el mismo sitio, mejor terminado y ya.

Y añade una tarea que no estaba: **probar a los dos rivales que ocupan tu hueco** antes de
escribir esa frase. Es media jornada y es lo que separa una frase defendible de una inventada.

### 10.9 · Effect.app — el mismo motor, sin sonido *(añadido el 2026-09-26)*

[effect.app](https://effect.app) — traído por Hugo el 2026-09-22 desde «Ideas rápidas», con un
encargo doble: que quede apuntado como **revisión suya** (sacar sus propias conclusiones usándolo)
y, aparte, este análisis de si es competidor o no.

**Qué es.** Editor de efectos en tiempo real para imagen y vídeo, en el navegador (WebGL 2) y, desde
el 2026-07-21, también en escritorio. Más de 200 efectos apilables en cualquier orden (grano,
halación, glitch, VHS, térmico, dither, distorsiones…), panel de capas, **keyframes** sobre los
mandos con curvas de interpolación, y export a PNG, JPEG, MP4, WebM o secuencia de fotogramas hasta
4K (16K en el plan más caro). Se procesa todo **en local**: *"deterministic real-time WebGL and
WebCodecs pipelines, not generative AI"*. Tiene plugins para Figma y Photoshop y, desde el
2026-08-16, un servidor MCP para agentes. Primer registro del changelog: 2025-04-26; último:
2026-09-21, así que está vivo y saca cosas cada semana. `[V]`

**Modelo.** Propietario, freemium: gratis hasta 720p y 2 min de vídeo; Pro 10 $/mes (4K, sin marca
de agua, licencia comercial), Animate 18 $/mes (keyframes, 5 min), Studio 25 $/mes (lotes, 16K,
120 min, MCP). `[V]`

**Clasificación: indirecto, pero el más cercano de todos en la mitad visual.** Pasa el filtro 2
(capas y parámetros, ni nodos ni código) y roza el 3 (hay plan gratis, pero los keyframes y el 4K
son de pago). **Falla el filtro 1 por el sonido**: no hay nada audio-reactivo — ni en la web, ni en
las FAQ, ni en el changelog. Lo único de audio es que desde el 2026-06-26 el vídeo exportado
conserva la pista original. `[V]`

**Por qué importa más que un indirecto normal.**

1. **La arquitectura es la de Audio Reactive, casi pieza a pieza**: WebGL + WebCodecs, local,
   determinista, efectos apilables, keyframes, export 4K y app de escritorio. Esto confirma que la
   apuesta técnica es la correcta — y quita el argumento de «nadie hace esto en el navegador con
   calidad».
2. **La distancia entre ellos y Ladybug es una sola feature.** Si Effect.app añade modulación por
   audio, pasa a directo de amenaza alta, con 200 efectos, un año de pulido y dinero. Conviene
   vigilar su changelog.
3. **Ordena el discurso.** Frente a Effect.app, el diferencial de Audio Reactive no es el motor ni
   el catálogo: es la **modulación por sonido** (bandas, BPM, LFO, sensibilidad bipolar, stems) y el
   **copyleft**. Es otra razón para que la frase del bloque K ponga el sonido en el centro.
4. **Es referencia de interfaz** para la investigación: un editor de efectos por capas de
   consumo, pensado para diseñadores (plugins de Figma y Photoshop), que es exactamente el público
   de este proyecto.

**Cerca, a mirar en la misma tanda:** EFEKT (Picsart, móvil) sí anuncia efectos que reaccionan al
sonido para videoclips, y Mosh-Pro es un editor de glitch. Sin verificar. `[?]`

**Pendiente de Hugo:** usarlo una tarde con su material y apuntar sus conclusiones —qué le gusta de
la interfaz, qué echa en falta, si lo ve rival— antes de que se mezclen con este análisis.

---

## Bloque 11 — Barrido I0 y clasificación de Hugo (2026-10-07)

> Primer paso de la reorganización del 2026-10-04 (barrido → seis directos → huecos → concepto).
> Claude junta y contrasta la lista (este documento, la panorámica de UDIT y las páginas de
> competidores de Notion) y la verifica en la web. **La clasificación es de Hugo.** La ficha viva de
> cada herramienta está en la base de Notion *Competidores directos*, columnas «Clasificación» y
> «Opinión Hugo». Las ideas de interfaz están en *Competidores | Referencias de interfaz*.

### 11.1 · Tres directos nuevos `[V]` (webs consultadas el 2026-10-07)

- **Mosh-Pro** ([moshpro.app](https://moshpro.app/)). *"Unlimited creative real-time effects for
  image + video"*. App de escritorio para Mac y Windows. Capas de imagen o vídeo con modo de fusión,
  opacidad, escala y posición; los efectos se sincronizan con un MP3 o con el micro, por bandas de
  frecuencia o por BPM. 4K a 60 fps, con transparencia y en MP4, WEBM, GIF o PNG. Pago único de 49 $
  o 24 $/año, con Mosh-Lite gratis. Pasa los tres filtros: **amenaza alta**. Corrige el «editor de
  glitch, sin verificar» de §10.9.
- **Beatsee** ([beatsee.app](https://beatsee.app/)). *"Your music, moving"*. En el navegador, por
  plantillas y capas (*"every object, every layer"*), que laten con graves, medios y agudos. Admite
  imágenes, vídeos y modelos 3D propios, pero solo en los planes de pago: Producer 9,99 $/mes y
  Studio 29,99 $/mes. El plan gratis exporta a 1080p con marca de agua. Público: creadores de
  contenido, DJs y músicos. **Amenaza media.**
- **PulseForge** ([GitHub](https://github.com/TheAwaken1/PulseForge)). MIT, 16 estrellas. Editor
  local por capas en el navegador, importa imágenes y vídeos, y los efectos apuntan a bandas o a los
  golpes detectados. Export MP4 determinista hasta 4K. Es casi un espejo técnico de Audio Reactive;
  **amenaza baja** por tracción.

Otros datos verificados el mismo día. Ladybug confirma el audio en su web (*"Bind any control to
the signal and let the track move it"*) y el plan gratis da ahora 5 exports Pro y después 2 al mes.
Greyland Visual Lab tiene Lite gratis y Pro a 39 $. Solartap TS-100 exporta gratis con marca de agua
y vende créditos para quitarla; solo se carga la canción, no material propio.

### 11.2 · La clasificación de Hugo

| Grupo | Herramientas | Por qué (palabras de Hugo, resumidas) |
|---|---|---|
| **Directos — en análisis** | Ladybug, Mosh-Pro, Beatsee, Sketch Tools, PulseForge | Hugo los está analizando a fondo; su opinión llega después |
| **En pausa** | Visu.Haus | No se retira: web y software cerrados a la espera de volver con novedades; se verá lo que traen |
| **Indirectos con ideas** | Throwie, Tooooools | Interfaz completamente limpia y simple; muchos presets, muy intuitivos de encadenar y editar. Throwie tiene un **sistema de commits** para guardar, cambiar y eliminar avances |
| | Effect.app | Muchas posibilidades de efectos y buenos resultados. No preocupa como directo: trabaja con presets más que creando desde cero, y no toca audio |
| | Solartap TS-100 | Muy interesante en diseño de interfaz |
| | Toolbox.Design | Investigación e interés de interfaz |
| | Noise Canvas | Al ser open source se pueden sacar ideas de ahí; hay que hablarlo |
| **Archivo** (memoria, no aporta) | Audioframe, VVavy, WaveForge, VibeDJ | VibeDJ son solo presets para visuales de DJ en directo |
| | Greyland Visual Lab | Investigación de mercado interesante, pero es un visualizador dentro de los DAW: ni export ni edición |
| | Synesthesia, Resolume, VDMX, HeavyM, Magic Music Visuals | VJ en directo: se guardan como análisis y como parte del proceso |
| **Fuera** | Vizzy.io, Wav2Bar | Muy simples y anticuados |
| | EchoWave Video Maker | Editor clásico básico, claramente *vibe-coded*: lejos de un proyecto profesional |
| | Headliner, Kapwing, Renderforest | No tienen nada que ver |
| **Referencias de interfaz** | CapCut, Canva, Premiere, DaVinci, Kdenlive · After Effects + Trapcode Sound Keys, Blender · Cavalry, Rive, Jitter, Lottie Lab, Linearity Move, Alight Motion · TouchDesigner, Notch, cables.gl, Max/Jitter | Solo para estudiar el diseño de interfaz y sus estándares |
| **Archivado sin seguir** | Infinite, Neural Frames, freebeat, Kaiber, projectM, Butterchurn, ZGameEditor, Specterr, Music Visualizer Lab, musicvisualizer.net, el visualizador de CapCut, EFEKT, MRKD, TiXL, vvvv, Smode, ossia score, Vuo, Isadora, Hydra, KodeLife, Colin Reid | No los mencionó: se conserva lo escrito, pero no entran en los siguientes pasos |

### 11.3 · Qué cambia

1. **El criterio se amplía.** Los tres filtros siguen decidiendo quién compite, pero Hugo añade un
   cuarto juicio que no es de mercado: **calidad**. Sale fuera lo simple, lo anticuado o lo
   *vibe-coded* aunque pase los filtros (Vizzy, Wav2Bar, EchoWave), porque el proyecto apuesta por
   la profesionalidad técnica y el buen diseño de interfaces. Esto corrige la ficha de Vizzy, que
   en la base de Notion estaba como amenaza alta.
2. **Aparece un uso nuevo de los indirectos: la interfaz.** Throwie, Tooooools, Effect.app,
   Solartap y Toolbox.Design no compiten, pero se estudian por cómo están diseñados. La idea más
   concreta es el **historial de commits de Throwie**.
3. **Corrección de §10.5.** Throwie no es «un generador de UNA textura»: es un conjunto de efectos
   encadenables (halftone, sketch, grain, motion blur, detección de bordes, patrones) sobre imagen y
   texto, *"an experimental toolkit for generative typography, graphic design and image
   manipulation with vandal aesthetics"*.
4. **Corrección de §10.6.** Visu.Haus queda **en pausa**, no muerta.
5. **Investigación de estilo de UI** apuntada en Plan TFG sin fecha: va después de marca y branding.

**Pendiente:** la opinión de Hugo sobre los cinco directos y la línea de marca de cada uno (claim,
target, tono e identidad) para las fichas dobles de I3.

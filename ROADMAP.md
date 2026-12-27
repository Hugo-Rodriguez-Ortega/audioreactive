# Roadmap — Audio Reactive

> Análisis de código y plan de mejora. Documento vivo: se actualiza al cerrar cada bloque.
>
> **Contexto y prioridades (2026-07-27):** el lanzamiento queda a meses vista. A medio
> plazo lo único que importa es la **calidad de la aplicación** y que funcione bien en
> local, mejorando poco a poco. El objetivo final sí es open source, descargable, con
> muchos más efectos, animaciones y capas — pero nada de empaquetado open source todavía.
>
> **Dónde estamos (2026-09-18):** Fases 0, 1 y 2 cerradas; la **Fase 3** está abierta y el orden
> de trabajo lo marca ahora el **plan de software del TFG**, volcado en «Por dónde seguir» al
> final de este documento. Desde el 2026-08-10 entraron las Bolas con carácter, moverse por el
> lienzo, la entrada de audio en directo con ⏺ Grabar y la capa de cámara (tag `v0.10`).
> 330 tests unitarios y 39 scripts de extremo a extremo.
>
> *Foto del 2026-08-10:* **Fases 0, 1 y 2 CERRADAS del todo, y la Fase 3 abierta:**
> el 2026-08-10 entraron las **fuentes** (cinco libres de fábrica + las instaladas en la
> máquina, embebidas en el proyecto) y las **capas de TEXTO**. Con eso cae el último bloqueo
> que quedaba: las **Bolas con carácter** ya solo esperan a que alguien las escriba.
> 248 tests unitarios, 2 fotogramas de referencia y 26 scripts de extremo a extremo.
>
> *Foto del 2026-08-09, que explica cómo se llegó hasta aquí:* **Fases 0, 1 y 2 CERRADAS.** La 2.10 —el muro de
> los parámetros que no son números— cayó el 2026-08-08, y con ella el mapa de degradado; el
> Echo (2.12) cerró la fase el 2026-08-09. Lo único que seguía bloqueado eran las Bolas con
> carácter, y no por el modelo sino por la decisión sobre las fuentes.
> 230 tests unitarios, 2 fotogramas de referencia y 25 scripts de extremo a extremo.
> Versiones congeladas: `v0.01` (piloto), `v0.02` (motor de audio), `v0.03` (auto-gain y
> robustez del export), `v0.04` (antes de la migración v9 → v10) y `v0.05` (antes de las
> fuentes y la migración v11 → v12). El **mapa de degradado**
> —primer cliente de la 2.10— entró el mismo día. De los filtros de
> `pixi-filters` se enchufaron doce, y las capas de FORMA entraron el 2026-08-09.
>
> **Encargos del 2026-08-08:** de ocho peticiones, seis ya estaban contempladas (renombrar
> capas y sombra paralela HECHAS; editor visual de LFO, Blop, Bolas con carácter y mapa de
> degradado ya en el plan) y **dos entran nuevas**: sacar una capa de un grupo arrastrándola
> (**2.11**, ✅ hecha el 2026-08-08) y el efecto **Echo** (**2.12**).

---

## Estado de partida *(foto del 2026-07-27, se deja como estaba)*

> Lo de abajo describe el proyecto **al empezar este documento**, no hoy. Se conserva sin
> tocar porque explica por qué el plan es el que es; para el estado actual, mirar la cabecera.

`pnpm lint` y `tsc -b` pasan limpios. ~6.700 líneas. La arquitectura es sólida: la
reconciliación declarativa store→motor, el ping-pong de texturas para estelas, el decay
exponencial normalizado por `dt`, el render offline con espectrograma pre-calculado y el
shader de matte corrigiendo el espacio de `uOutputFrame` son decisiones de alguien que ya
se ha chocado con los problemas. Los comentarios explican el *porqué*.

**El problema no es la calidad del código.** Es que la arquitectura está optimizada para el
tamaño actual — 20 efectos, un parámetro cada uno, una sola fuente de modulación — y todo
lo que hay que añadir choca contra los mismos cuatro muros.

---

## 1. El techo de "muchos más efectos" — arquitectura ✅ *(resuelto en Fase 1)*

~~**Un efecto = un parámetro.**~~ Cada efecto declara `params[]` y **cada mando** tiene su
valor estático, su sensibilidad, su banda del ecualizador y su respuesta. Glitch ya expone
desplazamiento **y** cortes; el RGB split, separación **y** dirección.

~~**Añadir un efecto toca 3–5 archivos.**~~ Ahora es un objeto autocontenido en el fichero de
su categoría (`src/effects/defs/`). El motor no conoce ningún nombre de efecto.

~~**La modulación está soldada al audio.**~~ Resuelto: `mod` es una unión discriminada y ya
tiene **dos** miembros. Un mando se engancha al sonido (con su banda y su respuesta) o a uno de
los **LFOs del proyecto**, que van al compás de la canción. Los keyframes entran por el mismo
hueco en la Fase 3, sin volver a migrar el documento.

~~**Las capas no tienen transform propio.**~~ Resuelto en la 1.3: posición, escala, rotación,
estirado y opacidad son el bloque «Colocación» del nodo (`store/transform.ts`), no efectos. Ya
no hay que añadir nada para mover una capa, y cada canal se modula como cualquier mando.

**El techo de este apartado está levantado del todo.** Lo que queda de "muchos más efectos" ya
no es arquitectura, es escribirlos.

## 2. El techo de calidad audio-reactiva ✅ *(resuelto en la Fase 2 — ver «El motor de audio»)*

~~`fftSize = 1024` → 512 bins → **~43 Hz por bin**.~~ Ahora 4096 → 2048 bins → **~10,8 Hz por
bin**: un bombo (60 Hz) y un bajo (80 Hz) ya se separan. Con el auto-gain por sonoridad y la
compensación de latencia, de este apartado solo queda la detección de golpe por flujo
espectral (2.4).

- ~~`getEnergy()` promedia **linealmente sobre bins**: una banda ancha queda dominada por los
  agudos vacíos.~~ ✅ ahora pesa por octavas, en `bands.ts`.
- La detección de golpe (`triggerLevel`) es una heurística `raw/media > umbral`. Sin spectral
  flux ni cuantización a beat **en vivo** — el flujo espectral y el BPM sí existen ya, pero
  offline y para el LFO (ver 1.4). ⬜ **Sigue pendiente (2.4).**
- ~~**`getEnergy` llama a `getByteFrequencyData` una vez por efecto y por fotograma.**~~
  ✅ una sola lectura por fotograma, vigilada por un test que cuenta las llamadas.
- ~~`buildSpectrogram` corre en el **hilo principal** y hace `toMono` de la canción entera.~~
  ✅ en un Web Worker que además se queda las muestras: 596 ms de bloqueo → 0.
- ~~**Sin compensación de latencia audio↔visual.**~~ ✅ ventana offline centrada + `DelayNode`
  en la salida en vivo. Lo que queda por ahí es un mando para la latencia del EQUIPO
  (auriculares Bluetooth y demás), que es otra cosa: depende de la máquina, no de la ventana.
- ~~**Sin normalización de loudness.**~~ ✅ se mide la sonoridad integrada (BS.1770) y se
  corrige hasta −14 LUFS con tope de ±12 dB. Un preset ya no depende de lo alto que venga el
  máster.

## 3. Rendimiento — lo que se rompe al añadir capas

- ~~**La preview siempre renderiza a resolución completa × `devicePixelRatio`.**~~ ✅ hecho en
  la Fase 1 (adelantado de la 2.1): calidad de previsualización 25/50/100 % + contador de fps.
- **Cada filtro es un pase full-screen**: cadena de 8 = 8 pases por capa por frame. Sin fusión,
  sin caché de capas estáticas. ⬜ **Es lo único que queda de este apartado**, y desde la 2.7
  ya no hay que estimarlo a ojo: el botón de medir dice lo que cuesta cada efecto. Medido en
  1080×1080, un Difuminar solo se come 37 ms — más del doble del presupuesto de un fotograma a
  60 fps. Cualquier trabajo de fusión o de caché empieza por ahí.
- ~~`syncLayers` se dispara en **cada** cambio del store, incluido cada tick de slider.~~
  ✅ 2.8: el lienzo se suscribe a la huella de la estructura. 60 tics → 0 reconciliados.
- ~~**Un `requestAnimationFrame` por componente.**~~ ✅ 2.8: reloj central. 28 medidores
  comparten 1 bucle.
- ~~El historial `past: Doc[]` no tiene tope y cada commit clona el árbol entero.~~
  ❌ **La afirmación era falsa**: `MAX_HISTORY` existe desde la Fase 0 y `mapNode` ya comparte
  estructura. Comprobado el 2026-08-07.

## 4. Defectos concretos ya presentes

| # | Qué | Estado |
|---|---|---|
| 1 | `strict` desactivado | ✅ Fase 0 |
| 2 | `createObjectURL` sin `revokeObjectURL` | ✅ Fase 0 — `objectUrls.ts` + audio; ver matiz del historial arriba |
| 3 | `sprite.destroy()` sin destruir la textura → textura GPU huérfana | ✅ Fase 0 |
| 4 | Borrar un **grupo** dejaba los blobs de sus hijos huérfanos en IndexedDB | ✅ Fase 0 — `removeNode` devuelve las capas que se van |
| 5 | `EFFECT_MAP[fx.type].label` sin guarda → pantalla en blanco | ✅ Fase 0 — tarjeta "efecto no reconocido" |
| 6 | `loadMedia` async sin `catch` | ✅ Fase 0 |
| 9 | `NoiseFilter` sembrado con `Math.random()` | ✅ Fase 0 — semilla derivada del id |
| 11 | Sin `ErrorBoundary` de React | ✅ Fase 0 |
| 12 | El documento persistido no tenía `schemaVersion` | ✅ Fase 0 — `migrations.ts` |
| **7** | ~~Sin validación `formato × escala ≤ maxTextureSize`~~ | ✅ 2026-08-07 |
| **8** | ~~El aviso "máximo N px en esta tarjeta" es cosmético~~ | ✅ 2026-08-07 — `useMaxTextureSize` |
| **10** | ~~Sin manejo de `webglcontextlost`~~ | ✅ 2026-08-07 — se avisa y se corta el export |

## 5. Export — brechas para "calidad profesional"

- ~~**No hay secuencia PNG**~~ ✅ 2026-08-07 — un PNG por fotograma en la carpeta que elijas,
  escritos según salen. Reutiliza el MISMO bucle que el vídeo, y hay un test que exige que
  cada fotograma salga con el mismo píxel. Necesita `showDirectoryPicker` (Chrome): sin ella
  la alternativa serían miles de descargas sueltas, así que la interfaz lo dice en vez de
  ofrecer un botón que no puede cumplir. Falta el **export con alfa** (WebM VP9 alpha).
- Solo códec `avc`. **Ojo con lo que se puede prometer aquí:** `mediabunny` declara `avc,
  hevc, vp9, av1, vp8, prores`, pero eso es lo que el CONTENEDOR sabe empaquetar, no lo que el
  navegador sabe codificar — Chrome no codifica ProRes y casi nunca HEVC. Lo que se puede
  hacer es preguntar con `VideoEncoder.isConfigSupported` y ofrecer solo lo que la máquina
  admita. ProRes de verdad llega con Tauri (Fase 3).
- El camino MediaRecorder en tiempo real da peor resultado que el offline y hoy se presentan
  como dos opciones equivalentes; debería quedar como fallback explícito.

## 6. Preparación open source *(aplazado — ver prioridades)*

Sin CI · sin LICENSE/CONTRIBUTING · README = plantilla de Vite · todo el código, comentarios y
UI en español hardcoded · en la práctica Chrome-only (MP4 en MediaRecorder, `VideoEncoder`,
`preference: 'webgl'`) sin declararlo.

Ya resuelto por el camino: **tests** (Fase 0, y no por el open source sino como red para
refactorizar) y **fichero de proyecto** `.arproj` (ya existía al llegar aquí).

---

# Plan

## Fase 0-mínima — prerrequisitos del refactor · ✅ **HECHA (2026-07-27)**

| | Tarea | Estado |
|---|---|---|
| 0.1 | `"strict": true` | ✅ activado, 0 errores |
| 0.2 | Fugas #2, #3, #4 + tope del historial | ✅ `objectUrls.ts`, texturas, blobs de grupo, `MAX_HISTORY` |
| 0.3 | Guardas de crash: #5, #6, #11 | ✅ tarjeta "no reconocido", `catch` en `loadMedia`, `ErrorBoundary` |
| 0.4 | `schemaVersion` + migraciones explícitas | ✅ `migrations.ts` con `DOC_VERSION` y cadena por saltos |
| 0.5 | Vitest + tests de lógica pura | ✅ 65 tests en ~200 ms (`tree`, `migrations`, `shaping`, `fft`) |
| 0.6 | Semilla determinista (#9) + golden-frame | ✅ semilla derivada del id + `tests/visual/golden-frame.mjs` |

**Verificado:** `pnpm check` (tsc strict + oxlint + 65 tests) en verde, `vite build` correcto,
el test visual pasa tres veces seguidas con el mismo hash, y **falla** al reintroducir a
propósito el `Math.random()` de la semilla. Los 6 scripts Playwright existentes siguen en verde.

**Decisiones tomadas por el camino, que conviene no olvidar:**

- **Las urls `blob:` NO se sueltan al borrar una capa**, sino al cerrar el proyecto. Deshacer
  resucita la capa con la MISMA `imageUrl` en el documento: revocarla al borrar dejaría la
  capa restaurada sin imagen. La fuga grande (cambiar de proyecto y de audio) sí está tapada.
- **Los efectos de tipo desconocido no se borran** al migrar. Si el proyecto viene de una
  versión más nueva, tirarlos destruiría trabajo en silencio; el motor los ignora y el panel
  los muestra inertes con un botón para quitarlos.
- **La semilla del grano se deriva del id del efecto** (FNV-1a) en vez de guardarse como campo
  nuevo: es determinista, no necesita migración y no toca el esquema. Cuando la Fase 1 dé
  varios parámetros por efecto, pasará a ser un campo editable de verdad.
- Se extrajo la matemática del moldeado a `engine/shaping.ts` (funciones puras). Era
  intestable dentro de `VisualEngine`, que necesita WebGL para existir. Es además el primer
  ladrillo de la capa de modulación de la Fase 1.
- Los tipos del modelo de datos (`EffectInstance`, `Shape`, `Band`) se movieron de `useStore`
  a `tree.ts`, que ahora no depende de nadie. Eso rompió el ciclo `tree ↔ useStore` y permite
  que `migrations.ts` lea el modelo sin arrastrar el store.

**Hallazgo menor anotado** (no tocado, es tuning de Fase 2): el mando "golpe mínimo" llega
como mucho a exigir un salto de ×2.95, así que un golpe de ×3 dispara siempre, esté donde
esté el deslizador. Está documentado en un test de `shaping.test.ts`.

## Fase 1 — Refactor del núcleo

| | Tarea | Estado |
|---|---|---|
| 1.1 | **Registro único de efectos** | ✅ `effects/types.ts` + `registry.ts` + `defs/*`. `animate()` ya no conoce ningún nombre de efecto |
| 1.2 | **Multi-parámetro por efecto** | ✅ `EffectInstance.params`, cada mando con su banda y su respuesta |
| 1.5 | Fichero de proyecto `.arproj` | ✅ (ya existía al llegar a la fase) |
| 1.3 | **Transform intrínseco de capa** | ✅ `LayerTransform` en el nodo, migración v2→v3 |
| — | **Elegir dónde guardar el export** | ✅ `engine/saveTarget.ts` |
| — | **La estela parte la cadena de filtros** | ✅ su posición ya cambia el resultado |
| — | **Fábrica de shaders** (`engine/shader.ts`) | ✅ un shader propio pasa de ~64 líneas a ~20 |
| — | **Calidad de previsualización** + contador de fps | ✅ adelantado de la Fase 2.1 |
| — | **11 efectos nuevos** | ✅ ver abajo |
| — | **Estirar/aplastar por eje** | ✅ canales `stretchX`/`stretchY` de la colocación (migración v5) |
| **1.4** | **LFO** como fuente de modulación | ✅ ver abajo |
| 1.4b | **Keyframes** | ⬜ aplazado a la Fase 3 a propósito — no es una fuente, es una línea de tiempo |

### Efectos añadidos (2026-07-28)

**Propios** (shaders escritos a mano, sobre la fábrica nueva): Caleidoscopio · **Bolas** ·
Aberración cromática radial · Posterizar · Viñeta.
**Del catálogo instalado y sin usar**: Ojo de pez · Desenfoque de giro · Televisor (CRT) ·
Contorno · Onda expansiva.

`pixi-filters` traía **38 filtros y solo se usaban 8**. Ahora que un efecto es un objeto de
~20 líneas, enchufar uno del catálogo es casi gratis — quedan sin usar Bloom, Resplandor,
ASCII, Relieve, Desenfoque de movimiento, Rayos de sol, Ruido simplex y varios más.

**Sobre «Bolas» (el CC Ball de After Effects):** hace la rejilla de esferas con color de la
imagen, sombreado esférico, tamaño por brillo, dispersión y giro. **NO hace el volteo 3D** del
original (sus mandos *Rotation Axis*/*Rotation*): eso es geometría real con unas bolas tapando
a otras, y no cabe en un shader de una pasada. Está documentado en el propio fichero.

### Añadido antes de entrar en la Fase 2 (2026-07-29)

Encargos sueltos, pedidos antes de abrir la Fase 2:

- **La opacidad baja a «Colocación»** ⬜→✅. Era una propiedad suelta del nodo con su
  deslizador en el panel de capas, y ahí era lo ÚNICO de la colocación que **no podía
  reaccionar al audio**: no había forma de hacer parpadear una capa con el bombo sin
  inventarse un efecto. Ahora es un canal más, con banda y respuesta propias. Cambia de
  unidad (0..1 → **%**) porque los controles de un canal son los mismos que los de un mando de
  efecto y no saben de unidades. **Migración v5 → v6**: `node.opacity` pasa a
  `transform.opacity.base` en % y el campo viejo **se borra** — dejarlo daría dos sitios donde
  vive la opacidad y el día que uno se editara sin el otro, el proyecto se vería distinto
  según por dónde se mirara. Entra estático (sensibilidad 0), como manda la regla de que abrir
  un proyecto guardado no puede cambiar cómo se ve. En el motor la alfa ya no se fija al
  reconciliar sino en `animate`, sobre la superficie que apunta `view.surface`.
- **Rejilla de cristal** ✅ (`defs/lens.ts`) — cuadrícula de paneles biselados con la imagen
  **refractada** dentro de cada uno: cada panel hace de lupa alrededor de su propio centro, la
  inclinación del bisel desvía de dónde se lee el píxel, separa los canales de color **solo en
  el canto** y recibe una luz fija que da el filo claro y el oscuro. Todo en **una pasada** y
  en espacio de pantalla: sin geometría, sin mapa de desplazamiento y sin un segundo muestreo
  del fondo. El "fondo" es la propia capa, así que para tener un vídeo detrás de la rejilla el
  efecto va sobre la capa del vídeo (o sobre el grupo, y entonces refracta la mezcla).
- **Relleno** ✅ (`defs/color.ts`) — rellena de un color plano **respetando la silueta**: solo
  pinta donde hay alfa. Y como es un eslabón más de la cadena, lo que cuenta como silueta es
  lo que le llega: con un «Quitar blancos» o «Quitar negros» **por debajo** (que es lo que se
  aplica antes), el relleno respeta ese recorte. Es la forma de teñir un vídeo sin canal alfa.
  Lleva «Mezcla» (para teñir en vez de tapar) y «Conservar sombras».
- **Duplicar** ✅ (`defs/pattern.ts`) — reparte COPIAS de la capa por la mesa, desde la
  cuadrícula exacta hasta el desparramo al azar **con el mismo mando** («Desorden»): a 0 es una
  rejilla clavada, a 1 las copias caen donde quieren, y en medio hay una rejilla
  desarmándose — que es justo lo que hace que valga la pena modularlo con el bombo. Las copias
  se **componen** de verdad, una sobre otra, en vez de plegar la coordenada como un mosaico:
  cuesta una lectura de textura por copia (de ahí el tope de **36**) pero es lo único que
  permite que se solapen, giren y cambien de tamaño. Plegando, cada copia viviría presa en su
  casilla y al desordenarlas se recortarían contra la vecina.
- **Simetría** ✅ (`defs/pattern.ts`) — refleja sobre **UNA** recta con su ángulo y su
  desplazamiento. Es el caleidoscopio reducido a lo esencial y por eso más manejable: el
  caleidoscopio pliega el ángulo en N sectores **alrededor del centro** y no deja decir dónde
  está el eje; aquí el eje se coloca sobre un rasgo concreto de la imagen, y girándolo salen la
  simetría vertical, la horizontal y todas las diagonales sin cambiar de efecto.

**Gotcha de los dos:** ambos trabajan en un espacio **corregido por la proporción del formato**
(`uAspect = width/height`). Sin eso, «Duplicar» aplastaría cada copia a la forma de su casilla
(en 16:9 con 4×2 saldrían estiradas) y en «Simetría» un eje a 45° saldría torcido en cuanto la
mesa no fuera cuadrada, dejando el reflejo de ser perpendicular al eje. El desplazamiento del
eje va en **% del lado corto**, para que el recorrido del mando sea el mismo en 16:9 que en 9:16.

**Y uno del compilador GLSL:** en «Duplicar» el tope de copias se aplica con un `if` sobre dos
enteros, **no con `min()`**. Algunos controladores no resuelven la sobrecarga entera de `min` y
abortan con *"no matching overloaded function"*, dejando el efecto sin filtro y sin error visible.

**El contrato de parámetros gana un tipo de control** — a medio camino del bloqueo del mapa de
degradado. `ParamDef` admite ahora `control?: 'color'`: el panel dibuja un pozo de color y
**oculta todo el bloque de modulación**. El valor sigue siendo **un número** (`0xRRGGBB`), así
que ni el esquema del documento, ni las migraciones, ni el store se enteran. Un mando de color
cuesta hoy **un campo opcional**, no un `ParamState` nuevo con su persistencia y su migración.

Lo que esto NO resuelve del **mapa de degradado**: sigue pendiente decidir **qué significa
modular algo que no es un número** (aquí simplemente no se modula) y sigue faltando un
parámetro *rampa*, que sí es una estructura y no un número. Pero el escalón de "la interfaz no
sabe pintar nada que no sea un deslizador" ya está salvado.

### 1.4 — LFO al compás de la canción, con detección de BPM ✅ *(2026-07-29)*

Cierra la Fase 1. Hasta aquí **nada podía moverse solo**: un mando sin sensibilidad al
audio era una constante, así que sin música cargada (o con un tema flojo) la mesa se
quedaba quieta, y todo lo que sí reaccionaba latía sincronizado con todo lo demás.

**Qué es.** Una segunda fuente de modulación. La mitad de abajo del camino no se toca —sigue
siendo `modulate(base, señal, sensibilidad, min, max)`—; lo único que cambia es de dónde sale
esa señal: del espectro o de un reloj. Por eso `Modulation` pasa a ser
`AudioModulation | LfoModulation` y **ningún efecto se entera**.

**Cómo se enruta.** Los LFOs son del PROYECTO (`doc.lfos`), con nombre, y cada mando se
engancha a uno por id. Es la decisión que más cambia el resultado: con un LFO dentro de cada
mando, cuarenta mandos serían cuarenta osciladores, nada estaría en fase con nada y hacer que
tres capas respiren juntas sería imposible. Enganchándolos, comparten fase y cambiar la
división en un sitio mueve la pieza entera. El selector vive en el mando (que es donde vive el
dato), y hay un atajo «todos los mandos de esta tarjeta» que solo escribe en todos a la vez.

**La propiedad que sostiene el diseño: el LFO NO tiene estado.** La fase se calcula entera
desde el instante de la canción, no se acumula fotograma a fotograma. De ahí salen gratis:
pausar no lo desincroniza, un scrub lo recoloca, el export coincide con la preview y se puede
testear sin navegador. El motor tiene ahora un `songTime` separado de su reloj interno `t`, y
el exportador le pasa el instante de cada fotograma (`renderFrame(dt, start + i·dt)`) — sin
eso, exportar desde el segundo 30 arrancaba los osciladores desde cero.

**Bipolar.** La señal del sonido va de 0 a 1 y siempre empuja hacia el mismo lado, así que un
balanceo de −5° a +5° era **imposible de expresar**. Un LFO bipolar devuelve −1..1 y `modulate`
ya lo soportaba sin tocar nada.

**Detección de BPM** (`engine/tempo.ts`), offline sobre las muestras decodificadas: flujo
espectral → autocorrelación con múltiplos → fase. Tres decisiones que conviene no deshacer:

- **El BPM se PROPONE, no se impone.** Va al documento como número editable, con ×2, ÷2 y tap
  tempo. Y se guarda en vez de recalcularse: es lo que mantiene el render reproducible y lo que
  evita que un proyecto viejo se vea distinto porque el detector cambie de opinión.
- **El fallo de octava se resuelve MIRANDO EL AUDIO, no con un sesgo.** Se compara la energía
  en la rejilla con la del contratiempo: si los puntos intermedios pesan tanto como los de la
  rejilla, el pulso real es el doble de rápido. El atajo habitual —empujar el resultado hacia
  una franja «normal» de BPM— arregla el drum and bass rompiendo el hip-hop lento.
- **El periodo se afina optimizando la rejilla sobre todo el tema**, no solo con el pico de la
  autocorrelación. Con desfases enteros a 100 fps el escalón es de ~1,6 BPM a 140, o sea un
  0,4 % de error: **nueve décimas de segundo de deriva** al final de un tema de cuatro minutos.
  Un LFO que empieza clavado al beat y acaba visiblemente detrás. Hay un test que lo vigila.

**Migración v6 → v7:** el documento gana `tempo` y `lfos`. No hay nada que convertir (ningún
mando de la v6 podía apuntar a un LFO), pero `normalizeMod` **respeta la fuente** en vez de
aplastarlo todo a `audio`: sin eso, abrir un proyecto con LFOs lo dejaría quieto sin avisar.

**Verificado:** `pnpm check` (131 tests, 43 nuevos), los dos golden frames con **el mismo hash
que antes** (la modulación no movió un píxel), los 6 e2e —uno nuevo, `tests/e2e/lfo.mjs`, que
exige que el mismo instante de canción dé el mismo fotograma y que exportar un fragmento
tardío coincida con la preview— y los 6 scripts del lab.

**Gotcha que se cobró tres tests del lab:** las tarjetas de LFO llevaban la clase
`.effect-card`, y el panel de Ritmo está en la columna IZQUIERDA, o sea antes en el DOM que la
cadena de efectos. Cualquier `.effect-card` primero pasaba a ser un oscilador. Es exactamente
lo que ya estaba anotado del bloque «Colocación»: **lo que no es un efecto no lleva esa clase**,
solo comparte el aspecto por CSS.

### Giro 3D ✅ *(2026-07-29)*

Vuelca la capa sobre su eje horizontal o vertical, con perspectiva (`defs/distort.ts`).

**No es una aproximación.** Una superficie PLANA girada en el espacio y proyectada con
perspectiva es exactamente una **homografía**, así que se resuelve en una pasada: por cada
píxel de salida se lanza el rayo cámara→píxel, se corta contra el plano girado y se lee la
capa ahí. La rotación es ortonormal, así que invertirla es proyectar sobre sus columnas — no
hay que resolver ningún sistema. A 0° la cuenta da la identidad exacta, o sea que el efecto en
reposo no toca un solo píxel.

**Sus límites, para no pedirle lo que no puede dar:** no tiene grosor (de canto, a 90°,
desaparece — es lo correcto para una hoja), no sombrea la cara que se aleja (para eso, un
brillo por debajo modulado por el mismo LFO), y **dos capas giradas no se entrelazan en
profundidad**: cada una se compone plana en su sitio de la pila. Eso ya es un motor 3D.

Pasado de 90° se ve el **dorso, reflejado** — que es lo que hace una carta al voltearse, y sale
gratis de la propia matemática, sin ningún caso especial.

Dos guardas que evitan basura en pantalla: denominador ≈ 0 (el rayo va paralelo al plano) y
`t ≤ 0` (el trozo de plano que queda detrás de la cámara, que si no aparece repetido y del
revés más allá de la línea de fuga).

**Es el efecto que más gana con un LFO bipolar:** un vaivén de −20° a +20° en «Giro horizontal»
es justo el balanceo que con la señal del sonido —que solo empuja hacia un lado— no se podía
expresar. Verificado a ojo en 16:9 y 9:16 (reposo, 45°, perspectiva 0/50/100, los dos ejes a la
vez, canto a 90° y dorso a 135°) y añadido al golden de shaders propios.

### Capas generativas: tipografías, formas y trazados 🟡 *(propuesto el 2026-07-29)*

> **Al día de hoy: las FORMAS están hechas** (2026-08-09, ver «Capas de FORMA» más abajo).
> Quedan **texto** y **trazados**. De la lista de abajo, el punto de «el juego de primitivas»
> está resuelto para las formas y sigue abierto para los trazados; los otros tres son todos
> del texto.

**No son efectos, y confundirlos es el error que hay que evitar.** Un efecto transforma píxeles
que ya existen; esto los CREA. Hoy `Layer.mediaType` es `'image' | 'video'` y el contenido
siempre viene de un fichero: texto y formas se **dibujan**, así que son un **tipo de capa
nuevo**, no una entrada más en el registro de efectos.

Lo bueno: sus mandos serían `ParamState` como cualquier otro, así que heredan **gratis** todo
lo montado hasta aquí — sensibilidad, banda, respuesta, LFO y compás. Un texto cuyo grosor
respira al compás y cuyo tamaño salta con el bombo no cuesta nada nuevo *una vez que la capa
existe*.

Lo que hay que resolver antes de escribir una línea:

- **Las fuentes.** Si el proyecto guarda "Helvetica" y se abre en otra máquina, se ve otra cosa
  — y el export deja de ser reproducible. Hay que **embeber el fichero de la fuente** en el
  proyecto (y en el `.arproj`), con lo que eso implica de tamaño y de licencias.
- **Editar en el lienzo.** Escribir texto pide cursor, selección y métricas; es interfaz de
  verdad, no un deslizador más. Es la partida grande.
- **El juego de primitivas.** Rectángulo, elipse, polígono, línea… y para «trazados», curvas
  Bézier con sus manejadores: otro editor.
- **Cómo se rasteriza.** PixiJS puede dibujar `Graphics` y `Text`, pero un texto que cambia de
  tamaño cada fotograma se re-rasteriza cada fotograma. Hay que decidir qué se cachea.

**Tamaño honesto: es una fase entera**, del orden del sistema de proyectos. Va después de la
Fase 2 (calidad), y el orden dentro sería **formas → texto → trazados**, de menos a más
interfaz. Las formas casi se pueden hacer con lo que ya hay.

### Median y sub-bucle de vídeo ✅ *(2026-07-30)*

**Median 3×3** (`defs/style.ts`) — por cada píxel, la mediana de sus nueve vecinos. No es un
difuminado: el difuminado promedia y funde los bordes, la mediana ELIGE un valor que ya existía
en el vecindario, así que unifica las zonas parecidas en manchas planas y **deja los bordes en
su sitio**. Sirve para limpiar el ruido o el granulado de otro efecto sin desenfocar nada.

Se calcula con una **red de ordenación** (19 comparaciones, y cada `min`/`max` de GLSL trabaja
sobre los cuatro canales a la vez) en vez de ordenar los nueve para tirar ocho. Dos avisos:

- **La red no se puede reordenar a ojo.** La primera versión estaba inventada: daba un resultado
  plausible y equivocado que a simple vista se parece a una mediana. La definitiva es la
  construcción clásica de McGuire, comprobada contra una mediana real en 200.000 casos.
- **Los nueve muestreos van DESENROLLADOS.** Rellenar el array con un bucle y un contador propio
  no compila: el índice solo puede ser una constante o una variable de bucle, y el fallo llega
  como un `Could not initialize shader` que no dice dónde está.

«Extensión» separa los puntos muestreados en vez de añadir más: agranda el efecto sin pasar de
nueve lecturas de textura, que es lo que de verdad cuesta.

**Sub-bucle del vídeo** (`engine/videoTime.ts`, `ui/ClipSection.tsx`) — una capa de vídeo puede
repetir un TRAMO en vez del clip entero. La aritmética sigue siendo una función del tiempo de
canción, así que no se pierde nada de lo que ya estaba garantizado, y **el tramo cuelga del
arranque del bucle del audio**: cuando el bucle padre vuelve al principio, el tramo también.
Eso es el anidamiento que se pedía.

Dos maneras de decir cuánto dura, porque son dos intenciones distintas:

- **En compases**, con una lista DISCRETA y binaria (8, 4, 2, 1, 1/2, 1/4, 1/8) atada al BPM. Un
  número libre dejaría poner 1,37 compases, que no cuadra con nada. Si se corrige el tempo, el
  tramo se reajusta solo. Arrastrar mueve el tramo pero NO cambia su longitud — la manda la
  división, y dejar que el corchete la estirara pondría a mentir a uno de los dos controles.
- **En segundos**, sobre una barra que representa el vídeo al 100 % con dos corchetes
  arrastrables, al estilo de los del bucle de audio.

**Gotcha del motor:** el elemento `<video>` corre solo y no sabe nada del sub-bucle, así que se
sale del tramo por su cuenta. Al detectarlo se le mete dentro **de un salto**; corregirlo con la
velocidad de reproducción tardaría segundos y durante ese rato se vería material de fuera.

**Y una carrera latente encontrada por el camino:** los golden frames montaban su escena sin
esperar a que terminara la restauración de sesión, que es **asíncrona**. Si el proyecto activo
traía algo, la hidratación pisaba la escena y el fotograma salía con el círculo de «no hay
capas». Llevaba ahí desde siempre y solo se veía según lo que hubiera dejado el test anterior.

### Velocidad del vídeo ✅ *(2026-07-30)*

Efecto «Velocidad» (`defs/time.ts`, categoría nueva **Tiempo**): acelera o frena el vídeo de la
capa, movido por el sonido o por un LFO. Es el primer efecto de `kind: 'time'` — como las
estelas, se acumula por nodo y su orden en la cadena no significa nada.

**El mando va en OCTAVAS** (0 = natural, +1 = doble, −1 = mitad, ±2 tope): es exactamente el
«positivo acelera, negativo frena» pedido, y no es capricho — la percepción del tempo es
multiplicativa, así que un LFO bipolar balancea entre ×0.5 y ×2 de forma SIMÉTRICA (con un
multiplicador lineal pasaría más tiempo rápido que lento) y la velocidad no puede ser 0 por
accidente (2^x no se anula). Lo que NO hace: ir hacia atrás — `playbackRate` no admite
negativos, y reproducir marcha atrás exige buscar fotograma a fotograma.

**El problema no era de píxeles, era de tiempo.** Con velocidad variable, la posición del vídeo
es la INTEGRAL de la velocidad — historia acumulada. Calculada fotograma a fotograma, el
instante T dependería del camino recorrido: el scrub sin respuesta definida, exportar desde el
segundo 30 rebobinando, preview y fichero separándose sin error. La salida es el **mapa de
tiempo** (`engine/timeMap.ts`): se integra la canción entera UNA VEZ (por trapecio, no por
rectángulo — el error de una rampa crece con la duración) y consultarlo es O(1) y función del
tiempo. Con velocidad 1 la tabla es la identidad exacta: el efecto sin tocar no mueve un
fotograma, y hay un test que lo exige.

**Cómo queda montado en el motor:**

- El mapa vive por nodo (`timeMaps`) con una CLAVE que resume todo lo que cambia la integral:
  efectos de tiempo con sus mandos, tempo, los LFOs *referenciados* (tocar otro no rehace
  nada), la pista y su duración. Si la clave no cambia, no se hace nada.
- Con **LFO** la señal es analítica (paso a paso sobre `lfoSignal`); con **sonido**, la
  envolvente sale del espectrograma offline con la MISMA cuenta que el analizador en vivo
  (`energyOf` + `shapedCurve`, la réplica exacta de `shapedSignal` con las funciones puras de
  `shaping.ts`). El espectrograma se **cachea** (`specCache`): arrastrar un deslizador rehace
  solo la envolvente y la integral, no las doce mil FFTs. Y se trocea con pre-roll de 0,5 s
  descartado — el suavizado del analizador no viaja entre llamadas y sin el calentamiento la
  costura se vería como un bache de energía que no está en la música.
- Mientras se recalcula se conserva la **tabla anterior** (saltar a identidad daría un bandazo
  con cada toque), y el exportador espera `timeMapsReady()` ANTES del primer fotograma — si
  no, el corte entre tabla vieja y nueva quedaría grabado en el fichero.
- `syncVideos`/`seekVideos` pasan el instante y el origen del bucle por el mapa
  (`mappedTimes`) y componen con el sub-bucle: `tramoStart + mod(M(T) − M(bucle), longitud)`.
  El `playbackRate` del elemento usa la velocidad instantánea (`view.speedNow`, publicada por
  `animate`) como BASE de la corrección de deriva: sin eso, un vídeo a ×2 acumularía medio
  segundo de desfase por segundo y viviría saltando.

**Verificado** con el vídeo de colores: ×2 y ×0.5 enseñan el fotograma que toca, a 0 es la
identidad, modulado por LFO y por sonido el mismo instante da el mismo fotograma, y una pasada
secuencial tipo export termina en el mismo fotograma que la consulta directa
(`tests/e2e/video-speed.mjs`). Sin migración: el efecto es un `EffectInstance` normal.

**Gotcha de los tests con vídeo:** los saltos grandes y al azar pueden agotar el plazo de
seguridad de 300 ms de `seekVideos` con la máquina cargada y leer el fotograma ANTERIOR (sale
el color del principio del clip). En el export real no pasa — avanza de 1/30 en 1/30 — así que
se arregla en el test (reintentos de seek), no en el motor.

### Umbral con niveles, Relieve y Calor ✅ *(2026-08-06)*

Tres encargos más antes de abrir la Fase 2. El cuarto de la tanda, **Datamosh, se evaluó y
se dejó fuera a propósito**: el datamosh real es corrupción de códec (borrar I-frames y dejar
que los P-frames arrastren motion vectors ajenos) y en un pipeline de filtros WebGL no existe
acceso a los motion vectors — solo cabría la SIMULACIÓN sobre el ping-pong de las estelas, que
es trabajo de motor, no un filtro. Queda descartado por ahora; si algún día se retoma, es de
la familia de las estelas.

- **Umbral gana NIVELES** (`defs/color.ts`, mismo `type: 'threshold'`, sin migración) — negro,
  blanco y gamma de entrada más una «Suavidad» ajustable, delante del corte de siempre. El
  motivo: el corte solo, sobre una imagen de poco contraste, es un mando nervioso — todo el
  dibujo vive en dos céntimos del deslizador; los niveles estiran antes el histograma y el
  corte trabaja sobre toda su carrera. Y como lo de ENCIMA de la tarjeta se aplica DESPUÉS,
  cualquier efecto puesto sobre el umbral hereda la silueta en blanco y negro: es la manera de
  construir el look "threshold + efecto encima". **Los mandos nuevos tienen default neutro**
  (0 / 1 / 1 / 0.02 — la suavidad que iba cosida en el shader), así que
  `withRegistryDefaults` los completa ESTÁTICOS al cargar y un proyecto viejo se ve idéntico
  sin migración. Gotcha del shader: con la gamma neutra el `pow(l, 1.0)` **se salta con un
  `if`** — no todos los drivers devuelven `l` exacto, y cambiaría un bit el render de
  proyectos guardados.
- **Relieve** (`defs/style.ts`, `type: 'bevel'`) — con **color elegible** para la luz y para
  la sombra (dos `colorParam`; blanco/negro por defecto reproduce el relieve clásico y lo que
  hacía antes de tener color). Bisel e iluminación sobre EL CONTENIDO, no
  sobre el rectángulo: la imagen se trata como un terreno cuya altura es el alfa (más el
  brillo, vía «Interior»), se saca la pendiente con un Sobel de puntos separables (el truco de
  la «Extensión» de Median) y se ilumina con una luz direccional. En un PNG recortado el bisel
  nace en la silueta, y como la altura sale de lo que llega por la cadena, un «Quitar blancos»
  o un «Umbral» por debajo recolocan el bisel sobre el recorte nuevo. El premultiplicado juega
  a favor: `c.rgb` ya lleva el alfa dentro, así que fuera de la silueta la altura es 0 sin caso
  especial. **Límite honesto:** no es un campo de distancias — pasado de ~20 px el filo se
  ablanda en vez de crecer como en Photoshop. «Luz» entra estática pero girarla con un LFO
  lento es una fuente de luz orbitando el contenido.
- **Calor** (`defs/distort.ts`, `type: 'heat'`) — el «Heat Distortion» de After Effects: tres
  octavas de ruido de valor (sobre el `hash21` del preámbulo) forman DOS campos de turbulencia
  ascendente, uno por eje, derivando en direcciones distintas — un solo campo movería los
  píxeles en bloque y parecería temblor de cámara, no remolinos. El tamaño va en píxeles del
  formato y la amplitud se corrige eje a eje, así que los remolinos son redondos en 16:9 y
  en 9:16. **Bordes fijados** (corrección pedida por Hugo el mismo día): el desvío se apaga en
  una rampa del ancho de su propio alcance al acercarse al borde de la capa, con **zona muerta
  de un texel** — sin ella, el píxel del contorno recibía un desvío infinitesimal y el filtro
  bilineal lo convertía en un parpadeo de 1 px en todo el marco. Es el «Pin All Edges» del
  Turbulent Displace de AE: el calor agita el contenido, nunca el encuadre (verificado con
  una capa opaca a sangre: 0 píxeles del marco cambian, 0 se derraman fuera).

**El `RenderContext` gana `songTime`** — el reloj de canción, el mismo de los LFOs. «Calor» es
el primer efecto animado que lo usa: es función pura del instante, así que la preview coincide
con el export, un scrub lo recoloca y exportar dos veces da el mismo fichero (el `time` del
motor, que sigue existiendo para la onda expansiva, no garantiza nada de eso — dos exports
seguidos arrancan con relojes distintos). El precio, asumido: en pausa el aire se congela,
como todo lo demás. Y de ahí un gotcha propio: **«Agitación» y «Ascenso» entran ESTÁTICOS**
(sensibilidad 0) porque la fase es `t·v`, no la integral de `v` — modularlos con el audio
daría saltos de fase en cada golpe. El mando pensado para el sonido es la «Intensidad».

Los tres entran en el golden de shaders propios (`golden-shaders.mjs`): el Umbral con todos
los mandos fuera del neutro y suavidad generosa (deja rampa continua, no blanco/negro puro,
para que los efectos de debajo sigan moviendo el hash), el Relieve sobre el compuesto de
bolas/copias (filos de alfa de sobra) y el Calor de los primeros en aplicarse — que además
vigila el reloj: en el render del test `songTime` vale exactamente 1.0 s.

### Dónde vive el trabajo · pedido para el futuro

**Hecho ahora (2026-07-28):** se pide `navigator.storage.persist()` al arrancar y el panel de
Proyectos **cuenta el resultado sin adornarlo**. Verificado: Chrome con perfil limpio **lo
deniega** (lo concede por heurística: aplicación instalada, favoritos, uso alto), así que el
aviso amarillo será lo normal hasta que Hugo la instale desde el navegador.

**PEDIDO EXPRESAMENTE PARA EL FUTURO — ficheros locales, una CARPETA POR PROYECTO** ⬜

Hugo quiere que cada proyecto viva en un fichero real de su disco, no solo en el navegador.
Le convence la estructura propuesta:

```
Mis proyectos/
  Reel Marzo/
    proyecto.json      ← el montaje. Pequeño: se reescribe en cada autoguardado
    audio.mp3          ← se escribe UNA vez, al cargarlo
    capa-ly3.png       ← idem
    miniatura.jpg
```

**Por qué una carpeta y no un `.arproj` por proyecto:** el `.arproj` lleva TODO dentro. Si se
reescribiera en cada autoguardado, un proyecto con un vídeo de 200 MB estaría escribiendo
200 MB cada vez que se mueve un deslizador. Con la carpeta, el autoguardado solo toca un JSON
de kilobytes y los ficheros pesados se escriben una sola vez. El `.arproj` se queda para lo
que es bueno: **empaquetar y mandar**.

**Lo que hay que resolver antes de construirlo:**

- **El permiso se reconcede en cada sesión** y exige un clic (`showDirectoryPicker` + el
  handle guardado en IndexedDB + `requestPermission`). Habrá un botón «Reconectar carpeta».
  Instalada como aplicación, Chrome suele concederlo sin preguntar.
- **Qué manda si el disco y el navegador discrepan** (editaste en otra máquina, borraste una
  carpeta desde el Finder). Hay que decidir la política, no improvisarla.
- **¿Todos los proyectos van a la carpeta, o solo los que se marquen?**
- Firefox y Safari no tienen la API: se quedan como están, solo en el navegador.

Es una funcionalidad **del tamaño del sistema de proyectos entero**. La respuesta definitiva
sigue siendo la **versión de escritorio (Tauri, Fase 3)**: allí son ficheros normales, sin
permisos ni API del navegador.

### Aplazado a propósito

- **Mapa de degradado** ✅ *(2026-08-08 — ver el encargo 6 más abajo)*. Mapea el brillo de
  cada píxel a una rampa de colores (el duotono de Photoshop). Es **el primer efecto cuyo
  parámetro no es un número**, así que obliga a extender el contrato con tipos no numéricos
  (color/degradado), su control en la interfaz y decidir qué significa modular algo que no es
  un número. Propuesta: los colores no se modulan; sí la mezcla y las posiciones. Abre después
  la puerta a tinte, duotono y reemplazo de color.
- **Distorsión por onda senoidal** ✅ *(2026-09-19, efecto «Onda senoidal»)* — desplazar los píxeles en X según su Y (y viceversa),
  con amplitud, frecuencia y velocidad. Se propuso al interpretar "distorsión de eje"; resultó
  que lo pedido era estirar/aplastar, pero la idea gustó y queda pendiente. El contexto de
  render ya lleva `time`, así que la deriva autónoma ya es posible.
- **Depth map** ❌ — descartado en julio. **Reabierto por Hugo el 2026-09-15**: ahora es el punto
  10 de «Por dónde seguir», con un spike previo.

### El orden de los efectos, resuelto

La pregunta era si el orden debería cambiar el resultado. Se cumplía en un caso de tres:

- **Filtros** — sí cascadeaban, pero **en la dirección contraria a la esperada**. El primero
  de la lista se aplicaba PRIMERO, así que un difuminado puesto encima de un pixelado se
  aplicaba antes y el pixelado se lo comía. Ahora **el de arriba se aplica el último**, igual
  que en el panel de capas: lo de arriba va encima. Dos motivos para invertirlo:
  (1) el propio panel de capas ya usaba esa lectura, y tener dos convenciones opuestas en la
  misma aplicación confunde; (2) los efectos nuevos entran ARRIBA, así que con la convención
  vieja lo que acababas de añadir actuaba *por debajo* de lo que ya tenías.
  Migración **v3 → v4**: se da la vuelta a la cadena guardada, de modo que los proyectos
  existentes se ven EXACTAMENTE igual — cambia lo que ves en el panel, no en la mesa. Los
  presets van aparte (clave `presets:v2`) y se invierten igual.
- **Transformaciones** — se acumulaban con operaciones conmutativas, así que arrastrarlas no
  hacía nada. **Ya no están en la lista**: son propiedad del nodo (bloque «Colocación», arriba
  del panel, sin asa de arrastre). El problema desaparece por construcción.
- **Estelas** — se acumulaban siempre al final. **Ahora su posición parte la cadena en dos**:
  los filtros por encima se aplican a cada fotograma antes de acumularlo; los de por debajo,
  al rastro ya acumulado. Difuminar y luego dejar rastro ya no es lo mismo que dejar rastro y
  difuminarlo entero. Verificado en `tests/e2e/trail-order.mjs`.

### Guardado con selector de carpeta

`showSaveFilePicker` **exige una activación del usuario reciente**, así que el destino se
pide en el propio manejador del clic, ANTES de renderizar. Si se pidiera al terminar un
render de minutos, el navegador lo rechazaría con `SecurityError` justo en los exports que
más cuesta rehacer. Efecto secundario bueno: cancelar no desperdicia el render. Firefox y
Safari caen al método de siempre (carpeta de descargas), y la interfaz lo dice.

**Pendiente relacionado (Fase 2.6):** con el destino elegido de antemano se puede **escribir
el vídeo a disco según se codifica** en vez de acumularlo entero en memoria. Para un vídeo
largo en 4K es la diferencia entre cientos de megas en RAM y ninguno.

**Verificado:** el golden frame con la escena equivalente da un fotograma **pixel-idéntico**
al de antes del refactor (mismo hash `46ca0fa0…`), lo que prueba que el cambio no altera el
render. Después se re-baselinó con una escena que sí ejercita el multi-parámetro. `pnpm check`
en verde (72 tests), los 6 scripts Playwright pasan, y un test e2e nuevo comprueba que un
proyecto v1 real se abre, conserva sus ajustes y se reguarda en el esquema nuevo.

**Cómo queda el modelo.** Un efecto es ahora un objeto autocontenido que declara sus mandos y
qué hace con ellos; el motor solo lee ese contrato. Cada mando tiene `{ base, mod }`, y `mod`
es una **unión discriminada** (`kind: 'audio'`) con un solo miembro por ahora: ese es el hueco
por el que entran LFO (1.4) y keyframes (Fase 3) **sin volver a migrar el documento**, que era
el coste que había que evitar.

**Decisiones que conviene no deshacer:**

- **Una migración no puede leer el registro de efectos.** `migrations.ts` lleva su propia
  tabla `V1_PARAM_KEY` escrita a mano y congelada. Si mirase el registro de hoy, renombrar un
  parámetro mañana rompería la migración de ayer.
- **Los mandos que una versión nueva añade a un efecto existente entran ESTÁTICOS**
  (sensibilidad 0), no con la reacción recomendada. Abrir un proyecto guardado no puede
  cambiar cómo se ve. Lo mismo al aplicar un preset antiguo.
- **Los presets también se migran** (`migrateEffectChain`): viven en localStorage aparte del
  documento y, sin esto, dejarían de aplicarse sin dar ningún error.
- Los filtros que giran o zooman alrededor de un punto se anclan al centro **en cada
  fotograma**, no al crearse. Antes, cambiar de formato dejaba el pivote en el centro viejo.

### Sobre el idioma *(decidido en la Fase 1)*

El código **nuevo** (`effects/types.ts`, `registry.ts`, `defs/*`) va en inglés. La traducción
del resto **no** se hizo en esta pasada a propósito: mezclar un cambio arquitectónico con el
renombrado de ~7.000 líneas produce un diff imposible de revisar y, si algo se rompe, impide
saber cuál de las dos cosas fue. Queda como **pasada propia y mecánica** — sin cambio de
comportamiento, verificable entera con `pnpm check` + golden frame — a hacer antes de abrir
el repo. Ojo: los comentarios son lo más valioso del proyecto (documentan gotchas ganados a
pulso); traducirlos pide cuidado, no una sustitución automática.

## Fase 2 — Calidad · ✅ **cerrada salvo la 2.10** (2026-08-07)

| | Tarea | Estado |
|---|---|---|
| 2.1 | **Calidad de previsualización** (25/50/100 %) + HUD de fps | ✅ adelantado a la Fase 1 |
| 2.2 | FFT 4096, bandas logarítmicas, **una sola lectura del analizador por fotograma** | ✅ ver «El motor de audio» abajo |
| 2.3 | Auto-gain por LUFS + offset de calibración de latencia audio↔visual | ✅ las dos mitades |
| 2.4 | Spectral flux para onsets ✅ · cuantización a beat ⬜ *(no se llegó a pedir; el flujo era lo que fallaba)* | 🟡 |
| 2.5 | Análisis offline a **Web Worker** | ✅ |
| 2.6 | Export: GPU (#7, #8), `webglcontextlost` (#10), **secuencia PNG** y **códecs sondeados** ✅ · alfa ❌ *(el navegador no puede)* | ✅ |
| 2.7 | Benchmark de coste por efecto (ms/frame) | ✅ 2026-08-07 |
| **2.8** | **Higiene de rendimiento de la interfaz** — hueco detectado al planificar la fase | ✅ 2026-08-07 |
| **2.9** | **Encargos rápidos**: renombrar capas con doble clic · efecto Sombra paralela | ✅ 2026-08-07 |
| **2.10** | **Parámetros que no son números** — desbloquea el mapa de degradado y las Bolas con carácter | ✅ 2026-08-08 |
| **2.11** | **Sacar una capa de un grupo arrastrándola** — encargo del 2026-08-08 | ✅ 2026-08-08 |
| **2.12** | **Efecto Echo** (copias en instantes pasados, al estilo del de After Effects) — encargo del 2026-08-08 | ✅ 2026-08-09 |

### El motor de audio ✅ *(2026-08-07)*

El techo número uno del documento, levantado. Seis pasos, cada uno con su commit y su
test; el fotograma de referencia se aceptó de nuevo dos veces, revisándolo antes.

- **Una lectura del analizador por fotograma.** `getEnergy` pedía el espectro en cada
  llamada, o sea una vez por MANDO: veinte efectos de dos mandos eran cuarenta copias de
  los bins por fotograma, y el coste crecía justo con lo que se quiere escalar. Ahora se
  cachea con un testigo que `step` invalida. `tests/e2e/analyser-reads.mjs` cuenta las
  llamadas reales, porque una regresión aquí no rompe nada: solo bajan los fps.
- **Ventana de 4096.** Con 1024 cada bin cubría ~43 Hz y un bombo (60 Hz) caía en el
  mismo sitio que un bajo (80 Hz): inseparables por construcción. Ahora ~10,8 Hz por bin.
  El tamaño ya no está escrito dos veces — `audio.ts` lo importa de `fft.ts`—, así que
  que el análisis en vivo y el offline se separen es imposible, no una cuestión de
  disciplina. **El detector de tempo conserva a propósito su ventana de 1024**: un onset
  se localiza en el tiempo y alargar la ventana emborrona justo eso.
- **Bandas en octavas.** Los bins se reparten por igual en hercios, pero la música se
  reparte por octavas: la última octava se llevaba la mitad de los bins, casi vacía, y
  arrastraba hacia abajo cualquier banda ancha. Cada bin pesa ahora lo que ocupa en
  octavas, del trozo que de verdad cae dentro de la banda. La cuenta vive en `bands.ts`,
  fuera de `audio.ts`, para poder comprobarla sin navegador.
- **El espectro de la interfaz promedia sus bins.** En eje logarítmico la parte alta mete
  decenas de bins en un píxel; dibujar el del centro no era enseñar el espectro sino
  muestrearlo al azar. Ahora la curva y la medida son la misma cuenta.
- **Análisis offline en un Web Worker.** Medido con un tema de 4 minutos: el hilo
  principal pasa de bloquearse **596 ms a 0**. Además el worker se queda las muestras, así
  que desaparece el `toMono` de la canción entera que se pagaba en CADA arrastre de la
  cabeza. Desaparece también el troceo con pre-roll: ya no hay costuras que disimular.
- **Los 46 ms de retraso, fuera.** La ventana del analizador termina en el instante
  actual, así que su centro cae media ventana antes y el visual reaccionaba tarde — 11,6 ms
  con 1024, 46 ms con 4096. Se corrige por las dos mitades a la vez: la ventana offline va
  centrada, y en vivo un `DelayNode` retrasa lo que sale por los altavoces. El tiempo de
  canción en vivo resta esa latencia, o los LFOs de la preview irían 46 ms por delante de
  los del export.

### Auto-gain por sonoridad ✅ *(2026-08-07)*

Se mide la sonoridad integrada de la pista (LUFS, ITU-R BS.1770: ponderación K y las dos
puertas) y se corrige hasta −14 LUFS con tope de ±12 dB. Se corrige la **señal de
modulación**, nunca el volumen de reproducción.

**El error que costó la primera versión, para no repetirlo:** sumar la corrección al
resultado de `energyOf` EMPEORA las cosas. Los valores del analizador van recortados entre
−100 y −30 dB, así que en un tema fuerte los bins graves ya saturan y sumarles algo no sube
nada, mientras que en el flojo sí. Medido: las dos pistas acababan más separadas que sin
corregir. Lo correcto es DESPLAZAR la ventana de decibelios (`minDecibels`/`maxDecibels` y
sus equivalentes offline), de modo que cada pista se mida donde de verdad vive.

Resultado medido: dos grabaciones separadas 11,1 dB reciben −5,4 y +5,7 dB y acaban dando
0,28100 y 0,28096.

**Aproximación declarada:** se mide sobre la mezcla a mono, no canal a canal. El sesgo es el
mismo en todas las pistas y se va al compararlas; no sirve para certificar contra R128.

**A la vista y apagable** *(2026-08-07)*. Al principio la corrección se aplicaba sin que se
viera por ninguna parte: cambiaba la reacción de todos los efectos y no había forma de saber
cuánto ni de quitarla — indistinguible de un fallo. El panel de audio enseña ahora la
sonoridad medida y los dB que se están corrigiendo, con su interruptor.

El ajuste vive en el **documento** (migración v8 → v9), no en las preferencias de la
aplicación: cambia el resultado del render, así que si dependiera de la máquina el mismo
`.arproj` exportaría vídeos distintos en dos ordenadores. Los proyectos anteriores llegan con
él ACTIVADO — excepción consciente a la regla de que abrir un proyecto no cambia cómo se ve,
porque la corrección ya venía aplicándose a todo y apagarla ahora no restauraría el aspecto
original, solo crearía un tercer comportamiento.

**Gotcha:** la corrección entra en la clave de las cachés del espectrograma y del mapa de
tiempo. Sin eso, apagar el interruptor no surtía efecto en la velocidad del vídeo hasta
cambiar de pista.

### Robustez del export ✅ *(2026-08-07)*

Los tres defectos de la tabla de la sección 4, todos ellos de los que muerden a mitad de un
render largo: validación de `formato × escala` contra el tope de la tarjeta (#7), el aviso
del tope que estaba congelado desde el primer render (#8), y `webglcontextlost`, que dejaba
la aplicación indistinguible de colgada (#10).

**Lección del test:** la primera versión comprobaba que el aviso enseñara el número correcto
y no servía de nada — el valor de reserva coincide con el de esta tarjeta, así que el código
defectuoso acertaba por casualidad. Un test tiene que probar el MECANISMO cuando el valor
puede acertar por accidente.

**Decisión de partida:** se aceptó que los proyectos guardados dejaran de verse igual. Sin
esa licencia, la mitad de esto habría exigido una migración que conservara el
comportamiento viejo — cara y solo aproximada. El tag `v0.01` es la red que lo permitió.

### 2.8 — Higiene de rendimiento de la interfaz ✅ *(2026-08-07)*

La sección 3 listaba cinco problemas y la fase solo recogía el primero. De los otros tres,
**dos eran reales y el tercero ya no existía**:

**El reconciliado iba al ritmo de los deslizadores** ✅. `syncLayers` —crear y destruir
contenedores, cargar medios, rehacer cadenas de filtros, recolocar máscaras— se disparaba en
cada cambio del store, y arrastrar un mando produce un `layers` nuevo ~60 veces por segundo.
Ahora el lienzo se suscribe a una HUELLA de la estructura (`structuralKey`) en vez de a
`layers`: medido, 60 tics de deslizador pasan de **60 reconciliados a 0**. Y de paso el
componente deja de renderizarse en cada tic.

La huella se construye QUITANDO (`params` y `transform`) y no listando los campos que mira el
reconciliado. Enumerarlos sería correcto hoy y una trampa mañana: el día que un nodo ganara un
campo y nadie lo añadiera aquí, el motor dejaría de enterarse de ese cambio y el fallo sería
invisible. Quitando, cualquier campo futuro entra solo, y como mucho se reconcilia de más.

**Un `requestAnimationFrame` por componente** ✅. Ahora hay un reloj central (`ui/clock.ts`) al
que se suscriben `Spectrum`, `ResponseScope`, `Timeline`, `EffectsPanel` y `PreviewQuality`.
Medido con cuatro efectos y las tarjetas desplegadas: **28 medidores dibujando, 1 solo bucle**
(antes: 58 bucles por fotograma). Arregla además un defecto sutil — con bucles sueltos, el
espectro y el osciloscopio de la MISMA tarjeta podían enseñar dos instantes distintos de la
misma señal. El bucle se para solo cuando no queda nadie mirando.

**El historial NO clonaba el árbol** ❌ *(la afirmación estaba desactualizada)*. `snapshot()`
guarda una REFERENCIA a `layers`, y las escrituras van por `mapNode`, que rehace solo el
camino hasta el nodo tocado y reutiliza el resto: el *structural sharing* ya existía. El tope
`MAX_HISTORY` también está desde la Fase 0. No había nada que arreglar.

### Encargos pedidos el 2026-08-07 · análisis de viabilidad

Seis peticiones, valoradas contra el código de hoy. **Lo importante no es cada una por
separado: tres de las seis chocan contra el MISMO muro**, y ese muro es el que conviene
tirar primero.

#### Ya está hecho: el LFO aleatorio ✅

`wave: 'random'` existe desde la 1.4 (`lfo.ts`): un valor por ciclo, sostenido, con el salto
justo en el golpe. Y no sale de `Math.random()` sino de un hash FNV-1a sembrado con el id del
LFO, así que el mismo proyecto se ve igual en cada carga y en cada máquina.

Lo que sí falta y es barato: una variante **suavizada** (interpolar entre los valores del hash
en vez de saltar) para tener deriva orgánica además de saltos secos.

#### 1 · Editor visual de LFO ⬜ — *va con los keyframes, no antes*

**Viable, con una condición innegociable:** la curva dibujada tiene que seguir siendo una
FUNCIÓN del tiempo de canción, evaluable en cualquier instante sin estado. Es lo que hace que
pausar no desincronice, que un scrub caiga donde debe y que el export coincida con la preview.
Una curva guardada como lista de puntos e interpolada cumple; un editor que "reproduzca" la
curva con estado propio rompería las cuatro garantías de golpe.

**Por qué NO va ahora:** dibujar y arrastrar una curva con sus manejadores es exactamente la
misma maquinaria de interfaz que piden los **keyframes y la línea de tiempo** de la Fase 3.
Construirla dos veces sería el error caro. Van juntos, y con eso el editor sale casi gratis
la segunda vez.

Coste solo: bloque grande. Coste compartido con keyframes: la mitad.

#### 2 · Efecto «Blop» de TouchDesigner ⬜ — *falta aclarar qué es*

No hay ningún operador llamado «Blop» en TouchDesigner, así que hay dos lecturas y el coste
cambia por completo entre una y otra:

- **Si es el look de gotas que se funden** (metaballs / lava lamp): probablemente se puede
  hacer **hoy y sin escribir nada**, encadenando lo que ya existe — Difuminar + Umbral (que
  entró el 2026-08-06) y, si se quiere que respire, Estelas por debajo. Difuminar junta las
  manchas, el umbral las corta en siluetas limpias, y de ahí sale el fundido orgánico. Sería
  un PRESET, no un efecto.
- **Si es geometría de metaballs de verdad** (esferas implícitas que se fusionan en 3D):
  es un efecto que CREA contenido, no que transforma píxeles, así que cae del lado de las
  capas generativas — una fase entera.

**Hace falta una referencia visual antes de estimarlo.**

#### 3 · Renombrar capas con doble clic ✅ *(hecho el 2026-08-07)*

**El store ya lo sabe hacer:** `renameLayer` existe (`useStore.ts:823`), con su entrada de
historial y su coalescencia por nodo. **No lo llama nadie.** Falta solo el doble clic y el
campo en el panel de capas.

Lo otro que se pide —nombres «Capa 1, Capa 2»— es un cambio de una línea: hoy el nombre sale
del fichero (`imageName.replace(...)`), que para una imagen está bien pero deja a los grupos y
a las formas sin nombre razonable.

**Hecho.** Doble clic abre un campo en su sitio (no un diálogo: renombrar se hace en rachas),
Enter confirma, Esc descarta y un nombre vacío se rechaza. Los nombres por defecto pasan a ser
«Capa 1», «Capa 2»… y «Grupo 1», «Grupo 2»…; el del fichero se conserva en `imageName`.

**Regla de la numeración:** es el MÁXIMO usado + 1, no un contador que solo sube. Renombrar la
«Capa 3» libera su número y la siguiente vuelve a llamarse así. Lo que un nombre tiene que
garantizar es que no haya dos iguales en el panel, y eso se cumple; un contador que no
reutilizara nunca exigiría guardarlo en el documento, con su campo y su migración, para evitar
algo que no molesta a nadie.

#### 4 · Sombra paralela ✅ *(hecho el 2026-08-07)*

`DropShadowFilter` **ya está instalado** en `pixi-filters` y sin usar, con exactamente los
mandos pedidos (distancia, ángulo, desenfoque, color, alfa). Desde la Fase 1 un efecto es un
objeto de ~20 líneas, y el mando de color ya tiene su control (`control: 'color'`).

Único matiz real: la sombra se dibuja sobre la SILUETA, así que sobre un vídeo sin canal alfa
no hay nada que proyectar. Se resuelve poniéndola encima de un «Quitar blancos/negros», que es
la misma lógica que ya documenta el efecto Relleno.

**Hecho** (`defs/style.ts`). Distancia, ángulo, tamaño, opacidad y color, todos modulables como
cualquier mando. Va en **ángulo y distancia** en vez de desplazamiento en X e Y: mover una
sombra se piensa como «de dónde viene la luz», y con dos ejes hay que resolver a mano una
trigonometría cada vez que se quiere girar sin cambiar la distancia.

**Sigue siendo verdad el matiz de la silueta:** sobre un vídeo opaco no hay nada que proyectar,
porque el rectángulo entero es la figura. Se resuelve poniendo un «Quitar blancos/negros» por
debajo, igual que con el efecto Relleno.

#### 5 · Bolas con un carácter en vez de la esfera ✅ *(hecho el 2026-09-12 — ver «Bolas con carácter» más abajo)*

**Viable, y es la petición que más arrastra.** Hoy «Bolas» sombrea la esfera por
procedimiento dentro del shader; poner un carácter exige rasterizar el glifo a un lienzo,
subirlo como textura y muestrearlo como sello. Eso es mecánica conocida.

Lo que NO es mecánica conocida, y es el motivo de que no sea barato:

- **El carácter es un parámetro que no es un número.** Todo el contrato (`ParamState`,
  persistencia, migraciones, modulación) está construido sobre números. Es el mismo bloqueo
  del mapa de degradado, ya identificado en «Aplazado a propósito».
- **La fuente vuelve el proyecto irreproducible.** Si se guarda «Helvetica» y se abre en otra
  máquina, el vídeo exportado sale distinto. Es literalmente el primer problema de la lista de
  las capas generativas, y aquí aparece por adelantado. Salidas: restringirse a un puñado de
  fuentes embebidas, o embeber el fichero en el proyecto.
- **Cuándo se re-rasteriza.** Un glifo que cambia de tamaño cada fotograma no puede volver a
  dibujarse cada fotograma; hay que sellar una vez y escalar la textura.

Coste: un bloque, DESPUÉS de la 2.10. Si se quiere algo parecido ya, el filtro `ascii` está
instalado y sin usar — pero dibuja un juego fijo de caracteres por brillo, no deja elegir uno.

#### 6 · Mapa de degradado ✅ *(hecho el 2026-08-08)*

Hecho, y con él la 2.10 deja de ser infraestructura sin estrenar. `defs/color.ts`,
`type: 'gradientMap'`.

**Cómo llega la rampa al shader: por una TABLA DE CONSULTA** (`engine/rampLut.ts`), una textura
de 256×1 que se muestrea con el brillo del píxel. La alternativa —las paradas como uniformes—
obligaba a meter un máximo de paradas dentro del shader y a recorrer la lista por cada píxel;
con la tabla es UNA lectura, el número de paradas deja de importar y la interpolación entre
escalones la hace el hardware.

**Tres cosas de la tabla que conviene no deshacer:** se redibuja solo cuando cambian las
paradas, y se compara por una FIRMA de texto y no por identidad de objeto (el store entrega un
array nuevo en cada edición: comparando referencias se rehace la textura en cada fotograma); se
reutiliza el mismo lienzo y la misma textura en vez de crear otras (una textura nueva por
cambio deja la anterior huérfana en la GPU, y arrastrar una parada son sesenta cambios por
segundo); y la coordenada vertical del muestreo es **0.5**, el centro del único texel de alto —
con 0.0 se muestrea el borde y el filtrado lineal mete medio texel de fuera.

**La fábrica de shaders admite ahora texturas propias** (`makeShader({ textures })`), que era
lo único que le faltaba y que las Bolas con carácter van a necesitar igual. `ShaderFilter`
las destruye al morir: `Filter.destroy()` NO destruye las texturas que se le pasan, igual que
`Sprite.destroy()` — el mismo gotcha que ya costó una fuga de GPU en la Fase 0.

**Y una medida que conviene tener escrita:** añadir CUALQUIER filtro en su valor neutro (brillo
a 1, contraste a 1, invertir a 0, este con la mezcla a 0) cambia ~369 componentes de la imagen
en **±1**. No es del des-premultiplicado —los píxeles que bailan son opacos— sino del pase de
render de más: con filtro, la capa se dibuja a una textura intermedia y se compone después, y
cada paso cuantiza a 8 bits por su cuenta. Un test que exija identidad EXACTA con un filtro
neutro está pidiendo algo que no cumple ningún filtro del proyecto.

**Verificado:** `tests/e2e/mapa-degradado.mjs` (18 comprobaciones) prueba el camino entero de
la 2.10, no solo el shader: que el mando nace como rampa, que editarlo cambia la imagen, que
darle la vuelta a dos paradas también, que con la mezcla a 0 devuelve la entrada, que el panel
dibuja el editor y NO el bloque de modulación, y —lo que de verdad importa— que la rampa
**sobrevive a guardar y recargar** con sus paradas exactas. El efecto entra además en el golden
de shaders propios, que era el único sitio donde no se vigilaba nada con textura; el
re-baseline se revisó comparando el mismo fotograma con la mezcla a 0 y a 0.75: **misma
geometría exacta**, solo cambia el color.

Abre ahora tinte, duotono y reemplazo de color casi gratis.

<details>
<summary>El análisis de antes de hacerlo</summary>

Ya estaba en «Aplazado a propósito» como pedido explícitamente. Sigue siendo el candidato
número uno de los seis, porque **no es un efecto más: es el que obliga a tirar el muro**.

Comprobado: `ColorGradientFilter` está instalado pero **NO sirve** — pinta un degradado
posicional (lineal/radial/cónico) sobre la imagen, no mapea el BRILLO de cada píxel a una
rampa. El mapa de degradado hay que escribirlo, sobre la fábrica de shaders de la Fase 1.

Lo que hay que decidir antes: **qué significa modular una rampa**. La propuesta que ya está
escrita en el documento sigue valiendo — los colores no se modulan; sí la mezcla y las
posiciones de las paradas.

</details>

### Cierre de la Fase 2 ✅ *(2026-08-07)*

**Golpes por flujo espectral (2.4).** El modo golpe miraba la energía contra su media, y eso
confunde un ataque con un pasaje fuerte: un pad que entra y se sostiene disparaba igual que
una caja, y dentro de un pasaje ya alto los golpes dejaban de destacar. Ahora mira cuánta
energía APARECE respecto al instante anterior. El e2e prueba los tres casos que separan un
criterio del otro, incluido el que el viejo perdía: un golpe dentro de un pasaje ya fuerte.

La **cuantización a compás** queda pendiente y sin fecha: es un ajuste nuevo en el documento
(con su migración y su control) y lo que estaba roto era la detección, no el encaje rítmico.

**Coste por efecto (2.7).** Se mide APAGANDO, no cronometrando: la GPU es asíncrona, así que
un `performance.now()` alrededor de cada filtro mediría lo que cuesta encolar el trabajo, no
hacerlo. Se dibuja la cadena entera, se redibuja sin un efecto, y la diferencia es su coste;
cada tanda acaba leyendo un píxel, que obliga a la GPU a terminar. Medido en 1080×1080:
Difuminar 37 ms, Bolas 7,3, Granulado 3,9, Pixelar 3,2 — suman los ~51 ms que explican los
17 fps del contador, y que las dos medidas cuadren es la señal de que el método mide lo que
dice.

**Códecs (2.6).** No hay lista fija: se le pregunta al navegador con `isConfigSupported` y se
ofrece lo que conteste. En esta máquina salen **H.264 (MP4), VP9 y AV1 (WebM)**; HEVC no, y
ProRes tampoco — que es exactamente por lo que no se podían prometer. El contenedor arrastra
el códec de audio (AAC no va en WebM; ahí, Opus) y la extensión del fichero. Cada códec
ofrecido se exporta de verdad en el test y se comprueba la firma del contenedor: una respuesta
afirmativa del codificador no garantiza que el camino entero funcione.

**Vídeo con alfa ❌ — y no por falta de trabajo.** El alfa en WebM va como un flujo VP9 aparte
y el codificador de Chrome rechaza `alpha: 'keep'`. Se comprueba en tiempo de ejecución (para
que el día que lo admita aparezca solo) y, mientras tanto, la interfaz remite a la **secuencia
PNG**, que lleva transparencia de serie y es lo que piden After Effects y Resolve. O sea que la
necesidad está cubierta; lo que no está es esa casilla concreta.

### 2.10 — Parámetros que no son números ✅ *(hecho el 2026-08-08)*

Tres de los seis encargos chocan aquí: el mapa de degradado necesita una **rampa** (una
estructura, no un número), las Bolas con carácter necesitan un **texto**, y el editor visual de
LFO necesita guardar una **curva**. Hoy `ParamState` es `{ base: number, mod }` y de ahí cuelgan
la persistencia, las migraciones y toda la modulación.

La Fase 1 ya salvó el primer escalón: `ParamDef` admite `control: 'color'` y el panel dibuja un
pozo de color, pero el valor **sigue siendo un número** (`0xRRGGBB`), así que ni el esquema ni
las migraciones se enteraron. Ese truco no estira a una rampa ni a un texto.

Hacer este trabajo UNA vez convierte los encargos 5 y 6 en efectos normales. Hacerlo dentro de
cada uno significaría hacerlo dos veces y mal.

**Cómo quedó.** `ParamState` es ahora una unión DISCRIMINADA —`NumberParam | RampParam |
TextParam`—, igual que `Modulation` desde la 1.4 y por el mismo motivo: el cuarto tipo (una
curva dibujada, para el editor visual de LFO) entra por el mismo hueco sin volver a migrar el
documento. **Migración v9 → v10.**

**Ni las rampas ni los textos se modulan, y es una decisión.** Qué significa que un COLOR siga
al bombo no tiene una respuesta buena. Lo que sí se modula es todo lo que RODEA a la rampa —la
mezcla, el desplazamiento, el contraste— y eso son mandos numéricos normales. O sea que
«modular un degradado» no ha necesitado nada nuevo: se hace con números, como siempre.

**Tres decisiones que conviene no deshacer:**

- **`ParamValues` sigue siendo solo de números, y lo que no lo es llega por un CUARTO
  argumento** (`apply(filter, values, ctx, statics)`). Ensanchar `ParamValues` a una unión
  habría obligado a los ~35 efectos existentes a estrechar un tipo solo para leer un
  deslizador; con el argumento de más, una función puede ignorar los parámetros del final y el
  coste para los efectos que ya existían fue **cero ediciones**. `StaticParams` es una fachada
  con métodos (`ramp(key)`, `text(key)`) y no el objeto en crudo, para que el efecto reciba
  siempre una rampa usable y no tenga que tratar el caso «no está».
- **Los canales de colocación se tipan como `NumberParam`, no como `ParamState`.** Una posición
  o una opacidad no van a ser nunca una rampa, y declararlo evita que el motor entero compruebe
  el tipo de algo que solo puede ser un número.
- **El discriminante lo pone `normalizeParam`, que corre en CADA carga, no la migración.** Un
  `.arproj` traído de otra máquina puede decir ser de la v10 y llegar sin él. Escribirlo en los
  dos sitios sería la misma regla dos veces, y la copia de la migración es la que se quedaría
  vieja.

**Lo que cazó el fotograma de referencia, que es justo para lo que está.** Al principio un
mando no numérico se SALTABA en `paramValues`, así que la clave desaparecía del mapa y el
filtro recibía `undefined` — un fallo que no da ningún error y solo se ve en la imagen. El
golden lo enseñó de inmediato porque monta su escena escribiendo en el store A MANO, saltándose
la normalización. Dos arreglos, y los dos hacían falta: el motor rellena ahora con el valor
neutro en vez de dejar el hueco (que es también la red para un `.arproj` mal formado), y los
tests que escriben params a su aire (`golden-frame`, `golden-shaders`, `video-speed`, `lfo`,
`golpes`, `capas-sombra`) llevan el discriminante puesto. **El código de la aplicación no
estaba afectado** — todo lo que construye params pasa por `defaultParamState` o por las
migraciones—, pero la red se queda.

**Verificado:** `pnpm check` (215 tests, 12 nuevos entre `normalizeStops`, `cloneParam` y el
salto v9 → v10), los **dos golden frames con el mismo hash de siempre** (`511a1cc1…` y
`b488d654…`: la unión discriminada no mueve un píxel) y los 20 e2e. El e2e de migración
comprueba además que un proyecto de la v1 se **reguarda** con el tipo puesto en cada mando y en
cada canal de colocación: si saliera sin él, el fichero quedaría a medio camino y la carga
siguiente tendría que adivinarlo.

**Todavía no se ve nada.** Es infraestructura: el primer cliente es el mapa de degradado, que
es además quien dirá si el contrato está bien planteado.

### Encargos pedidos el 2026-08-08 · qué estaba hecho y qué entra nuevo

Ocho peticiones. **Seis ya estaban contempladas** (dos hechas, cuatro en el plan) y **dos son
nuevas**, que entran arriba como 2.11 y 2.12. Se anota también lo que ya estaba hecho, porque
lo que hace falta ahí no es construir sino enseñar dónde está.

**Ya hecho — no hay trabajo pendiente:**

- **Renombrar capas con doble clic**, con nombres por defecto «Capa 1, Capa 2…» ✅ (2.9,
  2026-08-07). Ver el análisis del 2026-08-07 más arriba.
- **Sombra paralela** con opacidad, color, distancia y tamaño ✅ (2.9, 2026-08-07). Lleva
  además **ángulo**, y va en ángulo + distancia en vez de desplazamiento X/Y a propósito.
- **LFO aleatorio** ✅ (1.4). `wave: 'random'` da un valor por ciclo, sostenido, con el salto
  justo en el golpe, y sale de un hash sembrado con el id del LFO — no de `Math.random()`—,
  así que el proyecto se ve igual en cada carga. Lo único que sigue faltando ahí es la
  **variante suavizada** (interpolar entre los valores del hash para tener deriva orgánica en
  vez de saltos secos): es barata y no depende de nada.

**Ya en el plan, sin cambios:** el **editor visual de LFO** (Fase 3, junto a los keyframes: es
la misma maquinaria de dibujar y arrastrar curvas, y construirla dos veces sería el error
caro), el **mapa de degradado** y las **Bolas con carácter** (los dos detrás de la 2.10), y el
**Blop de TouchDesigner**, que sigue esperando una referencia visual para poder estimarse.

#### 2.11 · Sacar una capa de un grupo arrastrándola ✅ *(hecho el 2026-08-08)*

**Estaba medio hecho, y eso cambió el tamaño del trabajo.** `moveNode` extrae e inserta en
cualquier punto del árbol desde la Fase 0; lo que faltaba estaba entero en la interfaz.

**La ambigüedad del final del grupo.** Debajo de la última fila de un grupo hay UN hueco de
pantalla que significa varios sitios distintos del árbol —dentro del grupo, dentro del abuelo,
en la raíz— y sin poder elegir entre ellos, todo destino de esa lista volvía a caer dentro.
Se resuelve como en cualquier árbol con arrastre: **con la posición horizontal**. La sangría a
la que sueltas elige el nivel y el objetivo pasa a ser el ANCESTRO que vive en ese nivel
(`resolveDropLevel`, en `tree.ts` y con sus tests: es función pura de las filas y no necesita
navegador). El nivel se recorta al rango posible, así que el ratón puede salirse de la lista
sin que el destino deje de ser válido.

**El detalle de maquetación que era el problema de verdad:** la fila llevaba el sangrado como
`marginLeft` propio, así que el trozo de la izquierda —justo por donde hay que arrastrar para
sacar la capa— **no le pertenecía a nadie** y no recibía el `dragover`. El único nivel que no
se podía señalar era exactamente al que se quiere ir. Ahora la fila es una banda de ancho
completo (`.layer-row`) y el sangrado se lo queda la caja de dentro.

**Dos decisiones que conviene no deshacer:**

- **La guía se pinta en la fila del RATÓN, no en la del destino.** Al sacar una capa el
  destino sube al abuelo, pero el cursor sigue abajo; llevarse la línea allí arriba se lee
  como que el panel ha dejado de responder. La línea se corre a la izquierda (`--drop-shift`)
  con un punto en su extremo, que es lo que enseña el nivel.
- **El destino se descarta por el nodo RESUELTO, no por la fila.** Antes se ignoraba el
  `dragover` de la fila que se estaba moviendo, y eso volvía imposible el gesto natural: pasar
  el cursor por el hueco de la propia capa, corrido a la izquierda, es justo como se la saca.

**La franja del final de la lista** (`.layer-drop-root`) significa siempre «abajo del todo, en
la raíz». Apunta al último nodo raíz con `after` — **no** a `targetId: null` como se había
anotado aquí, porque eso inserta ARRIBA de la pila y la franja está abajo. Solo existe mientras
se arrastra: el resto del tiempo sería un hueco muerto.

**Y una afirmación de este documento que era falsa:** se dijo que con un solo grupo en la pila
un hijo suyo «no tiene ningún objetivo válido y no puede salir». Sí lo tenía — el cuarto
inferior de la fila del propio grupo—, solo que era una franja de pocos píxeles que además
comparte sitio con «dentro, abajo». La franja no arregla un imposible, arregla que fuera
imposible de ENCONTRAR.

**Verificado:** `pnpm check` (203 tests, 6 nuevos de `resolveDropLevel` y `lastRootId`), los
dos golden frames con el mismo hash (no se toca el motor) y los 20 e2e, uno nuevo
(`tests/e2e/sacar-de-grupo.mjs`) que despacha los eventos de arrastre a mano porque lo que se
prueba ES la coordenada — el `dragTo` de Playwright suelta en el CENTRO del destino, que es
justo el punto en el que este arreglo no cambia nada. **Comprobado que falla al desactivar la
resolución por nivel**, para que no acierte por accidente.

#### 2.12 · Efecto Echo ✅ *(hecho el 2026-08-09, rehecho el mismo día)*

Cierra la Fase 2. `defs/trail.ts`, `kind: 'echo'` — vive con las estelas porque comparte
familia (se acumula por nodo y su orden en la cadena no significa nada) pero hace lo contrario:
la estela emborrona, el eco enseña la capa entera y nítida.

**Se hizo dos veces, y la primera estaba mal.** La versión inicial recolocaba la textura de
AHORA donde la capa ESTUVO: solo retrocedía la colocación, y solo si el movimiento venía de un
LFO. Con el audio las copias se apilaban, los efectos no retrocedían y un vídeo enseñaba el
mismo fotograma en todas. Yo mismo había reducido el alcance a la colocación en el análisis
previo, lo escribí aquí como «lo mínimo útil» y no lo volví a consultar. Lo pedido era otra
cosa: **cada copia es lo que la capa FUE**, con sus efectos como estaban modulados entonces y
el fotograma de vídeo que enseñaba.

**Cómo funciona ahora: no recalcula el pasado, lo ARCHIVA.** Cada `spacing` segundos se guarda
en un anillo cómo quedó la capa ya compuesta, y cada copia dibuja la instantánea que le toca.
Eso hace que el eco reproduzca con retraso *todo* lo que hizo la capa sin ningún caso especial
— la reactividad al audio sale gratis justamente porque nadie la está recalculando.

**El precio, que es real:** esto sí es historia acumulada, y rompe la regla de «el mismo
instante da el mismo fotograma» que cumple el resto del motor. Tras un salto de la cabeza
lectora el eco tarda `pasos · spacing` en rellenarse, y al exportar un fragmento que empieza
tarde hay que dibujar en silencio ese mismo rato antes (`preRollEcho`). Lo que sí se mantiene
—y es lo que hace reproducible un export— es que la misma SECUENCIA dé el mismo resultado. El
pre-roll usa el espectro del primer instante del rango en vez del que sonaba entonces: alargar
el espectrograma hacia atrás obligaba a reindexar el bucle de export entero, y el desajuste dura
décimas de segundo.

En memoria cuesta una textura del tamaño de la mesa por paso (~4,6 MB a 1080×1080), y se crean
solo las que se usan: un eco de tres pasos paga tres, no doce.

**Tres fallos por el camino, los tres invisibles para un test de «cambió la imagen»:**

- **Las copias salían perfectamente colocadas y perfectamente invisibles.** El holder colgaba
  DENTRO del contenedor de la capa, y las copias muestran instantáneas de ese mismo contenedor:
  archivar una nueva ponía como fuente la textura que se estaba escribiendo. Bucle de
  realimentación, y WebGL lo resuelve devolviendo transparente. El holder es ahora hermano.
- **El eco se dibujaba detrás de TODAS las capas, no detrás de la suya.** La pila se ordena por
  `zIndex` (`nodes.length - i`) y no por el índice en el padre, así que colocar el holder con
  `addChildAt` no servía de nada: acababa con zIndex 0, al fondo. Ahora va a media unidad de su
  capa.
- **Y un fallo del TEST que no era un fallo del código:** «poner las copias delante» no cambiaba
  ni un píxel. No era el orden: componer dos figuras del MISMO color plano da exactamente el
  mismo resultado en cualquier orden — sale de la propia fórmula del alfa. Se comprueba ahora
  con las copias teñidas, que es cuando el orden es observable.

**El giro por paso se quitó** (pedido): era un adorno, no retardo. La escala por paso se queda,
para el túnel.

**Verificado:** 25 e2e, uno nuevo (`tests/e2e/echo.mjs`) que dibuja SECUENCIAS y no fotogramas
sueltos —porque un instante suelto ya no basta para saber qué debe verse— y que comprueba lo
que de verdad define este efecto: que las copias dejen una fila siguiendo el recorrido, y que
**cada una lleve el efecto que la capa tenía entonces** (se monta un tono girando con un LFO y
se cuentan los tonos en pantalla: uno solo significaría que las copias llevan el color de
ahora). Los dos golden frames, intactos.

### Efectos del catálogo + LFO con deriva ✅ *(2026-08-09)*

`pixi-filters` traía 38 filtros y se usaban 13. Ahora se usan 25, y la lista de «instalados y
sin enchufar» del apartado «Lo que NO conviene hacer ahora» queda saldada.

**Estilo:** Bloom · Resplandor · Película antigua · ASCII · Desenfoque rápido.
**Distorsión:** Desenfoque de movimiento · Reflejo · Maqueta (tilt-shift) · Ruido simplex ·
Rayos de sol.
**Color:** Tono y color (HSL) · Reemplazar color.

**Los que se dejaron fuera, y por qué** — para no volver a mirarlos: `Emboss` y `Bloom` simple
duplican el Relieve y el Bloom avanzado que ya hay; `ColorOverlay` es el «Relleno» propio;
`Grayscale` y `CrossHatch` no tienen ningún mando que modular (y sin mando, un efecto aquí no
tiene dónde engancharse); `ColorMap`, `SimpleLightmap` y `BackdropBlur` necesitan una textura
o un fondo que hay que traer de fuera; `Convolution` pide una matriz 3×3 a mano, que no es un
control que se pueda ofrecer; `TiltShiftAxis` es la pieza interna del tilt-shift.

**Decisiones que conviene no deshacer:**

- **El «Alcance» del Resplandor NO es un mando.** `GlowFilter` lo cuece en el shader y
  cambiarlo obliga a recompilar el programa: modularlo recompilaría sesenta veces por segundo.
  Se fija generoso al crear y lo que se mueve es la fuerza.
- **Los cuatro efectos animados usan `songTime`**, no el reloj del motor: Película antigua,
  Reflejo, Ruido simplex y Rayos de sol. Es la misma regla que estrenó «Calor» — la preview
  coincide con el export, un scrub los recoloca y exportar dos veces da el mismo fichero. Y la
  semilla de Película antigua sale de `ctx.seed`, no de `Math.random()`.
- **Maqueta va en «Posición» y «Grosor», no en los dos puntos** que pide el filtro: los puntos
  van en píxeles del lienzo, así que cambiar de formato movería la franja de sitio. Se
  recalculan contra el tamaño de la mesa en cada fotograma.
- **Desenfoque de movimiento va en fuerza + ángulo**, igual que la Sombra paralela y por el
  mismo motivo.
- **«Desenfoque rápido» (Kawase) existe por la medida de la 2.7:** el Difuminar cuesta 37 ms
  por fotograma a 1080×1080, más del doble del presupuesto entero a 60 fps. Cuando lo que se
  quiere es "que esto esté borroso", este es el que hay que usar.

**El LFO gana la onda `drift`** — la variante suavizada que ya estaba anotada como pendiente y
barata. Es el mismo ruido de `random` pero INTERPOLADO entre el valor de un ciclo y el del
siguiente en vez de saltar: la diferencia entre un mando que pega tirones al compás y uno que
deambula. Comparten semilla a propósito, así que cambiar de una a otra conserva por dónde va el
movimiento y solo cambia cómo llega. La interpolación es un smoothstep y no lineal: con lineal,
la VELOCIDAD salta en cada cambio de ciclo y se ve un pico en cada compás — justo lo que se
quería quitar. Sigue sin tener estado, como todas.

**Verificado:** `pnpm check` (218 tests, 3 nuevos de la onda `drift`), los **dos golden frames
sin tocar** (los efectos nuevos no entran en la escena de referencia: ya los cubre el e2e, y
meter doce más ahí la volvería frágil sin ganar nada) y 22 e2e, uno nuevo
(`tests/e2e/catalogo.mjs`).

**Por qué ese e2e y no confiar en que compile:** enchufar un filtro cuesta hoy ~20 líneas, así
que el riesgo no es que sea difícil — es que el efecto **no haga nada**. Una propiedad mal
escrita (`s.strenght`) no da error en JavaScript, el filtro se aplica igual y la imagen sale
idéntica: un efecto muerto en el panel que nadie detecta hasta que alguien lo usa. El test
comprueba, para cada uno, que mueva píxeles y que su mando principal cambie el resultado; se
verificó que **falla al desactivar un mando a propósito**.

### Capas de FORMA ✅ *(2026-08-09)*

El primer tipo de capa nuevo desde el vídeo, y el primer trozo del bloque de «capas
generativas» — que se partió a propósito: **lo caro de ese bloque es el TEXTO, no las formas**.
Las formas no necesitan fuentes embebidas, ni editar en el lienzo, ni decidir qué se cachea al
re-rasterizar, así que estaban esperando detrás de una puerta que no era la suya.

Cuatro primitivas (`src/shapes/`): **Rectángulo · Elipse · Polígono · Estrella**, con relleno,
opacidad de relleno, grosor y color de contorno, más los suyos propios (esquinas redondeadas,
lados, hundido de las puntas). **Migración v10 → v11**: `mediaType` gana `'shape'` y la capa
gana `shape`.

**Lo que salió gratis, que era la apuesta:** los mandos de una forma son `ParamState` como
cualquier otro, así que heredan sensibilidad, banda, respuesta, LFO y compás **sin escribir
nada específico**. Un círculo que late con el bombo o un polígono que cambia de número de lados
con la caja no costaron una línea de más.

**Decisiones que conviene no deshacer:**

- **El registro de formas vive aparte del de efectos** (`src/shapes/` vs `src/effects/`). Un
  efecto TRANSFORMA píxeles que ya existen; una forma los CREA. Meterlas en `EffectDef`
  obligaría a que todo el motor de filtros supiera de un caso que no es un filtro.
- **Los tamaños van en % del LADO CORTO de la mesa**, no en píxeles ni contra el ancho: así el
  recorrido del mando significa lo mismo en 16:9 que en 9:16, y cambiar de formato no infla ni
  encoge todas las formas del proyecto. El grosor del contorno también — si fuera en píxeles,
  el mismo proyecto exportado a 4K tendría el contorno cuatro veces más fino.
- **Los mandos nacen ESTÁTICOS**, al revés que los de un efecto. Un efecto se añade para que
  reaccione; una forma se añade para colocarla, y si naciera latiendo, colocarla sería
  perseguir un blanco móvil.
- **La forma se redibuja solo si su firma cambia.** Rehacer la geometría en cada fotograma «por
  si acaso» sería tirar el trabajo entero con los mandos estáticos, que es como nacen. La firma
  incluye el FORMATO, porque los tamaños son relativos a la mesa.
- **`normalizeShape` hace que `mediaType` y `shape` no puedan discrepar**: una capa que dice
  ser forma y llega sin `shape` no se podría dibujar, y una con `shape` que no lo dice no se
  dibujaría nunca. Las dos saldrían en blanco sin ningún error.

**El contorno puede ir interior, centro o exterior** *(pedido el mismo día)*. No es cosmético:
cambia el TAMAÑO efectivo de la figura. Medido en una mesa de 320 con un círculo de diámetro
nominal 128 px y un borde de 25,6:

| Alineación | Ancho total | Relleno visible |
|---|---|---|
| Interior | **128** — la figura conserva su tamaño | 77 — el borde se come el relleno |
| Centro | 154 — medio borde a cada lado | 102 |
| Exterior | 179 | **128** — el relleno queda intacto |

Es justo la diferencia que descuadra un montaje al alinear formas o encajarlas en una máscara.
El e2e comprueba **la geometría**, no que «se vea distinto»: un test de imagen-cambió dejaría
pasar los dos casos invertidos. **Ojo con el sentido:** en PixiJS `alignment` 1 es DENTRO y 0
es FUERA, al revés de como se lee la lista; la tabla que lo traduce vive en un solo sitio y el
test la vigila. Por defecto va CENTRO, que es lo que hacía antes de existir el mando.

**El contrato de parámetros gana `control: 'options'`** — una elección discreta guardada como
ÍNDICE. Es el mismo truco que el color: un control distinto sobre un valor que sigue siendo un
número, así que **no toca el esquema ni pide migración**. «Interior / centro / exterior» no es
un recorrido, son tres casos, y con un deslizador de tres posiciones habría que adivinar cuál
es cuál. Queda disponible para los mandos que hoy son un 0/1 disfrazado de deslizador (el
espejo del Reflejo, el teñir del ASCII).

**El fallo que cazó mirar la imagen, y no los tests.** Las cuatro formas se dibujaban perfectas
y se quedaban **clavadas en el centro**: el bloque de `animate` que coloca una capa decía `else
if (view.sprite)`, y una forma no tiene sprite. Ni posición, ni escala, ni giro, y ningún error
por ninguna parte. Se vio comparando dos capturas en las que tres formas que debían estar
separadas salían apiladas. Ahora ese bloque coloca «el contenido» —sprite o dibujo—, con la
única diferencia real entre ellos: una imagen parte de `baseScale` para caber en el formato,
una forma parte de 1 porque ya se dibuja en unidades de la mesa.

**Verificado:** `pnpm check` (230 tests, 15 nuevos), los **dos golden frames con el mismo
hash** y 23 e2e, uno nuevo (`tests/e2e/formas.mjs`, 31 comprobaciones) que no prueba solo que
se pinte un rectángulo sino que una capa dibujada sea una capa **normal**: la colocación la
mueve, admite efectos, un LFO la anima, y se guarda y vuelve entera con su fuente de modulación
incluida.

### Fuentes y capas de TEXTO ✅ *(2026-08-10)*

El bloque que llevaba desde el 2026-07-29 bloqueando dos cosas a la vez. **No estaba
bloqueado por el modelo sino por una decisión**: qué pasa cuando un proyecto usa una fuente
que la otra máquina no tiene. Decidido el 2026-08-10: **de fábrica van cinco libres, las del
sistema se cogen solas, y todo lo que venga de fuera se EMBEBE en el proyecto.**

**Las cinco de fábrica** (`src/assets/fonts/`, SIL OFL 1.1 con su licencia al lado): Inter ·
Anton · Space Grotesk · Playfair Display · JetBrains Mono. **332 KB las cinco**, no 1,5 MB
como se estimó: los subconjuntos latinos variables pesan mucho menos de lo que parece. Cada
una viaja en DOS trozos (`-latin` y `-latin-ext`) que se registran como dos caras con el
mismo nombre y distinto `unicode-range`. No es opcional: el trozo `latin-ext` empieza en
U+0100 y NO trae la A–Z, así que una fuente que solo traiga ese trozo carga sin error y no
se usa para ninguna palabra normal. Cuatro
son VARIABLES a propósito — con eje de peso continuo, engordar un titular con el bombo es un
deslizador más; con ficheros de peso fijo sería parpadear entre dos.

**Las del sistema** salen de `queryLocalFonts` (Chrome), y **el permiso se pide al abrir el
selector, no al arrancar**. No es cosmético: un permiso que salta nada más entrar, sin que se
vea para qué, se deniega — y una vez denegado el navegador no vuelve a preguntar. Sin API
(Firefox, Safari) o sin permiso quedan las de fábrica y **cargar un fichero suelto**, que no
pide permiso a nadie y es la única vía en esos navegadores.

**Decisiones que conviene no deshacer:**

- **Lo que viene de fuera se embebe AL ELEGIRLO, no al guardar.** Al guardar habría que
  pedirle los bytes al sistema otra vez, y en ese momento la fuente puede estar desinstalada o
  el permiso revocado: el proyecto se guardaría cojo sin que nadie se enterara. El precio está
  declarado en la interfaz y en `projectFile.ts`: **mandar un `.arproj` con una fuente
  comercial dentro es redistribuirla**. Las de fábrica no viajan siquiera — las trae la
  aplicación, así que basta con apuntar cuál.
- **El `family` que se registra es `ar-<id>`, un nombre inventado.** Si se registrara "Inter"
  y la máquina tuviera además una Inter instalada, cuál gana lo decidiría el navegador y el
  mismo proyecto se vería distinto según lo que cada uno tenga puesto — que es exactamente el
  fallo del que iba todo esto.
- **Una fuente de fuera se declara con rango de peso `1 1000`.** Si es variable, eso deja su
  eje entero disponible y el mando de grosor la mueve de verdad; si es de un peso, el navegador
  la usa para cualquier grosor pedido y el mando no hace nada. Sin ese rango, pedir un peso que
  la fuente no declara haría que el navegador se inventara una **negrita sintética**. Leer los
  ejes de verdad exigiría parsear la tabla `fvar` y no cambiaría el resultado.
- **`doc.fonts` es lo que el proyecto USA, no un catálogo de lo disponible.** Una fuente entra
  al crear la capa o al elegirla, nunca al arrancar. Es lo que hace que el `.arproj` lleve
  dentro exactamente las fuentes necesarias, ni una más.
- **El motor NO carga fuentes.** Dibuja con lo que hay en `document.fonts` y mira la
  generación. Cargar una embebida es leer un blob de IndexedDB, y meter eso en `VisualEngine`
  lo ataría a la base de datos — que hoy no lo está, y por eso los tests visuales pueden montar
  escenas sin proyecto. La carga vive en UNA suscripción al store (`fonts/project.ts`), que
  cubre las tres entradas de una fuente: abrir un proyecto, crear una capa y elegir una nueva.
- **La generación de fuentes entra en la firma del rasterizado.** Es el fallo silencioso más
  feo de todo esto: la fuente tarda en cargar, el texto se rasteriza con la letra de repuesto y
  sin esto se queda así **para siempre**. Sin error, sin excepción; solo un titular con otra
  tipografía. Lo mismo por lo que el exportador espera `fontsReady()` antes del primer
  fotograma, igual que ya esperaba a los mapas de tiempo.

**La capa de texto** (`src/text/`, `mediaType: 'text'`, **migración v11 → v12**) es hermana de
la de forma y hereda gratis lo de siempre: sus once mandos son `ParamState`, así que tamaño,
grosor, interletraje, interlineado, ancho de caja, color y contorno reaccionan al sonido y a
los LFOs sin escribir nada específico. Los tamaños van en **% del lado corto** como en las
formas (mismo motivo: 16:9 y 9:16 significan lo mismo, y exportar a 4K no adelgaza el
contorno); el interletraje va en % del TAMAÑO, para que abrir el espaciado se sienta igual en
un titular grande que en uno pequeño.

**El contenido se edita en el PANEL, no en el lienzo.** Es un área de texto multilínea, y el
contrato de parámetros ganó `multiline` para distinguirla del mando de un carácter suelto (en
ese, pulsar Intro no debe meter nada). **El cursor en el lienzo — selección, métricas,
hit-testing — sigue pendiente y es un bloque aparte**: es la partida grande que el análisis del
2026-07-29 ya señalaba, y no bloquea nada de lo de arriba.

**Lo que se rasteriza y cuándo.** Un texto se dibuja en un lienzo 2D y se sube a la GPU: cuesta
bastante más que rehacer la geometría de una forma. La firma cuantiza los valores a propósito
(el tamaño a una décima) para que el temblor de un mando modulado no dispare un re-rasterizado
por fotograma que en pantalla no se distingue. Hay un e2e que exige que diez fotogramas quietos
no rehagan nada.

**Verificado:** `pnpm check` (248 tests, 18 nuevos), los **dos golden frames con el mismo
hash** —el salto de esquema no movió un píxel— y 26 e2e, uno nuevo (`tests/e2e/texto.mjs`, 25
comprobaciones). Lo que ese test comprueba de verdad no es que se pinte una palabra: es que
**dos fuentes distintas den píxeles distintos** (si el `family` no llegara al rasterizado, las
dos saldrían con la letra de repuesto y un test de «se pinta algo» lo daría por bueno), y que
una fuente cargada de fichero **siga viéndose igual tras RECARGAR la página**, que es la única
prueba de que sus bytes se guardaron de verdad.

**Un gotcha del propio test, que no era del código:** «un texto vacío no dibuja nada» falló al
compararlo con el lienzo sin capas — que **no está en blanco**, porque el motor pinta ahí su
marcador de «no hay capas». La referencia buena es la misma capa oculta.

### Bolas con carácter ✅ *(2026-09-12)*

El encargo del 2026-08-07 que más tiempo llevaba esperando. «Bolas» gana una **Forma**
(Esfera / Carácter): con carácter, cada celda sella un carácter de una **cadena** en vez de la
esfera, con el color de la imagen que tiene debajo y respondiendo igual que la esfera al tamaño
por brillo, a la dispersión y al giro de la rejilla.

Decisiones de Hugo, que no se deducen del código:

- **Una cadena, no un carácter suelto** («AUDIO» repartido por la rejilla). Un carácter es una
  cadena de uno.
- **Mando «Reparto»: En orden / Al azar.** En orden lee la cadena por filas; al azar da a cada
  celda un carácter fijo, que no tiembla por el mismo motivo que la dispersión.
- **El Relieve no actúa con carácter.** El sombreado de una esfera no significa nada sobre una
  letra; para darle volumen se pone el efecto «Relieve» encima, que trabaja con cualquier silueta.
- **Grosor modulable**, con el mismo recorrido que el de una capa de texto: con una fuente variable
  las letras engordan con el bombo.

Cómo está hecho:

- **La tira de glifos** (`engine/glyphAtlas.ts`, con las cuentas puras en
  `engine/glyphLayout.ts`). El shader no puede dibujar texto, así que cada carácter distinto se
  dibuja UNA vez en su hueco de 128 px y cada bola lee el suyo: da igual cuántas bolas haya. La
  tira es cuadrada y potencia de dos (1, 2, 4 u 8 huecos por lado; tope de 64 caracteres, una
  textura de 1024 px). Todos los caracteres van al mismo cuerpo —el que hace caber al más grande—
  y cada uno se centra por su propia caja. Nace de 1 px: un Bolas en «Esfera» no dibuja texto ni
  ocupa memoria.
- **Se redibuja solo si cambia la firma**: caracteres, fuente, grosor redondeado a decenas y
  generación de fuentes (por lo mismo que en las capas de texto: una fuente que carga tarde dejaría
  la letra de repuesto para siempre).
- **Mipmaps, con el nivel calculado a mano.** Una letra de 128 px leída en una bola de 20 px
  parpadea sin niveles reducidos —por eso la tira es potencia de dos—. El shader calcula el nivel
  él mismo (la derivada automática se dispara en el borde entre celdas, donde la coordenada salta
  de un hueco a otro) y mezcla dos niveles con `textureLod`, así que el resultado es trilineal
  aunque el sampler solo filtre dentro de cada nivel.
- **Tres trampas de PixiJS que costaron lo suyo**, las tres silenciosas:
  1. **Nuestros shaders compilan en GLSL ES 1.00**, no en 3.00. PixiJS solo usa ES 3.00 si el
     fragment trae `#version 300 es`; sin esa línea traduce `in`, `out` y `texture()` con
     `#define`. Es la razón de fondo de que nunca hubiera `fwidth()` ni se pudiera indexar un array
     con un contador. `makeShader` ganó `es300: true` y **solo las Bolas lo usan**: los demás
     shaders siguen en ES 1.00, con los que se fijaron sus fotogramas de referencia (el de las
     Bolas en «Esfera» salió idéntico también en ES 3.00).
  2. **PixiJS calcula los niveles de mipmap una sola vez**, en la primera subida de la textura, y
     `resize` no los rehace. Una tira subida con 1 px se quedaba con un nivel para siempre. Por eso
     `GlyphAtlas` fija `mipLevelCount` antes de redimensionar y la tira nace de 2 px, no de 1.
  3. **En WebGL2 el sampler se cachea por la combinación de parámetros del estilo, no por
     textura**, y su modo de mipmap lo fija la primera textura que lo crea. Con el estilo por
     defecto (clamp + lineal) la tira compartía sampler con la tabla del degradado y las imágenes:
     según el orden de carga, las letras salían sin mipmaps (finas y con dientes) o el modo se
     contagiaba. Además, con `mipmapFilter: 'linear'` PixiJS no escribe el filtro de reducción y
     queda el de WebGL por defecto. La tira usa `mipmapFilter: 'nearest'`: sampler propio y filtro
     explícito. **Cualquier textura futura con mipmaps necesita lo mismo.**

  Lo destapó el e2e al comparar la imagen antes y después de recargar: antes de recargar, la tira
  nacía pequeña (sin mipmaps); después, nacía grande (con ellos).
- **La fábrica de shaders ya admitía texturas propias** desde el Mapa de degradado. El comentario
  de `customFilters.ts` que decía lo contrario se había quedado viejo y despistó al estimar esto;
  está corregido.
- **La fuente es un mando** (`fontParam`, `control: 'font'`), guardado como el `TextParam` que ya
  existía con el id dentro: **sin migración**, y viaja con el efecto en presets y al pegar. Una capa
  de texto la guarda fuera de `params` porque la capa es dueña de su fuente como de su imagen; un
  efecto no tiene ese hueco. El panel pinta el mismo `FontPicker` que las capas de texto, que ahora
  recibe `onChoose` en vez de escribir directamente en la capa.
- **`withEffectFonts`, en `commit` y en `hydrate`.** Da de alta en `doc.fonts` las fuentes de
  fábrica a las que apunta un mando de fuente. Sin esto las Bolas nacerían apuntando a Inter sin
  que Inter se cargara nunca, y la letra de repuesto cambia de un ordenador a otro. Va en `commit`
  y no en `addEffect` porque los mandos de fuente llegan por cinco caminos: añadir el efecto,
  aplicar un preset, pegar una cadena, duplicar una capa y abrir un proyecto viejo.
- **El dado ya no sortea las elecciones discretas ni las fuentes.** Sortearle una reacción al audio
  a «Forma» la haría saltar de esfera a letra con cada golpe.
- **Proyectos guardados:** los cinco mandos nuevos entran estáticos y en «Esfera», y el camino de la
  esfera en el shader no cambió ni una operación.

**Verificado:** `pnpm check` (277 tests, 13 nuevos en `glyphLayout.test.ts`), los **dos
fotogramas de referencia con el mismo hash** (`b54c1c…` en los shaders: la esfera sigue idéntica,
también compilada en ES 3.00) y los 27 e2e en verde, uno nuevo (`tests/e2e/bolas-caracter.mjs`, 21
comprobaciones). Ese test no se conforma con «salen letras»: exige que dos fuentes den píxeles
distintos, que cambiar los caracteres vuelva a subir la tira, que el grosor cambie el dibujo, que
la tira tenga todos sus niveles de mipmap después de crecer y que el proyecto se vea **exactamente
igual tras recargar** (la comprobación que destapó las trampas de arriba). En el playwright-lab, 6
de 9 en verde; los otros tres (`arproj`, `multiselect`, `projects`) fallan igual en `v0.07`: están
desfasados desde el nombrado «Capa N» del 2026-08-07, no rotos hoy.

**Gotcha del propio test:** una imagen metida en el store como `data:` no vuelve tras recargar
(ese atajo no pasa por el guardado de ficheros). Para comparar píxeles antes y después de recargar,
una capa de FORMA.

### Bolas con SVG ✅ *(2026-09-22 · tag previo `v0.22`)*

Idea de Hugo del 2026-09-22, fuera del plan. La **Forma** de «Bolas» gana una tercera opción,
**SVG**: cada celda sella un SVG importado en vez de la esfera o de un carácter.

Decisiones de Hugo:

- **Uno o varios SVG.** Con varios, se reparten con el mismo mando «Reparto» de los caracteres
  (En orden / Al azar). Importar AÑADE a los que ya hay; se quitan uno a uno con ✕.
- **Mando «Color»: Imagen / A elegir**, con un mando de color al lado. Vale para las tres formas,
  no solo para el SVG (es una línea en el shader). El alfa sigue siendo el de la imagen: donde la
  imagen es transparente no hay bolas.

Cómo está hecho:

- **Se guarda como texto**, igual que la fuente: el mando `svgs` es un `TextParam` con una lista
  JSON de SVG saneados (`shapes/svgStamp.ts`). Sin migración; viaja con el proyecto, el `.arproj`,
  los presets y las copias del efecto. Topes: 16 SVG y 512 KB por SVG.
- **Saneado** (`sanitizeSvg`): fuera `<script>`, `<foreignObject>`, atributos `on*` y enlaces
  externos; pone `viewBox` desde width/height si falta y fija el tamaño a 256 × 256. Sin tamaño
  intrínseco, un `<img>` de SVG se carga a 0 × 0 y no pinta nada.
- **La misma tira que los caracteres** (`GlyphAtlas.syncSvgs`): cada SVG se dibuja una vez en su
  hueco, de 256 px en vez de 128 (un logo tiene más detalle que una letra). El shader no distingue
  un SVG de una letra: lee la silueta en el alfa. Mipmaps como en los caracteres.
- **Carga asíncrona.** Un SVG solo se dibuja a través de un `<img>`. Mientras no han cargado todos
  los de la lista, la tira queda vacía (a medias, los demás caerían en huecos equivocados); al
  llegar sube una generación y se redibuja. El export espera con `svgStampsReady()`, como con las
  fuentes. Un SVG que el navegador rechaza se deja fuera en vez de sellarse como hueco.
- Se carga como `data:` URL (no `blob:`): no hay que revocar nada, y el lienzo no queda
  contaminado, así que se puede seguir subiendo a la GPU.

Tests: `src/shapes/svgStamp.test.ts` (lista, viewBox, firma) y `tests/e2e/bolas-svg.mjs` (saneado,
uno y varios SVG, reparto, color a elegir, recargar y verse igual).

### Distorsión en los trazados ✅ *(2026-09-23)*

Pedida por Hugo: «algo parecido a suavizado pero mucho más fuerte… la idea es distorsionarlo
bastante». «Suavizado» solo decide cuánto se curva la línea al pasar por los puntos; esto la
**saca de su sitio**.

Cinco mandos nuevos en el trazado: **Distorsión** (hasta el 100 % del lado corto, o sea hasta
dejarla irreconocible), **Detalle** (cuántas ondas caben), **Tipo de distorsión** (Suave o
Angular), **Fase** y **Semilla**. Todos modulables menos la semilla —saltar de semilla con el
golpe no es ondular, es parpadear—.

Decisiones del 2026-09-23:

- **Suave y Angular son el mismo cálculo.** Ruido de valor sobre la línea ya muestreada; lo único
  que cambia es cómo se unen dos valores de la rejilla: con una curva (ondulado tipo *wiggle*) o
  con una recta, que deja los picos en ángulo del zigzag de Illustrator. Un mando en vez de dos
  efectos.
- **No se mueve sola.** Una forma se dibuja con los valores que le dan y no sabe qué hora es; para
  animarla se engancha **Fase** a un LFO o al audio, igual que la Agitación del Calor o la Onda
  senoidal. Así no hubo que meter el tiempo en el contrato de las formas.
- **Va sobre la línea muestreada y ANTES del recorte**, así el relleno y el tramo visible viajan
  con ella en vez de despegarse.
- **El desplazamiento es en los dos ejes**, con dos canales de ruido independientes: con uno solo
  la línea se deslizaba en diagonal en vez de irse de paseo.
- **En un trazado cerrado el ruido da la vuelta** (las ondas se redondean a un número entero y la
  rejilla se envuelve): si no, el principio quedaba desplazado hacia un lado y el final hacia otro,
  y en la costura aparecía un pico. Una vuelta entera de Fase deja la línea donde estaba, así que
  un LFO no da tirones al pasar por el final.

Vale igual para los **SVG importados**, que entran como capas de trazado. Tests unitarios en
`src/shapes/path.test.ts` (determinismo, amplitud, semilla, detalle, fase, costura del cerrado) y
diez comprobaciones más en el e2e `tests/e2e/trazados.mjs`.

### Moverse por el lienzo ✅ *(2026-09-12)*

Pedido en Notion («Espacio → paneo por la mesa de trabajo»). Había zoom por pellizco, pero solo
agrandaba el lienzo desde el centro de su hueco y no había forma de desplazarse: con zoom, las
esquinas eran inalcanzables.

Decisiones de Hugo:

- **Desplazar con tres gestos:** Espacio + arrastrar (Figma), dos dedos en el trackpad (o la rueda
  del ratón) y arrastrar con el botón central.
- **Un toque de Espacio reproduce o pausa** (Ableton). Mantenerlo y arrastrar desplaza. Añadido al
  hacerlo: solo cuenta como toque si se suelta **antes de medio segundo** y sin haber hecho clic;
  quien mantiene Espacio para desplazarse y se lo piensa no quiere que al soltar arranque la música.
- **Zoom hacia el cursor** (pellizco y ⌘ + rueda), con **⌘+ / ⌘− / ⌘0 / ⌘1** (acercar, alejar,
  ajustar, 100 %).
- **Píldora con el % de zoom** en la barra flotante de calidad; clic = ajustar. El 100 % es un
  píxel de mesa por píxel de pantalla. Doble clic en el lienzo también ajusta y centra.

Cómo está hecho:

- **La vista es de la pantalla, no del proyecto.** Zoom y desplazamiento viven en el motor
  (`viewZoom`, `viewPanX/Y`), no en el store: ni se guardan, ni entran en el historial, ni tocan el
  export. Las cuentas puras están en `engine/viewport.ts`, con tests: `zoomAt` mantiene fijo el
  punto bajo el cursor (el desplazamiento se multiplica por la misma razón que el zoom alrededor de
  ese punto) y `clampPan` deja siempre **64 px del lienzo a la vista** en cada eje, para que un
  deslizamiento con inercia no pierda la mesa fuera del hueco.
- **El desplazamiento es un `translate` de CSS** sobre el sitio centrado que ya daba el hueco. El
  marco de selección y sus asas miden el lienzo con `getBoundingClientRect`, así que lo siguen sin
  saber que existe, y el arrastre de capas ya dividía por `viewScale()`: no hubo que tocar ninguno.
- **Un solo evento `wheel`, tres gestos:** con `ctrlKey` es un pellizco (así lo manda macOS), con
  `metaKey` es ⌘ + rueda, y sin tecla es desplazar. La rueda del ratón se acota por muesca (una
  muesca son ~100 px de delta; sin tope, cada una multiplicaba el zoom por 2,7).
- **Espacio va en `window`** con la misma guarda que los demás atajos (campos de texto, `SELECT`,
  `contentEditable`), ignora la autorrepetición y se suelta solo al perder la ventana el foco: si
  no, un ⌘⇥ con Espacio pulsado dejaba el lienzo en modo mano para siempre.
- **El gesto de desplazar hace `stopPropagation`** en el listener nativo del hueco: React escucha en
  la raíz, y un asa del marco bajo el cursor escalaría la capa a la vez que se desplaza la vista.
  El CSS, además, quita el ratón a las asas mientras Espacio está pulsado.
- **Botón central:** `preventDefault` en `mousedown`, no solo en `pointerdown`. En Windows y Linux el
  autodesplazamiento del navegador arranca ahí.
- **Reproducir/pausar salió de la línea de tiempo** a `ui/transport.ts` (`togglePlayback`), para
  que el botón y Espacio no tengan dos copias de la lógica (y del `catch` que dice por qué no suena).
- `resetZoom` queda como alias de `fitView`: los scripts del playwright-lab lo usan.

**Verificado:** `pnpm check` (284 tests, 7 nuevos en `viewport.test.ts`), los dos fotogramas de
referencia con el mismo hash, los 28 e2e en verde —uno nuevo, `tests/e2e/lienzo-vista.mjs`, con
32 comprobaciones hechas con gestos reales de Playwright (teclado, ratón, rueda con Ctrl y ⌘)— y
`audioreactive-drag.js` y `audioreactive-handles.js` del lab, que arrastran con zoom.

**⌘1 probado a mano en Chrome (2026-09-12):** llega a la app y pone la mesa al 100 %. Hacía falta
comprobarlo porque el e2e no lo demuestra —Playwright entrega la tecla a la página— y Chrome se
reserva los atajos de pestaña; ⌘2 y siguientes sí cambian de pestaña, pero no son de la app.
Hugo confirmó también el trackpad y el ratón.

### Entrada de audio en directo y ⏺ Grabar ✅ *(2026-09-12 · Fase A)*

Pedido de Hugo: que la escena se mueva con **lo que suena en el ordenador** (YouTube en otra
pestaña, Spotify, Ableton) o con **un micrófono o interfaz**, y poder **grabar** lo que pasa. La
cámara como capa es la Fase B (abajo). Tag previo: `v0.09`.

Decisiones de Hugo:

- **Fuente conmutable** en el panel Audio: «Fichero» o «En directo», nunca mezcladas.
- **Tres fuentes en directo**: pestaña del navegador, todo el ordenador (Chrome 141+ en macOS
  14.2+) y micrófono / interfaz / dispositivo virtual (BlackHole).
- **Al recargar no se activa sola** (queda preseleccionada con «Activar»); **al cambiar de
  proyecto sigue sonando**; **nunca sale por los altavoces**.
- **⏺ Grabar en la barra de reproducción**: graba lo que se ve y lo que suena hasta parar. Con
  fichero, reproduce y se para sola al final de la pista.

Cómo está hecho:

- **Grafo de audio con dos entradas** (`audio.ts`): `fileInput` y `liveInput` al mismo analizador,
  movidas por ganancias, y un `monitor` a 0 en directo antes de los altavoces. La ventana de dB se
  guarda por separado para el auto-gain del fichero y la «Sensibilidad» del directo. `FFT_SIZE` y el
  suavizado no cambian: un preset reacciona igual con fichero que en directo.
- **Reloj de canción puro** (`songClock.ts`): en directo avanza siempre, sin latencia y sin
  congelar. Sin fichero, la posición del reproductor era 0 para siempre y los LFOs, los vídeos y los
  shaders animados se quedaban quietos aunque entrara música. Los vídeos corren solos en directo.
- **Dispositivos** (`mediaDevices.ts`): micro sin procesado de voz (el cancelador de eco aplana la
  dinámica y obliga a mono); captura de pestaña/pantalla pidiendo vídeo —el navegador lo exige— y
  parando esa pista al llegar; comprobación de que viene pista de audio. Mensajes en
  `mediaErrors.ts` según la fuente, y `devicePick.ts` para reencontrar un dispositivo por nombre si
  cambia su id.
- **Estado** en el store fuera del documento, con la máquina de estados `ui/liveAudioState.ts` y el
  orquestador `ui/liveAudio.ts`. Preferencia por máquina en `localStorage`.
- **Grabación** (`exporter.startRealtimeRecording` + `ui/RecordButton.tsx`): `MediaRecorder` con
  MP4 (`avc1` + `mp4a`) o WebM, trozos cada segundo escritos **al disco según salen** con el selector
  de carpeta (`SaveTarget.openStream`). Un `ConstantSourceNode` a 0 mantiene viva la pista de audio:
  sin él, con silencio, 2,5 s de grabación salían como 0,23 s. En directo, la pista grabada se
  retrasa media ventana de análisis para que el golpe y el destello coincidan en el vídeo. Grabar
  cuenta como export en curso, y así reutiliza sus guardas (proyecto, formato, fuente).
- En directo: sin play ni scrub (la barra dice «● EN DIRECTO · tiempo · fuente»), Detectar BPM y el
  export offline desactivados con explicación, y **Tap fija también la fase del compás**.
- Corregido de paso el aviso de «Ritmo» que decía que los LFOs se movían sin audio (no era cierto;
  ahora lo es en directo).

**Verificado:** spikes previos en Chromium y en el Chrome 154 de Hugo (dispositivos falsos, MP4,
atasco sin `keepAlive`, audio vivo tras parar el vídeo de `getDisplayMedia`), `pnpm check` (314
tests, 48 nuevos), fotogramas de referencia con el mismo hash tras el refactor del grafo y del
reloj, y dos e2e nuevos con dispositivos falsos: `directo-audio.mjs` (24 comprobaciones) y
`grabar-directo.mjs` (13), y la batería e2e completa (30 scripts) en verde. **Ojo con la batería
completa:** antes de esa pasada limpia, tres pasadas fallaron en tests distintos (`lfo`,
`number-input`, `video-clip`) porque la página se recargó a mitad (`Execution context was
destroyed`), con el Mac muy cargado (carga media ~17). Cada script pasa solo y una página testigo
no vio ninguna recarga en la pasada buena. **Causa confirmada el 2026-09-14** (no era Vite): una
carrera al arrancar. `useProjects.init` marca `activeId` y después lee el documento de IndexedDB y
lo vuelca en el store; los tests esperaban a `activeId` y montaban su escena en ese hueco, y la carga
la pisaba al llegar (capas a cero, pista descartada). Se reproduce siempre con la CPU ralentizada ×6.
Arreglo: `useProjects.loadedId` marca el proyecto cuyo documento ya está dentro, todos los e2e lo
esperan, y `tests/e2e/arranque.mjs` lo vigila a CPU ×6. **Pendiente a mano con Hugo:** una pestaña de YouTube real, el audio del
sistema, BlackHole desde Ableton y abrir una grabación en QuickTime.

### Capa de cámara ✅ *(2026-09-14 · Fase B)*

La cámara del portátil, una externa o el iPhone (Continuity Camera) como capa. Decisiones de Hugo:
se guarda en el proyecto y se reconecta al abrir (si falta, avisa y deja elegir otra), espejo
activo por defecto, y con una cámara visible solo se graba en directo (export offline y secuencia
desactivados). Diseño: `mediaType: 'camera'` con campo propio y migración v12→v13; el stream vive en
campos nuevos de la vista y **nunca en `view.video`** (su `duration` es `Infinity` y rompería clip,
Velocidad y export); un pool de streams con cuenta de referencias y margen antes de apagar la
cámara; estado de conexión con «Activar» cuando falta permiso; espejo aplicado también en `animate`
(reescribe la escala en cada fotograma). Tag previo: `v0.10`.

Cómo quedó:

- **Botón «📷 Cámara»** en el panel de capas: abre la cámara dentro del clic (es lo único que hace
  preguntar al navegador) y crea la capa «Cámara N» con el id y el nombre que da la pista.
- **Modelo** (`tree.ts`, `migrations.ts`): `CameraState { deviceId, label, mirror }` en su propio
  campo, porque al abrir un proyecto las capas sin fichero pierden `imageUrl` e `imageName`.
  `DOC_VERSION` 13 con migración vacía y `normalizeCamera`. `hasVisibleCamera` decide el bloqueo
  del export (una cámara oculta, o en un grupo oculto, no bloquea).
- **Pool de cámaras** (`engine/cameraPool.ts`): una pista por cámara compartida entre capas, con
  cuenta de referencias y **1,5 s de margen** antes de apagarla —borrar y deshacer no hace
  parpadear la luz— y un fallo que no se queda guardado. `adopt` reutiliza la cámara que abrió el
  botón. Probado con temporizadores falsos.
- **Estado de conexión fuera del documento** (`engine/cameras.ts`): `connecting | on |
  needs-permission | denied | missing | in-use | error`, con suscripción propia para no repintar la
  aplicación. `activateCamera` (desde «Activar») sube una generación de permiso que entra en la clave
  de la vista, y las capas que esperaban vuelven a intentarlo.
- **Motor** (`syncCamera` / `openCameraFor` / `dropCamera`): reencuentra la cámara por id o por
  nombre (`devicePick`), no la abre sola sin permiso (las etiquetas vacías lo delatan), y si falta
  deja en su sitio un **marcador «Cámara desconectada»** con el motivo, de modo que la capa se sigue
  pudiendo mover y seleccionar. La pista se para al borrar la capa, al cambiar de clase o de cámara
  y al destruir el motor. Sigue los cambios de resolución de la cámara.
- **Panel de la capa**: selector de cámara, «Espejo», estado con «● Activar» cuando hace falta, y el
  aviso de «Velocidad» ampliado a la cámara.
- **Arreglado de paso**: el panel del tramo de vídeo sondeaba la duración cada 300 ms con CUALQUIER
  capa seleccionada.

**Verificado:** `pnpm check` (330 tests, 16 nuevos), fotogramas de referencia con el mismo hash y un
e2e nuevo con la cámara falsa de Chromium, `tests/e2e/camara.mjs` (17 comprobaciones: se ve en
movimiento, espejo que se mantiene, cámara ausente con su nombre, reconexión tras recargar, pista
apagada al borrar, sin sondeos del tramo y export avisado). **Pendiente a mano con Hugo:** la cámara
del MacBook y el iPhone de verdad, recargar con permiso «esta vez» (debe pedir «Activar») y
«siempre» (se reconecta sola), y grabar con la cámara delante.

### Seleccionar con clic en el lienzo ✅ *(2026-09-18)*

Hugo probó a mano el directo y la cámara el 2026-09-18 (todo bien, también el micrófono) y pidió
cambiar cómo se elige qué se mueve: que el marco siga a la capa en la que se hace clic. Eso **da
la vuelta a la decisión del 2026-08-12** (el clic no seleccionaba y se arrastraba lo del panel
desde cualquier punto). Ahora funciona como Figma, con las tres respuestas de Hugo: clic para
seleccionar, clic en vacío quita la selección, y un grupo se coge entero y se entra con doble
clic. Tag previo: `v0.11`.

Cómo quedó:

- **Clic** coge lo que hay debajo **en el nivel en el que se está**: desde fuera, un grupo entero;
  ya dentro de un grupo, sus hermanos directamente; y un clic fuera sube de nivel. Lo oculto y las
  máscaras no se cogen. Se acierta por la **caja** de la capa, no por sus píxeles.
  Cuentas puras en `engine/canvasPick.ts`, con sus tests.
- **Arrastrar** sobre una capa sin seleccionar la coge y la mueve en el mismo gesto. Si el gesto
  empieza dentro de la caja de lo ya seleccionado, se mueve eso aunque haya otra capa encima (si
  no, una capa a sangre dejaría inmóvil a la de debajo).
- **Clic en vacío** quita la selección y el marco (`clearSelection`); arrastrar desde vacío no
  mueve nada.
- **⇧ o ⌘** añaden lo que no estaba. Sobre lo ya seleccionado, ⇧ + arrastrar sigue bloqueando el
  eje, y solo lo quita si se suelta sin moverse. Un clic quieto sobre una de varias seleccionadas
  se queda solo con esa.
- **Doble clic**: sobre un grupo seleccionado, entra en él; en vacío, ajusta la mesa como antes;
  sobre una capa no toca la vista.

**Verificado:** `pnpm check` (345 tests, 15 nuevos), la suite e2e completa, un e2e nuevo
`tests/e2e/lienzo-seleccion.mjs` (22 comprobaciones con ratón real) y los scripts del lab
`audioreactive-drag.js` (adaptado: ahora arrastra desde lo seleccionado) y `audioreactive-handles.js`.

### Sensibilidad en los dos sentidos ✅ y vídeo de ida y vuelta ✅ *(2026-09-18)*

**Sensibilidad en los dos sentidos** (5b del plan). Hugo notó que el sonido solo podía empujar un
mando hacia un lado, y eligió que el propio mando vaya de −600 % a +600 %, con el cero en el
centro (no un botón «Invertir»). En positivo el golpe sube el valor y en negativo lo baja, en la
misma medida. `modulate()` ya lo admitía y el store no lo recortaba, así que el cambio está en el
panel (deslizador con marca en el cero y doble clic para volver a 0) y en tres comprobaciones del
motor que decían `amount > 0` y ahora dicen `!== 0`: con una sensibilidad negativa no se
precalentaba la señal y el mapa de tiempo de «Velocidad» ignoraba el sonido. Vale igual con un
LFO. Sin migración.

**Vídeo de ida y vuelta (A→B→A)** (2 del plan). Interruptor «Ida y vuelta» en «Tramo del vídeo»;
vale para el vídeo entero y para el trozo. Campo nuevo `pingPong` en la capa, **`DOC_VERSION` 14**
con migración vacía. La posición sigue siendo una función del tiempo de canción
(`pingPongAt` en `engine/videoTime.ts`), así que **el export sale exacto**. Con ida y vuelta se
apaga el `loop` del propio `<video>`, que si no saltaba al principio justo antes de la vuelta. En
directo lleva un reloj propio (`liveClock`) que cuenta el vídeo consumido.

**Límite medido de la vista previa:** un `<video>` no se reproduce hacia atrás, así que la VUELTA
busca el fotograma a mano. Medido con un MP4 H.264 1080p con un keyframe cada 2 s: **~96 ms por
búsqueda (percentil 90, 140 ms)** frente a los 33 ms de un fotograma a 30 fps. La vuelta se ve
en la vista previa a unos 10 fps; el export no lo sufre. La solución es el punto 2b.

**Verificado:** `pnpm check` (354 tests), la suite e2e completa, los dos fotogramas de referencia
con el mismo hash, y dos e2e nuevos: `sensibilidad-bipolar.mjs` y `video-pingpong.mjs`.

### Randomizer por efecto ✅ *(2026-09-18)*

El punto 5 del plan, con la forma que eligió Hugo: **un bloque «🎲 Aleatorio al compás» al final de
cada tarjeta de efecto**, con cada cuánto (de 4 compases a 1/8), cuánto (% del recorrido, a los dos
lados) y «Deslizar en vez de saltar». Cada mando numérico del efecto sortea **su propio** valor en
cada ciclo, sumado encima de lo que ya haga con el sonido o con su LFO. Color, rampa, texto, fuente
y listas de opciones no se sortean: dejarían de ser una variación del efecto.

Cómo está hecho:

- **Sin azar guardado.** Por debajo, cada mando lleva un LFO `random` (o `drift`, si desliza)
  bipolar que no se guarda en ningún sitio, con semilla en el id del efecto + la clave del mando
  (`engine/randomizer.ts`). Hereda todo lo del LFO: sin estado, al compás, reproducible. El
  export coincide con la vista previa sin hacer nada más.
- **Modelo:** `EffectInstance.random` (`EffectRandom | null`), **`DOC_VERSION` 15** con migración
  vacía y `normalizeEffectRandom`, que acota los números (una división de 0 daría `NaN`). Viaja
  con los presets.
- **El mapa de tiempo de «Velocidad» lo ve**: el randomizer entra en su cálculo y en su clave de
  invalidación (con el id del efecto, que es la semilla). Sin eso, el vídeo exportado no caería
  donde en la vista previa.
- **Historial:** encender y apagar son una entrada cada uno; solo se agrupan los ajustes con el
  randomizer ya encendido. Con una sola clave, apagar justo después de encender se fundía con el
  encendido y deshacer se saltaba el apagado (lo cazó el e2e).

Sobre «Fuerza» en los dos sentidos, Hugo eligió dejarla como está: que un golpe la BAJE ya se
consigue con la sensibilidad negativa.

**Verificado:** `pnpm check` (364 tests, 10 nuevos), la suite e2e completa, fotogramas de
referencia con el mismo hash, y un e2e nuevo `randomizer.mjs` que mide el brillo de la imagen
exportada compás a compás.

## Fase 3 — Producto

> El orden y los costes de lo que queda están en «Por dónde seguir» (2026-09-18). Esta
> lista se conserva como el alcance original de la fase.

**Capas generativas**: las FORMAS entraron el 2026-08-09 y el TEXTO el 2026-08-10 (con las
fuentes); quedan los **trazados** (curvas Bézier con sus manejadores: otro editor) y **editar
el texto en el lienzo**, que es la partida grande de interfaz · keyframes y timeline de verdad
(encima de 1.4) **+ el editor visual de LFO, que comparte con ellos toda la maquinaria de
dibujar y arrastrar curvas** · i18n activo · empaquetado Tauri (da disco
real: render a carpeta, secuencias de imágenes, y quita los límites de MediaRecorder) ·
presets como archivos versionables en vez de solo localStorage · docs de contribución de
efectos · galería de presets · LICENSE / CONTRIBUTING / CI.

---

## Lo que NO conviene hacer ahora *(revisado el 2026-08-07)*

Dos de los tres puntos originales **han caducado**, y dejarlos ahí frenaría trabajo que hoy
sale barato. Se tachan en vez de borrarlos, porque el motivo por el que valían explica lo que
cambió:

- ~~**Añadir efectos nuevos.** Cada uno cuesta ~4 archivos hoy y habrá que reescribirlo entero
  en la Fase 1.~~ **Ya no.** La Fase 1 está hecha: un efecto es un objeto autocontenido de
  ~20 líneas en `defs/`. Añadir efectos pasó de trabajo de valor negativo a ser de lo más
  barato que hay, y el 2026-08-09 se enchufaron doce de los que quedaban sin usar (Bloom,
  Resplandor, ASCII, Rayos de sol, Ruido simplex…): de 38 filtros instalados se usan 25.
- ~~**Pulir la usabilidad de los paneles** que la Fase 1 va a reestructurar.~~ **Ya no**: la
  reestructuración pasó. De hecho el panel de capas ya ganó el renombrado con doble clic.
- **Empaquetado open source.** ✅ Sigue vigente: cero valor durante meses. Lo único que se ha
  adelantado por el camino son los tests, y no por el open source sino como red para
  refactorizar.

---

## Por dónde seguir *(2026-09-18 — plan de software del TFG)*

> ## ⚠️ El orden y las fechas ya no viven aquí
>
> Desde el **2026-09-20**, el plan del TFG es uno solo y está en Notion, en la base **`Plan TFG`**:
> https://app.notion.com/p/3dfbf372e0c38196bfc4fada527c78f6 — con el software, la memoria, la
> investigación y el branding juntos. Allí están las fechas, el orden, el estado y las horas, y la
> skill `plan-tfg` lo lee al abrir sesión.
>
> **Notion manda el orden; este repo manda el estado.** Si una fila de Notion dice «pendiente» y el
> código dice que está hecho, gana el código: se corrige Notion. Lo que no se hace nunca es lo
> contrario.
>
> Lo de abajo sigue siendo el detalle técnico: el análisis, los costes contra el código, lo que se
> descartó y por qué. Eso no se toca y no cabe en una fila.
>
> **De dónde salió.** El orden lo fijó `plan_software.md` del hub UDIT
> (`01_Asignaturas/Trabajo_Fin_de_Grado/`), escrito el 2026-09-18 a partir de las notas de
> Notion. Reparto de trabajo: **la memoria, la investigación y el branding se trabajan en UDIT; el
> código, aquí.** Ese reparto sigue vigente; lo que cambia es que el calendario ya no está
> duplicado en tres documentos.
>
> **Criterio de orden** (maximizar la nota del TFG): ¿se ve en la defensa? → ¿sostiene el
> diferencial frente a Ladybug (copyleft, escritorio con encoder nativo, profundidad de
> modulación)? → ¿cuánto cuesta y qué desbloquea?
>
> **Ritmo:** 12 h a la semana. Los costes están estimados contra el código del 2026-09-18 y se
> corrigen al cerrar cada bloque.

### Lo que el plan daba por pendiente y ya existe

Cinco notas de Notion ya estaban hechas: Bolas con carácter, mapa de degradado, Echo, moverse
con Espacio y la entrada de audio del navegador. El mismo día entró además **seleccionar con clic
en el lienzo** (ver su bloque arriba), y Hugo dio por buena la prueba a mano del directo y la
cámara, micrófono incluido. Al cruzar el plan con el código salen además
dos correcciones:

- **El LFO suavizado ya existe**: es la onda `drift` (2026-08-09). Al randomizer por efecto solo
  le falta el mando.
- **La paridad de export está casi hecha**: `supportedCodecs()` ya pregunta con
  `VideoEncoder.isConfigSupported` (H.264, AV1, VP9, H.265), `supportsAlphaVideo()` ya pregunta
  por el alfa y la secuencia PNG lo lleva de serie. Lo único que falta es **4K**: `FORMATS` se
  queda en 1920×1080.

### Bloque A — barato y visible

| # | Qué | Coste | Notas |
|---|---|---|---|
| 1 | Sample pack y medios de demo | — | **Aparcado por Hugo (2026-09-18).** Queda abierto el problema de fondo («la gente no tiene por qué tener mp3, mp4 o fotos»): hoy se puede montar algo sin ficheros con formas, texto, bolas y la cámara. |
| 2 | ~~Loop ping-pong (A→B→A) para vídeo, con interruptor~~ | ✅ 2026-09-18 | Export exacto; en la vista previa la vuelta va a ~10 fps con vídeos H.264 normales (ver su bloque arriba). |
| 2b | ~~Vuelta fluida en la vista previa~~ | ✅ 2026-09-19 | En segundo plano se fabrica una copia AL REVÉS del tramo (`engine/reverseProxy.ts`: mediabunny decodifica por trozos desde el final, a 960 px como mucho, y recodifica con keyframes cada 0,25 s). En la vuelta el sprite enseña la copia reproduciéndose hacia delante, con la misma corrección de deriva; en la ida, en pausa y al exportar, el original (el export sigue exacto). Mientras se fabrica, o en tramos de más de 120 s, se busca a mano como antes. e2e `pingpong-fluido.mjs` con un MP4 H.264 de verdad. |
| 3 | ~~Organizar los efectos y un juego de iconos~~ | ✅ 2026-09-19 | Los ~54 botones siempre a la vista pasan a un selector «Añadir efecto» (buscador sin tildes, Intro añade el primero, se queda abierto para añadir varios, Esc cierra) con filtros por categoría. Siete categorías en vez de cuatro («Estilo» mezclaba 22 cosas): Color, Luz y sombra, Desenfoque, Distorsión, Textura y señal, Copias y simetría, Tiempo y rastro. Iconos de Feather (MIT) copiados solo los usados en `ui/Icon.tsx`, sin dependencia nueva. De paso, el deslizador bipolar se pinta a mano para que el relleno salga del cero. **Pendiente de Hugo:** mirar el reel de animaciones de UI de Notion (no se puede ver desde aquí) y validar la agrupación. |

| 3b | ~~Dos filtros más del catálogo~~ | ✅ 2026-09-19 | «Repujado» (`emboss`, Textura y señal), de `pixi-filters`, sin coste. **«Cristal esmerilado» (difuminar lo que hay DETRÁS de la capa) queda descartado:** PixiJS se salta los filtros que leen el fondo salvo que el renderer arranque con `useBackBuffer: true`, y ese interruptor pinta la escena entera en una textura intermedia: medido, cambia el 74 % de los píxeles del fotograma de referencia (diferencia media de 18/255). Un efecto no vale romper el aspecto de todos los proyectos ya hechos; si algún día se rehace el color del render, se revisa. |

### Bloque B — profundidad de modulación

| # | Qué | Coste | Notas |
|---|---|---|---|
| 4 | ~~Retardo escalonado de las copias en Duplicar~~ | ✅ 2026-09-19 | Mandos «Retardo (s)» y «El retardo va» (izquierda→derecha, derecha→izquierda, arriba→abajo, abajo→arriba). No reutiliza el anillo del Echo —ese guarda la capa YA compuesta—: el filtro guarda su propia ENTRADA en un anillo de 6 texturas (`engine/delayRing.ts`), así que viaja con el retardo el fotograma del vídeo y los efectos de debajo en la cadena. Como mucho 5 pasos (límite de samplers); más columnas repiten el último. Tras un salto, mientras se rellena, las copias enseñan el presente. Entra en el pre-roll del export. |
| 5 | ~~Randomizer por efecto, al LFO o al BPM~~ | ✅ 2026-09-18 | `random` y `drift` ya existen, y también el BPM. Falta el mando por efecto. |
| 5b | ~~**La sensibilidad en los dos sentidos**~~ | ✅ 2026-09-18 | Nota de Hugo del 2026-09-18 («Fix para el tfg»). Hoy el audio solo EMPUJA el mando hacia un lado: la Sensibilidad va de 0 a +600 % y la señal del sonido de 0 a 1, así que no hay forma de que un golpe BAJE un valor (achicar en vez de agrandar, oscurecer en vez de aclarar). `modulate()` ya admite una sensibilidad negativa y el store no la recorta: el tope está solo en el panel. Falta decidir cómo se presenta (ver «Lo que espera algo de Hugo»). Vale igual para el LFO. |
| 5c | ~~Distorsión por onda senoidal~~ | ✅ 2026-09-19 | Efecto «Onda senoidal» (`sineWave`, Distorsión): onda en X, onda en Y, largo de onda en px del formato y velocidad (estática, como la Agitación del Calor). Bordes fijados con rampa LINEAL. En el golden de shaders. El 2026-09-19 «Calor» pasa también a rampa LINEAL: su smoothstep dejaba que, pasada la mitad de la rampa, el desvío se saliera de la capa. Medido antes y después, con ruido no se llegaba nunca a ese caso (0 huecos en el borde en las dos versiones), así que es una garantía, no un arreglo visible; el fotograma de referencia no se mueve. |

### Bloque C — la limpieza profunda *(APARCADA por Hugo el 2026-09-20)*

> **Actualización (2026-12-27):** Hugo levanta el aparcamiento con la auditoría
> (`docs/auditoria/INFORME.md`): limpieza e inglés entran por oleadas en la rama
> `auditoria`, y cada oleada la elige él.
>
> **Decisión de Hugo (2026-09-20), tras hacerse la mitad del punto 6:** todo este
> bloque —traducir, limpiar, optimizar, i18n— se **aparca hasta que el software
> esté mucho más avanzado**, y entonces se hace UNA limpieza profunda, detallada
> aparte, con todo lo que se quiera traducir y optimizar de una vez.
>
> El motivo es de fondo y manda sobre la estimación: haciéndolo ahora habría que
> traducir y limpiar cada cosa nueva según se escribe, en cada sesión, para
> siempre. El coste real no son las 12-20 h del punto 6, son esas horas MÁS un
> impuesto permanente sobre todo lo que venga después.
>
> Lo ya hecho se queda (no estorba y no hay que deshacerlo); lo que falta NO se
> retoma hasta esa limpieza. El bloque C deja de ser «la deuda que se encarece
> cada semana»: mientras se desarrolla, no se encarece — solo crece, que es otra
> cosa.

| # | Qué | Coste | Notas |
|---|---|---|---|
| 6 | Pasar el código al inglés | ~6 h hechas · **el resto, aparcado** | **Comentarios: ✅ hechos el 2026-09-20.** Los ~5.900 comentarios y JSDoc de los 130 ficheros de `src/` están en inglés (24 commits, 464 tests verdes y `tsc`/`oxlint` limpios en cada uno). **Pendiente y aparcado:** los ~250 identificadores en español (`lienzo`, `agarre`, `acotar`, `PASO_TRAZO`…), el renombrado de `engine/rescateAudio.ts` → `audioRescue.ts`, el getter público `estadoSalida` con sus claves (lo lee un e2e), y las variables españolas de los 34 e2e. Tres avisos para cuando se retome: (1) un `sed` a pelo NO vale, porque `alto`, `ancho`, `color` y `paso` también aparecen dentro de strings de interfaz en español, que no se tocan; (2) nada de lo que se serializa está en español (los `type` de los efectos y las claves de parámetro ya estaban en inglés), así que **los `.arproj` no corren riesgo y no hace falta migración**; (3) los `label` en español NO son parte de esto: son i18n, el punto 13d. |
| 7 | Huella de IA y ~~auditoría de dependencias~~ | auditoría ✅ 2026-09-19 · huella: antes de publicar | Auditoría en `docs/AUDITORIA-DEPENDENCIAS.md`: 6 dependencias de ejecución, todas compatibles con GPL-3.0 (mediabunny es MPL-2.0, por fichero, y no se modifica); ~24.300 líneas propias; 26 de 54 efectos propios; candidatos a reescribir (Brillo/Contraste/Saturación en un solo pase, Pixelar/Granulado/Semitono, Glitch/RGB) y pendientes de empaquetado (textos OFL de las fuentes, versiones exactas). La limpieza de huella se deja para justo antes de abrir el repo, o habría que repetirla. |

### Bloque D — la partida grande (Fase 3)

| # | Qué | Coste | Notas |
|---|---|---|---|
| 8 | ~~Duración de las capas en la línea de tiempo y cortes secos~~ | ✅ 2026-09-19 | Cada capa o grupo puede tener un tramo `{start, end}` en SEGUNDOS de canción (`span`, `DOC_VERSION` 16). Fuera de su tramo no se dibuja, tampoco al exportar; un grupo corta a sus hijos. El motor aplica los tramos al árbol como una visibilidad que depende del tiempo (`store/nodeSpan.ts`) y solo reconcilia al cruzar un borde, así que máscaras y estelas funcionan sin casos especiales. En directo no se aplican. Interfaz: sección «Cuándo aparece» (se enciende desde la cabeza hasta el final; «⇤ Cabeza» / «Cabeza ⇥») y el tramo de la capa seleccionada en la línea de tiempo, con los bordes arrastrables pegados al pulso (⌥ libre). El clic en el lienzo no coge lo que está fuera de su tramo. **Pendiente de validar con Hugo:** segundos en vez de compases, el imán al pulso por defecto, y si quiere carriles por capa en la línea de tiempo (hoy solo se ve el de la seleccionada). |
| 9 | ~~Keyframes, línea de tiempo con edición y editor visual de LFO~~ | ✅ 2026-09-19 | **Decisión tomada sin Hugo, a validar:** los keyframes animan el VALOR BASE del mando (como After Effects) y la reacción al sonido o al LFO se sigue sumando encima; meterlos como una fuente de `mod` más habría obligado a elegir entre animar y reaccionar. Cualquier mando numérico (efectos, colocación, forma, texto). `NumberParam.keys` opcional, `DOC_VERSION` 17; `store/keyframes.ts` puro (interpolar recta / suave / salto, auto-key, navegar). Interfaz v1: rombo ◇/◆ junto al nombre de cada mando (pone o quita en la cabeza; el primero con el valor de ahora; quitar el último deja el mando fijo sin salto), ‹ › para saltar, selector de curva sobre un keyframe, y rombos de la capa en la línea de tiempo. Mover un mando animado —deslizador, número, arrastre en el lienzo, asas— graba un keyframe en la cabeza. Los rombos de la línea de tiempo se ARRASTRAN (mueven todos los keyframes de la capa en ese instante, pegados al pulso; ⌥ libre) y un clic lleva la cabeza a ellos. **Editor visual de LFO ✅ (2026-09-19):** onda nueva «Dibujada a mano» (`custom`, puntos fase/valor periódicos, `DOC_VERSION` 18) que nace con la forma que tenía el LFO; en el recuadro se dibuja arrastrando, se mueven los puntos y doble clic quita uno, con un marcador de por dónde va el ciclo; cada gesto es una entrada del historial. **Carriles por mando ✅ (2026-09-19):** panel «Animación» encima del transporte, una fila por mando animado de la capa, con su nombre y sus keyframes; arrastrar mueve SOLO el de ese mando (pegado al pulso, ⌥ libre) y **⌘ duplica** —una vez por gesto, y luego se arrastra la copia—; un clic lleva la cabeza. El mismo ⌘ vale en los rombos del transporte. La curva se lee en la forma del rombo (relleno, hueco = se queda, redondo = suave). **Copiar y pegar animación ✅ (2026-09-27):** por mando, iconos de copiar/pegar junto al rombo; pegar en un mando distinto REESCALA la curva a su rango (se copia la forma, no los números). Capa entera: icono de copiar en la cabecera de «Animación» y «Pegar la animación de…» arriba del panel de otra capa; empareja colocación por canal, efectos por tipo y orden, forma/texto/degradado por clave, avisa de lo que no tiene sitio y es UNA entrada del historial (`pasteKeys`). Portapapeles de sesión en `ui/keyClipboard.ts` (puro, 8 tests) + e2e `keyframes-copiar.mjs`. |

Siguen en la Fase 3, del alcance original: los **trazados** y **editar el texto en el lienzo**.
**Trazados, primera versión (2026-09-19):** forma nueva `path` (`DOC_VERSION` 19) que hereda todo
lo de las formas; se dibuja con la pluma («✎ Trazado»: clic pone punto, clic en el primero
cierra, ⌫ quita el último, Intro o doble clic termina) y doble clic en un trazado edita sus
puntos (arrastrar, ⌥ clic quita). Sin tiradores de Bézier: un «Suavizado» hace que la curva pase
por los puntos (Catmull-Rom). Lo audio-reactivo es el recorte: «Inicio», «Fin» y
«Desplazamiento» (el *trim paths* de After Effects), modulables, con vuelta por el punto de
partida si está cerrado. Geometría pura en `shapes/path.ts`; la pluma, en `ui/PathEditor.tsx`.
e2e `trazados.mjs`.

**Insertar un punto en mitad de un tramo ✅ (2026-09-20).** Editando, al pasar el cursor cerca de
la línea aparece un punto fantasma donde caería el nuevo; al hacer clic se inserta **dentro de su
tramo** (no al final de la lista) y el gesto sigue arrastrándolo, así que ponerlo y ajustarlo son
un solo movimiento y una sola entrada de historial. Se calcula sobre la línea DIBUJADA, no sobre
la recta que une dos puntos: con suavizado no son el mismo sitio y insertar sobre la recta hacía
saltar la línea lejos del cursor. La geometría (`nearestOnPath`, `insertPoint`) es pura y está en
`shapes/path.ts`, probada sin navegador; en pantalla se ejecuta sobre los puntos ya transformados,
lo que vale porque la transformación de capa a pantalla es afín y una curva Catmull-Rom la
aguanta. **De paso apareció un fallo real** que ningún test unitario podía ver: un selector de
Zustand devolvía un objeto nuevo en cada llamada, Zustand 5 compara por identidad y el editor se
re-renderizaba sin parar — la pluma creaba la capa y no ponía ni un punto. Arreglado (un selector
por valor, cada uno devolviendo un número) y el e2e ampliado a 17 casos.

**Tiradores de Bézier ✅ (2026-09-20).** Completos, al estilo Illustrator, como pidió Hugo.
`PathPoint` gana `hIn`/`hOut` —guardados **relativos** al punto, así viajan con él sin tocarlos— y
el documento sube a la **v21**.

La pregunta que había que responder era qué pasa con «Suavizado» cuando un punto tiene tiradores
propios, y la respuesta es un punto con **tres estados**: un punto sin tiradores es AUTOMÁTICO y
sigue al mando, que es como se comportaban todos hasta ahora; en cuanto se arrastra un tirador
pasa a MANUAL y deja de escucharlo; un doble clic lo hace ESQUINA (tiradores a cero, un vértice) y
otro lo devuelve a automático. Así un proyecto viejo se abre idéntico y el mando global sigue
sirviendo para lo que servía.

Al elegir un punto se ven sus dos tiradores aunque nunca se hayan tocado: los de un punto
automático son **los que la curva ya está usando**, que es lo que hay que poder agarrar la primera
vez. Arrastrar uno alinea el opuesto conservándole su longitud; ⌥ rompe esa alineación y hace una
esquina con dos curvas distintas.

Por dentro, `samplePath` pasa de mezclar puntos Catmull-Rom a construir **una cúbica por tramo**:
un punto con tirador lo usa y uno sin él saca su control de los vecinos y del suavizado. La curva
resultante es exactamente la misma que antes —una cúbica es lineal en sus controles, así que
mezclar dos que comparten extremos es mezclar sus controles—, y los 35 tests de geometría que ya
existían lo confirmaron sin tocar ni uno. Insertar un punto en un tramo hecho a mano parte la
cúbica con De Casteljau, así que la curva no cambia; en un tramo automático el punto entra sin
tiradores, para no volver manual un trazado entero sin que nadie lo pida.

**Dos fallos que solo salieron probándolo de verdad:** el dibujo del trazado tiraba los tiradores
al pasar a píxeles (el editor enseñaba la curva y el lienzo la pintaba recta), y `normalizeShape`
copiaba cada punto como `{x, y}`, con lo que los tiradores se habrían borrado en **cada carga del
proyecto**. Los dos con test propio.

10 tests de geometría y 2 de migración nuevos, y e2e `trazados-tiradores.mjs` (18 casos, incluido
reabrir el proyecto).

De **editar texto en el lienzo** hay una **primera versión
(2026-09-19)**: doble clic en una capa de texto abre un cuadro pegado a ella, lo escrito se ve en
el lienzo mientras se escribe y se cierra con Esc, ⌘Intro o clic fuera (e2e
`texto-en-lienzo.mjs`). Queda la versión completa, con el cursor sobre las letras dibujadas
(selección, métricas, hit-testing): 12-20 h.

### Bloque E — los dos vistosos, cada uno con su spike

| # | Qué | Coste | Notas |
|---|---|---|---|
| 10 | ~~Depth map · spike ✅ · fotos ✅ · vídeo ✅~~ | ✅ 2026-09-19 | Informe en `docs/SPIKE-DEPTH-MAP.md`. Hecho para FOTOS: `engine/depth.ts` calcula el mapa una vez por foto con Depth Anything V2 Small (transformers.js, Apache-2.0, cargado a demanda en su propio trozo; WebGPU o WASM), y el motor lo pinta cada fotograma alineado con la foto en coordenadas de mesa, al final del paso para que no vaya un fotograma por detrás. Cuatro efectos en la categoría nueva «Profundidad»: desenfoque por profundidad, niebla, recorte por profundidad y paralaje. El export espera a los mapas. Aviso en la tarjeta mientras se descarga el modelo (~50 MB la primera vez; con el modelo real, 9,8 s de principio a fin en el Mac de Hugo). e2e `profundidad.mjs` con un mapa inyectado. **Vídeo ✅ (2026-09-19):** un mapa por fotograma (`VideoDepth`). En la vista previa se calcula a 252 px, asíncrono y como mucho cada 0,06 s de vídeo, así que el mapa puede ir uno o dos fotogramas por detrás — no se nota, la profundidad de un plano cambia despacio— y la GPU sigue libre para pintar; en la vuelta del ping-pong el mapa sale de la copia al revés, que es lo que se está viendo. Al exportar, el bucle ESPERA al mapa de cada fotograma a 518 px: medido con el modelo de verdad en el Mac de Hugo, **~140 ms por fotograma** (un tema de 3 min a 30 fps son ~12 min más de render) y 9,2 s la primera vez, que es cargar el modelo. Cada fotograma se normaliza solo, sin medias con los anteriores: el mapa depende SOLO del fotograma, que es lo que mantiene el export determinista. La cámara en directo se queda fuera a propósito. e2e `profundidad.mjs`, con un doble del modelo que lee el rojo del fotograma. **Ajustes del mapa ✅ (2026-09-19):** el plan pedía «depth map CON AJUSTES» y faltaban. Sección «Profundidad» en el panel de la capa (solo si algún efecto lo usa): «Fondo» y «Primer plano» estiran el trozo del mapa que interesa —como los niveles de una foto— e «Invertir» le da la vuelta. Son de la CAPA, no del efecto, así que los ven a la vez la niebla, el recorte, el desenfoque, el paralaje y la luz; van en `store/depthAdjust.ts` (puro, con tests) y el shader hace la misma cuenta en `prof()`. No son modulables a propósito: esto es calibrar el material, no tocar en directo. `DOC_VERSION` 20. **Efecto nuevo «Luz de relieve» ✅:** de la pendiente del mapa sale la normal y con ella una luz direccional (dirección, altura, relieve, intensidad, ambiente y color, todo modulable). Mover la luz enseña el volumen, que es lo que ningún ajuste de contraste puede imitar; con la dirección al bombo, gira con la música. **«Ver la profundidad» ✅:** un efecto más que enseña el MAPA en vez de la imagen (ya ajustado), que es la forma de calibrar «Fondo» y «Primer plano» sin adivinar — y, con «Mapa de degradado» detrás, también sirve de imagen. **El mapa se GUARDA con el proyecto ✅:** un fichero más de la capa en IndexedDB (`p:<proyecto>:depth:<capa>`), así que se borra, se duplica y viaja dentro del `.arproj` sin escribir nada nuevo. Un montaje ya calibrado se abre al momento y **sin conexión**: no hay que recalcular ni descargar los 50 MB del modelo. e2e `profundidad-guardada.mjs`. **Queda:** ver la calidad con fotos y vídeos de Hugo. |
| 11 | ~~Stems~~ · spike ✅ 2026-09-20 · worker ✅ · banco de pruebas ✅ 2026-09-22 · **paso 3 ✅ 2026-09-26** | ✅ | **Cerrado el 2026-09-26** (detalle en `docs/SPIKE-STEMS.md` → «Lo construido el 2026-09-26»). Verificado en el navegador: la **voz salía llena de NaN** porque su ventana es 6144 y la FFT era solo radix-2 — arreglado con `fftN` (radix-3 + radix-2). Paso 3: cualquier mando puede escuchar **un instrumento** («Lo mueve» → «Un instrumento»), conservando banda y respuesta; `AudioModulation.stem`, `DOC_VERSION` 23. El motor lee una tabla por stem a 60 filas/s (`stemFrames.ts`), la MISMA en vista previa, cabezal, export y mapas de tiempo. Separación automática al sonar o exportar, progreso global, y **caché en disco** por SHA-256 del fichero (0,14 s frente a separar). e2e `stems-modulacion.mjs` y la caché en `stems-separar.mjs`. **Queda:** dónde servir los modelos para distribuir (decisión de Hugo) y el NOTICE. Lo de antes: Informe en `docs/SPIKE-STEMS.md`. **Modelo elegido: MDX-Net Track A** (kuielab) — cuatro stems ya exportados a ONNX, 28,3 MB cada uno, y **los pesos son CC BY 4.0** (Zenodo `10.5281/zenodo.6513062`), así que se pueden redistribuir citando a los autores. Medido en WASM con hilos: **1,27 s por cada 11,9 s de audio y stem** → un tema de 3 min son ~81 s la primera vez y después caché. Con esto **desaparece el paso 1** del plan (no hay que convertir nada con tf2onnx) y ya no hace falta preguntar a nadie. Descartados: Demucs (sus pesos son «only for scientific purposes», dicho por el autor) y UMX-L (no comercial); Spleeter queda como plan B más ligero. **WebGPU no sirve para este modelo** (153 s solo de compilar shaders) → hace falta WASM con hilos, y eso obliga a servir la app con las cabeceras COOP/COEP. Clave del diseño: para modular basta el ESPECTROGRAMA de cada stem, sin reconstruir audio, y el motor ya trabaja con espectrogramas. **2026-09-22:** hechos `stemsClient.ts` (con remuestreo a 44,1 kHz, que faltaba: `decodeAudioData` entrega a 48 kHz en el Mac de Hugo) y un banco de pruebas en el panel de audio para escuchar cada stem por separado. **Falta verlo funcionar en un navegador** (e2e `stems-separar.mjs` escrito, sin correr) y que Hugo lo pruebe con sus temas antes de comprometer el paso 3. Detalle y lista de riesgos en `docs/SPIKE-STEMS.md` → «Lo que queda», punto 0. |

### Bloque F — el diferencial que solo llega con escritorio

| # | Qué | Coste | Notas |
|---|---|---|---|
| 12 | ~~Abstraer `FrameSink`~~ ✅ 2026-09-19 · Tauri pendiente | 25-40 h Tauri | El bucle determinista del render offline es ahora UNO (`renderOffline`) y el destino de cada fotograma una interfaz (`engine/frameSink.ts`): hoy hay dos, mediabunny (MP4/WebM, a memoria o a disco) y la secuencia PNG. Un codificador nativo de Tauri será un tercero sin tocar el bucle. El riesgo de WKWebView en macOS (sin WebCodecs ni `preference: 'webgl'` garantizados) sigue en pie para cuando se aborde Tauri. |
| 13 | ~~Formatos 4K~~ | ✅ 2026-09-19 | **Corrección:** el tamaño a mano ya admitía 4K (hasta el máximo de la tarjeta); faltaban los presets «16:9 · 4K» y «9:16 · 4K», que se desactivan si la tarjeta no llega. Temía que H.264 no pasara de 1080p (se sondea con `avc1.640028`, nivel 4.0), pero mediabunny elige el nivel según el tamaño: 4K en H.264 exporta, y `codecs.mjs` lo vigila. El alfa sigue sin estar en Chrome. |
| 13a | ~~Export offline escrito a disco según se codifica~~ | ✅ 2026-09-19 | Con carpeta elegida, mediabunny escribe en el fichero por POSICIÓN y en trozos (`StreamTarget`), en vez de juntar el vídeo en memoria. Cancelar a mitad aborta el fichero. Sin selector (Descargas, Firefox, Safari), como antes. e2e `export-a-disco.mjs`. |
| 13b | **Exportar lo tocado en directo con calidad de export** | 12-20 h | **Elegido por Hugo (2026-09-18), para más adelante.** ⏺ Grabar guarda lo que ENTRÓ (el audio y la cámara como vídeo), eso se convierte en un proyecto normal y se exporta en offline con todo: supermuestreo, PNG con alfa, cualquier códec, 4K. Descartada por ahora la otra vía, que era dar ajustes a Grabar (códec, bitrate, 60 fps) codificando en tiempo real: más barata (6-10 h), pero su calidad depende de lo que aguante la máquina. |
| 13c | Una carpeta por proyecto en el disco | 20-30 h en el navegador, 8-12 h con Tauri | **Pedido expresamente por Hugo** en julio («Dónde vive el trabajo»), no estaba en el plan. En el navegador exige reconceder el permiso cada sesión y decidir qué manda si disco y navegador discrepan; con Tauri son ficheros normales. Recomendación: hacerlo DESPUÉS del 12. |
| 13d | Idiomas de la interfaz (i18n) | 8-12 h · **aparcado** | De la Fase 3 original. Distinto del 6: aquí se traduce lo que se VE. **Entra en la limpieza profunda aparcada el 2026-09-20** (ver el bloque C): traducir la interfaz ahora obligaría a mantener las cadenas de cada mando nuevo en dos idiomas desde el primer día. |
| 14 | Empaquetado open source | 8-12 h | GPL-3.0, CONTRIBUTING, CI, README, presets como archivos y galería. |

### Bloque G — cuando el rendimiento apriete

| # | Qué | Coste | Notas |
|---|---|---|---|
| 15 | Fusión y caché de capas estáticas | 10-16 h | Empieza por el botón de medir de la 2.7. |
| 16 | ~~Latencia del equipo~~ ✅ 2026-09-19 | — | El flujo espectral ya estaba (2.4 ✅); faltaba el mando. «Latencia del equipo» (0-800 ms) en el panel de audio, guardado en el navegador (es de la máquina, no del proyecto). El análisis va ahora por su PROPIA rama del grafo con un retardo, así que la imagen espera al sonido sin retrasar lo que se oye; el reloj visual suma lo mismo y ⏺ Grabar retrasa su audio igual para que el vídeo grabado cuadre. Con latencia 0 cada rama lleva la señal de antes. Al saltar o reproducir se vacía la línea de retardo (si no, soltaba el audio de antes de la pausa); los saltos del bucle no. No afecta al export. e2e `latencia-equipo.mjs`. El modo de baja latencia del micro no hace falta: Hugo dio el directo por bueno. |

### Notas de Hugo del 2026-09-19 · valoradas *(ideas rápidas de Notion)*

Ocho notas sueltas, leídas y colocadas. Las cinco de software entran aquí con su coste; las otras
tres viven en el hub UDIT o en la investigación de mercado.

| Qué pide | Valoración | Coste | Dónde |
|---|---|---:|---|
| ~~**Retardo de Duplicar copia a copia**~~ | ✅ **2026-09-19.** Quinta opción de «El retardo va»: «Copia a copia», un paso por copia en orden de lectura (lo eligió Hugo frente a los anillos y la diagonal). El anillo de retardo pasa de 6 ranuras a 11 (`MAX_PASOS` 9): cabe de sobra en los 16 samplers que garantiza WebGL2 y cubre una rejilla 3×3. Las texturas se crean solo hasta el paso que se use —en 4K son 33 MB cada una— y hace falta **una ranura de margen**: con las justas, la captura de este fotograma pisa la más antigua antes de que el shader la lea y el último paso repetía al anterior. Con más de 9 copias, de la décima en adelante repiten el momento de la novena. | 2-4 h | ✅ hecho |
| ~~**Calidad del mapa de profundidad**~~ | ✅ **2026-09-19** (la vía buena de las tres). Mando «Pegar a la imagen» en la sección Profundidad: un **bilateral guiado** que mezcla cada punto del mapa con sus ocho vecinos pesando cuánto se le parecen EN COLOR. Donde la foto cambia de golpe, los vecinos del otro lado no pesan y el mapa corta ahí; donde la foto es lisa, el ruido del mapa se va. Es lo que arregla el pelo, las ramas y una silueta contra el cielo, que es donde se notaba que el modelo trabaja a 518 px y el mapa se estira después. Apagado no cuesta nada; encendido son ocho lecturas más por píxel. Las otras dos vías quedan anotadas: subir la entrada del modelo (1 h, coste lineal) y cambiar de modelo, **descartado** porque Base y Large son CC-BY-NC. | 4-6 h | ✅ hecho |
| ~~**Importar SVG como capa de trazado**~~ | ✅ **2026-09-19.** Botón «⬡ SVG» en el panel de capas. Cada subtrazado entra como una capa de trazado y, si hay varios, todas en un grupo con el nombre del fichero; desde ahí se comportan como uno dibujado con la pluma (recorte «Inicio/Fin/Desplazamiento», grosor modulable, efectos). Se admiten `path` (con todos sus comandos, arcos incluidos), `rect` con esquinas redondeadas, `circle`, `ellipse`, `line`, `polyline`, `polygon`, los grupos y el atributo `transform`. Las curvas se muestrean y se simplifican (Douglas-Peucker) para que los puntos sean editables a mano: como mucho 40 trazados y 160 puntos por trazado, quedándose con los más largos. El suavizado entra a 0, que los puntos ya describen la curva. Lo que no entra: texto (haría falta convertirlo a curvas antes), degradados, máscaras y el relleno/color del SVG — se importa la GEOMETRÍA, el aspecto es del proyecto. `shapes/svgPath.ts` y `shapes/svgImport.ts` (puros, 21 tests) + e2e `svg-import.mjs`. | 4-8 h | ✅ hecho |
| ~~**Desplazamiento de tiempo con mapa**~~ | ✅ **2026-09-19.** Efecto «Desplazamiento de tiempo» (Tiempo y rastro): un mapa dice, píxel a píxel, de qué momento se lee la imagen — negro el presente, blanco lo más antiguo—, así que la imagen se barre, se arrastra o se derrite. El pasado sale del anillo de retardo que ya usa «Duplicar» (hasta 9 escalones), y entre dos capturas se interpola para que no se vean bandas. **El mapa se genera, no se importa**: lineal, radial, diagonal, ruido o **la propia imagen** (el uso clásico de After Effects). Esa decisión es la que cumple lo que pedía la nota —«que el degradado también reaccione al audio»—: al no ser un fichero, su dirección, su escala y la cantidad son mandos normales y se modulan como cualquier otro; un PNG importado estaría quieto. Los «presets de degradados» de la nota son, por tanto, el mando «Mapa». e2e `desplazamiento-tiempo.mjs`. | 8-12 h | ✅ hecho |
| ~~**Importar .psd con las capas separadas**~~ | ✅ **2026-09-19.** Botón «⧉ PSD»: cada capa de Photoshop entra como una capa de aquí —recortada a su caja y colocada en su sitio, con su opacidad, su modo de fusión y su visibilidad— y cada grupo, como un grupo; todo dentro de un grupo con el nombre del fichero. Los modos que aquí no existen (luz suave, diferencia, tono…) entran como «normal». Tope de 60 capas. Dependencia nueva: `ag-psd` (MIT), cargada a demanda. La colocación es pura y está probada (`store/psdImport.ts`, 11 tests); el camino entero, en e2e `psd-import.mjs`, que ESCRIBE su propio PSD con la misma librería para no guardar un binario en el repo. **Correcciones del 2026-09-19, tras probarlo Hugo:** (1) un SVG cargado por el botón normal de capas entraba como IMAGEN —es `image/svg+xml`— y por tanto de una pieza, sin puntos ni recorte; ahora el selector de capas desvía solo los `.svg`, `.psd`, `.ai` y `.pdf` a su importador, que es lo que pedía su nota («tienen que entrar como trazados»). (2) En el PSD se aplica ahora la **máscara de capa** —era un canal aparte, así que las capas enmascaradas entraban enteras— y se **avisa por su nombre** de lo que Photoshop resuelve y aquí no se puede reproducir: estilos de capa (sombra, resplandor, trazo), capas de ajuste y capas recortadas, con qué hacer en Photoshop para traerlo («Rasterizar estilo de capa», combinar el ajuste). Reproducirlos de verdad sería reimplementar Photoshop. **El `.ai` también ✅:** botón «◭ AI». Un `.ai` es por dentro el formato privado de Illustrator, pero con la casilla «Crear archivo PDF compatible» —activada por defecto— guarda además una copia PDF completa, y eso sí se lee (pdf.js, Apache-2.0, a demanda). Entra el DIBUJO rasterizado a dos veces el formato; si el documento trae capas de PDF («Crear capas de Acrobat» al exportar), entra **una capa por cada una con su nombre**. Un `.ai` guardado sin compatibilidad PDF no se puede abrir y se avisa. Lo que NO da es trazados editables: para eso está importar SVG, y el aviso lo dice. e2e `ai-import.mjs`, con un PDF impreso por el propio Chrome y otro con capas escrito a mano. | PSD 8-14 h | ✅ hecho |

Las otras tres notas: **licencia open source** (decisión suya, ver abajo), **investigación de
interfaces** (va al hub UDIT, `investigacion_ui.md`) y **Throwie** (ficha en
`docs/INVESTIGACION-MERCADO.md`, §10.5).

### Notas de Hugo del 2026-09-20 · valoradas *(ideas rápidas de Notion)*

Cuatro notas, todas de **branding e investigación**: ninguna toca el motor y solo una acaba
tocando la interfaz. Por eso el detalle vive en el hub UDIT y aquí queda el resumen con su coste.

| Qué pide | Valoración | Coste | Prioridad | Dónde |
|---|---|---:|---|---|
| **Crossmix** — tablero por columnas para fijar la dirección visual del branding y la UI, visto en clase de Dirección de Arte | Guardado entero: qué es, con qué fuentes se puede citar (el nombre «crossmix» no aparece en la bibliografía; la técnica sí, como *análisis morfológico* / *creative matrix*), las tres columnas de Hugo más **cinco propuestas desde el contexto del proyecto** (registro del movimiento, relación con el sonido, densidad, relación con la herramienta profesional, origen cultural), cómo se usa y qué hace falta de él | 7-9 h | **Más adelante**, y después de la tabla comparativa de `investigacion_ui.md`: antes es elegir a ciegas | UDIT · `trabajos/Memoria_y_Branding/crossmix.md` |
| **Recursos de iconos** — más librerías libres además de Feather, y cómo se hace un sistema de iconos variable | Investigado. Nueve librerías comparadas con licencia y número de iconos (Feather está sin mantenimiento; su sucesora es **Lucide**), aviso sobre Font Awesome, y las dos vías de «variable»: fuente variable tipo Material Symbols (cara, de tipógrafo) o **SVG parametrizado** con el trazo sin expandir, que es la que encaja aquí —y permitiría que el grosor del icono reaccione al audio—. **Dato del software: hoy no usa iconos, usa emoji** (`✎`, `⏺`, `⌫`), que los dibuja el sistema operativo y no se pueden teñir ni ajustar | Cambiar los emoji por una librería: **3-5 h**. Set propio de ~30 iconos: 10-15 h | **Más adelante**, cuando el branding tenga estilo decidido, o se hace dos veces. Regla desde hoy: **no añadir más emoji nuevos** a la interfaz | UDIT · `iconografia.md` |
| **Investigación UI** — fuentes de calidad (libros, vídeos, documentación) para aprender antes de diseñar la interfaz | El guion ya existía desde el 19 con su bibliografía académica; lo que faltaba —y es lo que pedía la nota— era el material **audiovisual y de documentación**. Añadido: seis charlas ordenadas por rentabilidad (Bret Victor, Engelbart, Alan Kay, el rediseño de Blender 2.8), documentación en línea, tres libros de oficio y cómo conseguirlo sin gastar | Ya hecho (la lectura, aparte) | **Ahora**, es lo que alimenta todo lo demás | UDIT · `investigacion_ui.md` §4 bis |
| **Notion frente a Obsidian** — solo quería saber, sin intención de migrar | Contestado. La conclusión útil: **el hub UDIT ya es una bóveda de Obsidian** (carpeta de Markdown enlazado con Git), así que instalarlo no migraría nada, solo añadiría una ventana encima. El reparto actual es el correcto: Notion para capturar, el repo para redactar y razonar | — | **No cambiar nada** | UDIT · `00_General/notion_vs_obsidian.md` |

### Ideas que salen del análisis de competencia *(I0, 2026-10-12/13)*

Hugo probó Ladybug, Mosh-Pro, Beatsee y Sketch Tools (PulseForge queda fuera). Su análisis completo está en las fichas de
la base «Competidores directos» de Notion; aquí queda solo lo que pide software. **Sin fecha ni
estimación fina**: entran en el plan cuando Hugo las ordene en Notion.

| Qué | De dónde | Notas |
|---|---|---|
| **Hacer legible el control fino del audio** | Sketch Tools (modal «React to») y Beatsee: al pasar el ratón por un parámetro sale una nota musical; al pulsarla se abre un modal donde se apilan y controlan los efectos audio-reactivos, así que se ve de un vistazo qué escucha al audio y qué no. Hugo lo guarda como ideal | Es la conclusión más importante para el software. Nuestra modulación (curva, ataque, sensibilidad y banda por mando) es mucho más potente, pero la de Sketch Tools **se entiende mejor**. Tantas opciones pueden jugar en contra: hace falta una capa simple delante y lo fino detrás. Va con el análisis de interfaz (I6). **Ojo, contraste con su código (2026-10-13):** el panel «React to» de Sketch Tools sí tiene floor/ceiling/curve, attack/decay/threshold, release y LFO, así que la ventaja en potencia es menor de lo que parecía al usarlo. Lo que enseña es que **esconde bien** esa potencia. |
| **Onda del audio visible y estética** en la parte inferior | Sketch Tools | Para que se entienda de un vistazo que eso es el audio. Hoy la línea de tiempo no lo enseña así. |
| ~~**Puntos sobre el mapa de profundidad, tipo Gaussian splat**~~ | Sketch Tools | **Descartado por Hugo el 2026-10-13.** (Sketch Tools tiene un modo «dots» en su Depth Map.) |
| **Audios de muestra libres de derechos** | Beatsee exige un audio para empezar; Ladybug trae los suyos | **Hugo lo saca de aparcado el 2026-10-13**, pero no como el *sample pack* propuesto en el bloque A: antes hay que decidir QUÉ audios se ofrecen (estilos, duración, licencia). Va al backlog sin fecha. |
| **Separar con claridad efecto / preset / plantilla**, con presets simples y presets complejos | Beatsee (los tiene, pero desordenados) | Presets complejos que nosotros no tenemos, sin convertir la app en una colección de presets de moda. |
| **Construir efectos complejos** (blob tracking al estilo de TouchDesigner) | Beatsee y nota anterior de Hugo | En el repo no hay ninguna fila de blob tracking: apuntado aquí. |
| **Datamosh** | Beatsee (y Mosh-Pro, que tiene «Data Mosh» sobre vídeo) | **Hugo lo recupera el 2026-10-13** como idea abierta («ya veremos cómo resolverlo»). Se evaluó y se descartó el 2026-08-06 (ver «Umbral con niveles, Relieve y Calor»): el datamosh real es corrupción de códec y en WebGL solo cabe una simulación sobre las estelas, que es trabajo de motor. Esa es la vía si se hace. |
| **LFO tan legible como el de Mosh-Pro** | Mosh-Pro | El editor visual de LFO ya está hecho (2026-09-19). Lo que se aprende es la presentación: loops perfectos que se entienden sin explicarlos. |

### Transformar varias capas a la vez ✅ *(2026-09-20)*

Con varias capas marcadas se pintaba un marco por capa pero las asas seguían siendo las de la capa
activa: tirar de una esquina escalaba una sola. Ahora aparece **un marco a trazos que las
envuelve** —el rectángulo recto que las contiene, como en Figma e Illustrator, porque con varias
rotaciones distintas no hay una a la que seguir— y las asas son las suyas. El marco de cada capa
se sigue viendo, más fino, porque es lo que dice qué está marcado cuando las capas están lejos.

La decisión de producto la tomó Hugo: **escalar el conjunto separa las capas del centro común**,
no las hace crecer cada una en su sitio. Por eso posición y tamaño viajan en la MISMA escritura
(`transformNodes`), que es también lo que hace que el gesto entero sea una sola entrada de
historial. Girar las lleva alrededor de ese mismo centro; un lado estira solo en su eje. Arrastrar
ya movía todas y sigue igual. e2e `seleccion-multiple.mjs`.

### Importar PSD y .ai · lo que Hugo probó el 2026-09-20

Probó los dos importadores con material suyo. Sale un fallo de verdad, un límite
que no es un fallo, y una carencia con veredicto.

**✅ Arreglado — el `.ai` metía un fondo blanco.** Todas las capas entraban con un rectángulo
blanco detrás aunque el documento no tuviera fondo, y tapaba lo que hubiera debajo. La causa:
pdf.js pinta la página de blanco por defecto, que es lo correcto para una página y lo peor posible
para una capa. Se rasteriza ya con fondo transparente. Un PDF que sí lleve un blanco dibujado —una
mesa de trabajo rellena en Illustrator— lo sigue trayendo, y debe ser así. Comprobado en e2e con
un PDF cuya mitad no se pinta.

**✅ Mejorado — el `.ai` entra en una sola capa si en Illustrator no están sueltas.** No es un
fallo: un `.ai` normal no lleva capas de PDF, así que entra como un dibujo. El aviso dice ahora
cómo conseguirlas: Archivo › Guardar como › Adobe PDF, marcando «Crear capas de Acrobat a partir
de capas de nivel superior», y que lo que esté dentro de un grupo o de una subcapa entra junto.

**Los estilos de capa del PSD: análisis y veredicto.** Sombra, resplandor o trazo **no son píxeles
guardados en el fichero**: son una receta que Photoshop ejecuta al pintar, y por eso al importar
las capas se pierden. No es que Adobe no deje — no hay nada que leer. `ag-psd` sí entrega los
PARÁMETROS de cada estilo, así que reproducirlos es posible uno a uno:

| Estilo | ¿Hay equivalente aquí? | Coste |
|---|---|---:|
| Sombra paralela | **Sí, 1:1.** El efecto «Sombra paralela» ya tiene distancia, ángulo, tamaño, opacidad y color, que son exactamente los cinco campos que da `ag-psd` | 2-3 h |
| Superposición de color | Sí, con los efectos de color (color + opacidad + modo de fusión) | 1-2 h |
| Resplandor exterior | A medias: el «Resplandor» de aquí es un bloom sobre las luces, no un halo desde la silueta. Habría que comprobar si se parece lo bastante | 2-4 h, con riesgo |
| Trazo | No hay. Habría que escribir el efecto (dilatar el alfa y teñirlo) | 4-6 h |
| Sombra interior · Bisel · Satinado · Degradado · Motivo | No, y no compensan | — |

**Veredicto: se apunta, no se hace ahora.** Cubrir sombra y superposición de color son 4-6 h para
dos estilos de los diez, y el importador es una puerta de entrada, no el núcleo del producto.
Contra eso, lo que sí se hizo cuesta veinte minutos y resuelve los diez: **Photoshop tiene
Capa › Estilo de capa › Crear capas**, que convierte cada sombra, resplandor o trazo en una capa
de verdad — entra perfecta aquí y se sigue pudiendo mover. El aviso lo recomienda ahora por delante
de «Rasterizar estilo de capa», que también vale pero funde el estilo con la capa y ya no se
separa. Si algún día la importación de PSD se vuelve un camino de uso frecuente, la tabla de arriba
ya dice qué hacer y cuánto cuesta.

**Sigue pendiente de Hugo:** probarlo a fondo con más material suyo y decir qué falla.

### Capa de DEGRADADO ✅ *(2026-09-22 · tag previo `v0.23`)*

Un tipo de capa nuevo que **pinta un degradado**, con los estilos de Photoshop y todos sus mandos
numéricos audio-reactivos. Propuesta y construida el mismo día a petición de Hugo, fuera del orden
del plan («sé que nos saltamos el plan, pero hazlo ahora»).

**Cómo encaja.** Igual que la forma y el texto: `mediaType: 'gradient'` en `Layer` con su
`GradientState` (`store/tree.ts`), su registro en `src/gradient/` y sus acciones en el store
(`addGradient`, `setGradient*`, `applyGradientPreset`, destino de keyframes `gr`). Hereda sin nada
nuevo la colocación, la máscara, la fusión, los efectos, los keyframes y la modulación. Documento
**v22** (migración sin conversión: ninguna capa v21 podía serlo).

**Cómo se pinta.** El shader (`GRADIENT_FRAGMENT`) pinta en una textura del tamaño del lienzo y la
capa enseña un sprite de esa textura (`syncGradient` / `drawGradient` en `VisualEngine`). Son dos
pasos, y no el filtro puesto sobre el sprite, porque un filtro trabaja en espacio de PANTALLA: al
girar o escalar la capa se giraba el rectángulo pero no el degradado de dentro. Así se coloca
exactamente como una foto. Solo se repinta cuando cambia la firma de los valores ya modulados; un
degradado quieto se pinta una vez. El filtro va a la resolución del destino (`'inherit'`), así que
al exportar a 4K no se estira el de 1080p.

**Lo decidido (2026-09-22) y cómo quedó:**

1. **Tipos: los cinco de Photoshop.** Lineal, radial, angular, reflejado y rombo; el tipo es un
   mando más (se puede hacer saltar de estilo con el golpe). El de **forma libre** de Illustrator
   queda para una v2: necesita manipular puntos en el lienzo, como la pluma.
2. **La rampa no se modula; se modulan los números que la mueven** (decisión del 2026-08-08). El
   «los colores laten» sale del **desplazamiento**, el **tono**, la saturación y el brillo. Queda
   como ampliación posible un mando «Mezcla A→B» entre dos rampas.
3. **Mandos:** Colores (rampa), Tipo, Ángulo, Centro X/Y, Escala, Desplazamiento, Repetición
   (ninguna / repetir / espejo), **Invertir** (añadido: es un botón básico de Photoshop), Suavidad,
   Tono, Saturación, Brillo y Grano. La **opacidad no va aparte**: ya está en «Colocación» y es
   modulable; dos mandos para lo mismo confunden. La rotación continua sale con un LFO en el ángulo.
4. **La Escala 100 % cubre el lienzo en cualquier formato**: el lineal va de borde a borde según su
   ángulo, el radial y el rombo llegan a las esquinas. No se mide contra el lado corto, como las
   formas, porque un horizontal en 16:9 acabaría antes del borde derecho.
5. **Suavidad** se aplica al construir la tabla de colores (`buildGradientLut`, 256 pasos): a 100
   es la mezcla lineal y a 0 son bandas sólidas. Siempre lleva **un nivel de dither**, y el Grano va
   encima, determinista por fotograma de la canción.
6. **Ocupa todo el lienzo**; para limitarlo están la máscara y la colocación.
7. **Seis degradados de fábrica** (Negro a blanco, Puesta de sol, Neón, Océano, Espectro, Cromo),
   en muestras arriba de la sección. Un preset cambia **solo los colores**.

**Tests.** Unitarios de la tabla y del registro (`src/gradient/index.test.ts`) y de la migración;
e2e `tests/e2e/degradado.mjs` (39 comprobaciones: llena el lienzo, sentido del ángulo, los cinco
tipos, la colocación gira el degradado, cada mando, presets, LFO determinista, export al doble,
deshacer, botón del panel y guardar/recargar). **Sin caso en el golden de shaders** todavía.

### Aparcado a propósito

Música por live coding con una LLM (es un segundo proyecto: va a líneas futuras de la
memoria) · mascota SVG al estilo de Bloub · MIDI · vivir dentro del DAW · sample pack.

### Lo que espera algo de Hugo

- ~~**Cómo quiere el retardo de Duplicar**~~ — **resuelto el 2026-09-19**: Hugo eligió «copia a
  copia» en orden de lectura, frente a los anillos y la diagonal. El anillo de retardo pasó de 6
  ranuras a 11 (`MAX_PASOS` 9). Se queda escrito aquí porque esta lista llevaba dos días pidiendo
  una decisión ya tomada sesenta líneas más arriba.
- **La licencia**: la auditoría da por buena **GPL-3.0** y todo el árbol de dependencias es
  compatible, pero conviene elegirla a conciencia antes de publicar. Las tres candidatas reales:
  **GPL-3.0** (copyleft fuerte: quien distribuya un derivado publica su código; no obliga a nada a
  quien lo use como servicio web), **AGPL-3.0** (igual, y además cierra ese hueco: quien lo ofrezca
  como web ajena también publica) y **MPL-2.0** (copyleft por fichero, permite mezclarlo con
  software cerrado). Para el discurso del TFG —copyleft frente a los cerrados del mercado— la
  coherente es AGPL-3.0 si le preocupa que alguien lo monte como servicio de pago, y GPL-3.0 si
  prefiere la licencia más reconocida.
  **CERRADO el 2026-09-20: GPL-3.0.** Ya estaba decidida y verificada en
  `docs/INVESTIGACION-MERCADO.md` §7 y en la ficha de posicionamiento; esta lista la había
  reabierto sin motivo. Copyleft fuerte, que es el discurso que sostiene la memoria, sin la carga
  de red de AGPL, que solo haría falta con una versión web pública alojada. Si algún día la hay,
  se revisa.
- **Verificar los stems en el navegador** *(2026-09-22)*: arrancar `pnpm dev --port 5199
  --strictPort` para correr `tests/e2e/stems-separar.mjs`, y después, con ⌘⇧R, cargar temas
  propios, pulsar «Separar batería, bajo, voz y resto» en el panel de audio y escuchar cada
  pista. De esto depende hacer o no el paso 3. Ver `docs/SPIKE-STEMS.md`, punto 0.
- **Referencia visual del «Blop»**: sin ella no se puede estimar.
- Desde UDIT, no desde aquí: probar Ladybug y verificar Sketch Tools.

### Encaje con los hitos *(detalle en Notion, PLAN TFG)*

| Hito | Software hecho |
|---|---|
| Idea, 2026-11-02 | Bloque A |
| Entrega 1, 2027-01-18 (20 %) | Bloques B y C, y el D en marcha |
| Entrega final, 2027-04-26 (30 %) | Bloque D, el E resuelto (hecho o descartado por escrito) y el F al menos en Tauri + export |
| Tribunal 2027-05-17 · defensa 2027-06-01/04 (50 %) | Código congelado y demo grabada |

**Los tres avisos que no conviene olvidar:**

- Nada de lo hecho está probado **de oído**: los tests garantizan la matemática y los píxeles,
  no que suene bien con música de verdad.
- El **fotograma de referencia dependía del dispositivo de audio** hasta que se le fijó la
  frecuencia. Si vuelve a salir distinto sin motivo, mirar ahí antes que al código.
- **ProRes, H.265 y el vídeo con alfa no dependen de nosotros**: el navegador no los codifica.
  Llegan con Tauri.

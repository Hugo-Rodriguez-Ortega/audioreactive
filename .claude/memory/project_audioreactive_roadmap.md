---
name: project_audioreactive_roadmap
description: "ROADMAP.md en la raíz del repo guarda el análisis de código y el plan; desde el 2026-09-18 se entra por «Por dónde seguir», que es el plan de software del TFG con bloques A-G, costes y hitos."
metadata: 
  node_type: memory
  type: project
  originSessionId: 6ef3d135-0658-43d9-aeab-cf11b7266414
  modified: 2026-07-29T19:31:20.790Z
---

El análisis de código completo y el plan de mejora de Audio Reactive viven en
**`ROADMAP.md` en la raíz del repo** (escrito el 2026-07-27). Contiene los cuatro techos
arquitectónicos, 12 defectos concretos con `archivo:línea`, y el plan en fases.

**Cuando Hugo diga "¿podemos avanzar?" o similar: leer `ROADMAP.md` y seguir por donde
esté.**

**Estado (2026-09-18): Fases 0, 1 y 2 cerradas, Fase 3 abierta.** El orden de trabajo es la
sección **«Por dónde seguir»** de `ROADMAP.md`: el plan de software del TFG volcado desde
`plan_software.md` del hub UDIT, con los bloques A-G, los costes en horas y el encaje con los
hitos. Ver [[project_audioreactive_reparto_repos]] y [[project_audioreactive_plan_bloques]].
**`DOC_VERSION` = 21** desde el 2026-09-20 (v14 `pingPong`, v15 `random` del efecto, v16 `span` del nodo, v17 `keys` de los mandos, v18 `points` del LFO, v19 `points` de un trazado, v20 ajustes de profundidad, v21 tiradores de Bézier `hIn`/`hOut`). Al subirla hay que actualizar a mano el número en `tests/e2e/migrate-v1.mjs`: es un punto de control a propósito.

*Estado del 2026-07-29 (histórico):* Fase 0-mínima y Fase 1 completas; tocaba abrir la Fase 2.
Hechas: 1.1 registro de efectos, 1.2 multi-parámetro, 1.3 transform intrínseco de capa, 1.4
LFO, 1.5 `.arproj`, más el selector de carpeta al exportar y la estela partiendo la cadena.

**Los keyframes se aplazaron a la Fase 3 a propósito** (y Hugo lo aceptó): un LFO es una
fuente de señal, un keyframe es una línea de tiempo con edición, curvas y arrastre — el dato
es lo trivial y el trabajo es una interfaz entera. Aplazarlo no cuesta nada porque entran por
el mismo hueco de la unión `Modulation`, sin migrar el documento.

**Giro 3D** (`defs/distort.ts`, 2026-07-29): vuelca la capa sobre su eje X o Y con perspectiva.
Es una HOMOGRAFÍA resuelta en una pasada (rayo cámara→píxel cortado contra el plano girado), no
una aproximación; a 0° da la identidad exacta. Pasado de 90° muestra el dorso reflejado, gratis.
No da grosor, no sombrea y **dos capas giradas no se entrelazan en profundidad** — eso ya es un
motor 3D. Lleva dos guardas obligatorias (denominador ≈ 0 y `t ≤ 0`) o aparece basura más allá
de la línea de fuga. Es el efecto que más gana con un LFO bipolar.

**Umbral con niveles, Relieve y Calor (2026-08-06, sin migración — `DOC_VERSION` sigue en 8):**

- **Umbral** (`defs/color.ts`, mismo `type: 'threshold'`) ganó negro/blanco/gamma de entrada y
  «Suavidad». Los mandos nuevos tienen **default neutro** (0/1/1/0.02) y los completa
  `withRegistryDefaults` (useStore) ESTÁTICOS al cargar — ese es el mecanismo para añadir
  mandos a un efecto existente sin migración; el panel oculta mandos sin estado, así que sin
  ese relleno no aparecerían. Gotcha GLSL: con gamma neutra el `pow(l, 1.0)` se SALTA con un
  `if` — hay drivers donde no devuelve `l` exacto y cambiaría el render de proyectos viejos.
- **Relieve** (`defs/style.ts`, `type: 'bevel'`): altura = alfa + brillo·«Interior», Sobel con
  puntos separados por «Tamaño» (el truco de Median), luz direccional. **Color elegible** para
  luz y sombra (dos `colorParam`; blanco/negro por defecto = el comportamiento previo, pedido
  por Hugo como corrección). El premultiplicado juega a favor (fuera de la silueta la altura
  es 0 sin caso especial). No es distance field: pasado de ~20 px el filo se ablanda.
- **Calor** (`defs/distort.ts`, `type: 'heat'`): Heat Distortion de AE — 3 octavas de ruido de
  valor, DOS campos (uno por eje) ascendentes derivando en direcciones distintas. Tamaño en px
  del formato, amplitud corregida eje a eje. **Bordes FIJADOS** (corrección pedida por Hugo:
  el efecto recortaba/movía el encuadre): rampa que apaga el desvío hacia el borde de la capa
  con **zona muerta de un texel** — sin ella el contorno parpadeaba 1 px por el filtro
  bilineal. Verificado: capa opaca a sangre, 0 píxeles del marco cambian.
- **`RenderContext` ganó `songTime`** (el reloj de los LFOs). Preferirlo sobre `time` para
  cualquier efecto animado: preview == export y exportar dos veces da el mismo fichero (con
  `time`, el reloj del motor, NO — sigue solo para la onda expansiva). Gotcha derivado: en
  «Calor», «Agitación» y «Ascenso» entran ESTÁTICOS porque la fase es t·v y no la integral —
  modularlos da saltos de fase; el mando para el audio es «Intensidad».
- **Datamosh se evaluó y quedó FUERA** (decisión de Hugo): el real es corrupción de códec
  (inaccesible desde WebGL); la simulación sería de la familia de las estelas (motor). No
  retomarlo sin que lo pida.
- Los tres están en `golden-shaders.mjs` (Umbral con todo fuera del neutro; el Calor vigila
  además que `songTime` = 1.0 s en el render del test). **Golden re-baselinado pendiente o
  hecho según el estado del commit** — el hash nuevo va al commit.

**Median, sub-bucle de vídeo y mapa de tiempo (2026-07-30). `DOC_VERSION` = 8.**

- **Median** (`defs/style.ts`): mediana de 9 vecinos por red de ordenación. La red NO se puede
  reordenar a ojo (da algo plausible y falso); la buena es la de McGuire, comprobada contra una
  mediana real. Y los 9 muestreos van DESENROLLADOS: indexar un array con un contador propio no
  compila en GLSL (solo constantes o variables de bucle) y el fallo llega como
  "Could not initialize shader" sin decir dónde.
- **Sub-bucle de vídeo** (`engine/videoTime.ts` + `ui/ClipSection.tsx`): `Layer.clip` con
  `{start, length, unit: 'bars'|'seconds'}`. En compases la lista es DISCRETA y binaria (8…1/8)
  atada al BPM, y arrastrar mueve el tramo sin cambiar su longitud. En segundos hay una barra con
  corchetes. El tramo cuelga del arranque del bucle del audio (anidamiento). **Gotcha:** el
  `<video>` corre solo y se sale del tramo — hay que meterlo dentro de un SALTO, no con
  `playbackRate`, que tardaría segundos mostrando material de fuera.
- **Efecto «Velocidad»** (`defs/time.ts`, categoría nueva 'Tiempo', `kind: 'time'`, hecho el
  2026-07-30): acelera/frena el vídeo de la capa. El mando va en OCTAVAS (0 = natural, +1 =
  doble, −1 = mitad): simétrico en percepción, y 2^x nunca es 0. La posición pasa por el
  **mapa de tiempo** (`engine/timeMap.ts`: integral por trapecio, identidad exacta a velocidad
  1): en el motor vive por nodo (`timeMaps`), con clave de invalidación (efectos+tempo+LFOs
  referenciados+pista+duración), espectrograma cacheado (`specCache`, troceado con pre-roll
  descartado por el suavizado), tabla anterior conservada durante el recálculo y
  `engine.timeMapsReady()` que el exportador espera ANTES del primer fotograma.
  `shapedCurve` (timeMap.ts) es la réplica offline EXACTA de `shapedSignal`. El playbackRate
  usa `view.speedNow` como base de la corrección de deriva. NO va hacia atrás (playbackRate no
  admite negativos). Sin migración. **Gotcha de tests con vídeo:** saltos grandes pueden agotar
  el plazo de 300 ms de `seekVideos` y leer el fotograma anterior — reintentar el seek en el
  TEST, no tocar el motor (el export avanza de 1/30 en 1/30 y no lo sufre).
- **Carrera latente arreglada en los golden**: montaban la escena sin esperar a que terminara la
  restauración de sesión (asíncrona), y la hidratación la pisaba. Ahora esperan a
  `window.__projects.getState().activeId`.
- **Descartado por Hugo**: la mezcla seco/húmedo en todos los efectos (se había aprobado y luego
  se quitó). No rehacerla sin que la pida.

**PENDIENTES QUE HUGO PIDIÓ EXPRESAMENTE NO OLVIDAR:**

- **Capas generativas: tipografías, formas y trazados** — propuesto por Hugo el 2026-07-29. NO
  son efectos: son un TIPO DE CAPA nuevo (`mediaType` solo admite `'image' | 'video'`, y esto se
  dibuja en vez de venir de un fichero). Heredan gratis audio/LFO/compás porque sus mandos
  serían `ParamState`. Lo caro no es dibujar: son las FUENTES (hay que embeberlas o el export
  deja de ser reproducible) y la edición en lienzo. Tamaño de fase entera, va a la Fase 3, y el
  orden es formas → texto → trazados. Detalle en `ROADMAP.md`.

- **Ficheros locales con UNA CARPETA POR PROYECTO** (`proyecto.json` + medios sueltos +
  miniatura). Quiere que el trabajo viva en su disco, no solo en el navegador; le convenció
  esta estructura frente a reescribir un `.arproj` entero en cada autoguardado (un vídeo de
  200 MB se reescribiría con cada deslizador). Detalle completo en `ROADMAP.md`.

- **Mapa de degradado** (luminancia → rampa de colores, el duotono de Photoshop). Dijo
  "guárdatelo, no se te olvide". Es el primer efecto con parámetro NO numérico, así que
  obliga a extender el contrato (`ParamDef` solo admite números hoy).
- **Distorsión por onda senoidal** en X/Y: le gustó la idea cuando se propuso, aunque lo que
  pedía entonces era estirar/aplastar (ya hecho). `RenderContext` ya lleva `time`.

**Añadido el 2026-07-29, antes de entrar en la Fase 2** (encargos sueltos):

- **La opacidad es un canal de «Colocación»**, ya no una propiedad suelta del nodo, y va en
  **%** (0..100), no en 0..1. Ya no hay deslizador de opacidad en el panel de capas ni acción
  `setLayerOpacity`: se edita con `setTransformBase('opacity', …)`. **`DOC_VERSION` = 6.**
  En el motor la alfa se aplica en `animate` sobre `view.surface` (la superficie que eligió
  `syncLevel`), no al reconciliar: puede venir modulada y cambia en cada fotograma.
- Efectos nuevos: **Rejilla de cristal** (`defs/lens.ts`, refracción por celda + bisel +
  aberración solo en el canto) y **Relleno** (`defs/color.ts`, color plano respetando el alfa;
  con «Quitar blancos/negros» POR DEBAJO respeta ese recorte).
- **`ParamDef` admite `control?: 'color'`**: pozo de color en el panel y **sin bloque de
  modulación**. El valor sigue siendo un número (`0xRRGGBB`), así que no toca el esquema del
  documento ni las migraciones. Es el primer paso del mapa de degradado; falta decidir qué
  significa modular un color y falta el parámetro *rampa*.
- Dos efectos más en `defs/pattern.ts`: **Duplicar** (`duplicate`, copias compuestas de verdad
  —tope de 36, una lectura de textura por copia— con «Desorden» llevando de la cuadrícula
  clavada al desparramo) y **Simetría** (`mirror`, reflejo sobre UNA recta con ángulo y
  desplazamiento; 0 = eje vertical, 90 = horizontal, offset en % del lado CORTO).
  **Los dos trabajan en espacio corregido por `uAspect = width/height`** — sin eso, en 16:9 las
  copias de Duplicar salen estiradas y un eje a 45° sale torcido. **Verificado el 2026-07-29**
  renderizando 16:9 y 9:16 con un círculo de prueba (sigue redondo) y las tres convenciones del
  eje. En Duplicar, el tope de copias se aplica con un `if` sobre dos enteros y **NO con
  `min()`**: hay controladores cuyo compilador GLSL no resuelve la sobrecarga entera de `min` y
  abortan con *"no matching overloaded function"*, dejando el efecto sin filtro y sin error.

**LFO y BPM (1.4, hecho el 2026-07-29). `DOC_VERSION` = 7.** Decisiones que NO hay que
deshacer:

- **Los LFOs son del PROYECTO** (`doc.lfos`, con nombre) y cada mando se engancha a uno por
  id (`mod = { kind:'lfo', amount, lfoId }`). NO un LFO dentro de cada mando: así dos capas
  enganchadas al mismo respiran en fase y cambiar su división mueve la pieza entera.
- **El LFO NO tiene estado**: la fase se calcula entera desde el tiempo de CANCIÓN
  (`engine/lfo.ts`, funciones puras). De ahí sale que pausar no lo desincronice, que un scrub
  lo recoloque y que el export coincida con la preview. El motor tiene `songTime` aparte de su
  reloj `t`, y el exportador pasa el instante de cada fotograma: `renderFrame(dt, start+i·dt)`.
- **Bipolar** (señal −1..1) es la capacidad que el sonido no tiene: su señal es 0..1 y siempre
  empuja hacia el mismo lado, así que un balanceo de −5° a +5° era inexpresable.
- **El BPM se PROPONE y se guarda en el documento**, editable, con ×2/÷2 y tap tempo. No se
  recalcula al cargar: si no, un proyecto viejo se vería distinto al cambiar el detector.
- **El fallo de octava se resuelve mirando el CONTRATIEMPO** (`fixOctave` en `engine/tempo.ts`),
  no empujando el resultado a una franja "normal" de BPM — eso arregla el drum and bass
  rompiendo el hip-hop lento.
- **El periodo se afina optimizando la rejilla sobre todo el tema** (`refinePeriod`), no solo
  con el pico de la autocorrelación: a 140 BPM el escalón entero son ~1,6 BPM = 0,9 s de
  deriva al final de un tema de 4 min.
- **`normalizeMod` respeta la fuente**: aplastar todo a `kind:'audio'` al cargar dejaba quieto
  un proyecto con LFOs sin avisar de nada.
- **Lo que no es un efecto NO lleva la clase `.effect-card`** — la tarjeta de LFO usa
  `.lfo-card`. Se cobró tres tests del lab: el panel de Ritmo está en la columna IZQUIERDA, o
  sea antes en el DOM, y pasaba a ser el primer `.effect-card` de la página. Es el mismo
  gotcha ya anotado del bloque «Colocación».

Comandos de verificación — **correrlos siempre antes de dar algo por bueno**:

- `pnpm check` = tsc strict + oxlint + vitest (166 tests).
- Con `pnpm dev --port 5199 --strictPort` levantado: `pnpm test:visual` (golden frame; se
  acepta un cambio intencionado con `--update` y el hash nuevo va al commit) y
  `pnpm test:e2e` (8 scripts: migración v1 real, selector de guardado, orden de la estela,
  valores a mano, almacenamiento, **LFO**, **tramo de vídeo** y **velocidad de vídeo** — los
  tres últimos exigen que el mismo instante de canción dé el mismo fotograma y que el export
  coincida con la preview).
- Los 6 scripts de `~/Claude/playwright-lab/audioreactive-*.js`.

Decisiones estructurales que NO hay que deshacer:

- **Una migración no puede leer el registro de efectos.** `migrations.ts` lleva su tabla
  `V1_PARAM_KEY` escrita a mano y congelada: es un documento histórico.
- **Un mando que una versión nueva añade a un efecto existente entra ESTÁTICO** (amount 0).
  Abrir un proyecto guardado no puede cambiar cómo se ve. Igual al aplicar un preset viejo.
- Los **presets** se migran aparte (`migrateEffectChain`): viven en localStorage.
- Las urls `blob:` se sueltan al CERRAR proyecto, no al borrar capa (deshacer resucita la
  capa con la misma `imageUrl`).
- `store/tree.ts` es el modelo de datos y **no depende de nadie**: no meterle imports del
  store. `engine/shaping.ts` es matemática pura y testeable.
- Los filtros que giran/zooman se anclan al centro en CADA fotograma, no al crearse.
- **Un shader propio se escribe con `makeShader` de `engine/shader.ts`** y vive junto a su
  efecto en `effects/defs/`. `customFilters.ts` solo guarda ya el de máscara (usa una segunda
  textura, que la fábrica no cubre). En el preámbulo hay `lumaOf`, `sampleAt`, `uvToCanvas`,
  `canvasToUv`, `hash21`, `rotate2d`, `pixelSize`. **`fwidth()` NO está disponible.**
  El motivo (descubierto el 2026-09-12): PixiJS compila en **GLSL ES 1.00** todo fragment que no
  traiga `#version 300 es`, traduciendo `in`/`out`/`texture()` con `#define`. `makeShader` admite
  `es300: true` para lo que solo existe en ES 3.00 (`textureLod`, `textureSize`, `fwidth`…); hoy
  solo lo usan las Bolas. No activarlo en un shader con fotograma de referencia sin re-comprobarlo.
- **Texturas con mipmaps en PixiJS (2026-09-12), dos trampas silenciosas:** los niveles se calculan
  UNA vez en la primera subida y `resize` no los rehace (fijar `mipLevelCount` antes de
  redimensionar y no nacer de 1 px); y en WebGL2 **el sampler se cachea por combinación de
  parámetros del estilo y se comparte entre texturas**, con el modo de mipmap que fijó la primera en
  crearlo. Una textura con mipmaps necesita un estilo propio: `mipmapFilter: 'nearest'` (que además
  obliga a Pixi a escribir el filtro de reducción) y la mezcla entre niveles en el shader. Ver
  `engine/glyphAtlas.ts`.
- **Ojo cuidado con las unidades de centro de pixi-filters**: `BulgePinchFilter` lo quiere
  NORMALIZADO (0..1); `TwistFilter`, `ZoomBlurFilter`, `RadialBlurFilter` y `ShockwaveFilter`
  lo quieren en PÍXELES. Comprobar siempre el `.d.ts` antes de dar por hecho.
- **`pnpm test:visual` son DOS golden frames**: `golden-frame.mjs` (filtros de pixi-filters) y
  `golden-shaders.mjs` (los shaders propios). El segundo es el que caza que la fábrica o el
  preámbulo se rompan.
- Los tests e2e buscan los canales de colocación **por etiqueta, no por posición**: añadir un
  canal no debe romperlos.
- **Escala, rotación y posición NO son efectos**: son `node.transform` (`store/transform.ts`).
  No devolverlas a la cadena — se acumulaban de forma conmutativa y arrastrarlas no hacía nada.
- **EL PRIMERO DE LA CADENA ES EL ÚLTIMO EN APLICARSE** (arriba va encima, como en el panel
  de capas). `syncFilters` invierte con `.reverse()` para PixiJS, que aplica `filters[0]`
  primero. No "corregirlo" pensando que es un error: es la convención elegida, coherente con
  las capas y con que los efectos nuevos entren arriba.
- **La posición de «Estelas» parte la cadena de filtros** (`syncFilters`): lo que está por
  DEBAJO se aplica al fotograma antes de acumular; lo de por ENCIMA, al rastro ya acumulado.
- El bloque «Colocación» **no lleva la clase `.effect-card`** (usa `.node-transform`): si la
  llevara, cualquier selector de tarjetas de efecto —código o test— se lo encontraría por medio.
- **El destino del export se pide ANTES de renderizar**, dentro del manejador del clic:
  `showSaveFilePicker` exige activación reciente y caducaría tras un render largo.
  Los tests del lab que esperaban un evento `download` ya están adaptados con un doble.

**Idioma:** el código nuevo (`effects/types.ts`, `registry.ts`, `defs/*`) va en inglés. La
traducción del resto queda como **pasada propia y mecánica** antes de abrir el repo — no
mezclarla nunca con un refactor, o el diff es irrevisable.

Dato verificado: `"strict": true` da **0 errores**. `noUncheckedIndexedAccess` da 41, casi
todos ruido en los bucles de `fft.ts` — no compensa.

Ver [[project_audioreactive_prioridades]] y [[project_audioreactive_stack]].

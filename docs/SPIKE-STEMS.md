# Spike: separar el audio en stems en el navegador

Punto 11 del plan de software (Bloque E). Fecha: **2026-09-19**. Pregunta: ¿se puede dividir la
canción importada en 3-4 pistas (voz, batería, bajo, resto) dentro del navegador, para que un
mando reaccione a UN instrumento en vez de a una banda de frecuencias?

**Veredicto: sí.** El 19 de septiembre la respuesta era «por la vía de Spleeter»; el 20, tras
agotar la búsqueda open source (ver la revisión al final), es **MDX-Net Track A**: cuatro stems,
ya exportado a ONNX, con los pesos en CC BY 4.0 y corriendo en WASM a 1,27 s por cada 11,9 s de
audio. Demucs, la vía de más calidad, queda descartada por licencia de pesos. Medido en el Mac de
Hugo (M4 Pro, Chrome sin cabeza).

> El **plan vigente** es el de la revisión del 2026-09-20, al final del documento. Lo que viene
> ahora es el spike original del día 19, que se deja entero porque explica por qué se descartó
> cada cosa.

---

## Candidatos y licencias

La licencia descarta antes que el rendimiento, porque el proyecto va a ser GPL-3.0 y usable:

| Modelo | Stems | Pesos | ¿Vale? |
|---|---|---|---|
| **Spleeter** (Deezer) | 2, 4 o 5 | **MIT** | **Sí.** |
| HTDemucs (Meta) | 4 (6 en una variante) | Código MIT; pesos entrenados con MUSDB, un conjunto de datos solo para investigación | Dudoso: habría que confirmarlo antes de distribuirlo. |
| Open-Unmix UMX-L | 4 | **CC BY-NC-SA** (no comercial) | No. |

## Lo que se midió

**HTDemucs** (`ModernMube/HTDemucs_onnx`, 174 MB): **no arranca** en onnxruntime-web, ni con
WebGPU ni con WASM. Está exportado con el exportador dinámico de PyTorch, que deja operadores de
secuencias (`SplitToSequence`) que el runtime del navegador no ejecuta. Para usarlo habría que
re-exportarlo con un segmento de duración fija y la STFT fuera del modelo: ese es el trabajo de
«una semana» que preveía el plan, y la licencia de los pesos sigue sin estar clara.

**Spleeter, 2 stems** (voz y acompañamiento; `csukuangfj/sherpa-onnx-spleeter-2stems-fp16`,
~20 MB por stem):

| Motor | Por trozo de 11,6 s | Un tema de 3 min (16 trozos × 2 stems) |
|---|---:|---:|
| WebGPU | **15 ms** | < 1 s |
| WASM (sin GPU) | 258 ms | ~8 s |

El modelo recibe el espectrograma de magnitud (STFT de 4096 con salto de 1024, 1024 bins) y
devuelve el del stem. Falta sumar el coste de la STFT en JavaScript, que el proyecto ya hace para
el análisis (`engine/fft.ts`, en un worker).

## Por qué encaja tan bien

Para que un mando **reaccione** a la batería no hace falta RECONSTRUIR el audio de la batería:
basta con su espectrograma. Spleeter produce justo eso, y el motor ya mide la energía por bandas
sobre un espectrograma precalculado (el mismo camino del export offline y de los mapas de
tiempo). Por eso la integración es corta:

1. Al cargar el tema, un worker calcula los espectrogramas por stem (una vez, en segundos).
2. `AudioModulation` gana un campo `stem` («Toda la mezcla», «Voz», «Batería», «Bajo», «Resto»),
   al lado de la banda que ya tiene.
3. La energía del mando se lee del espectrograma de ese stem. Todo lo demás (respuesta, golpe,
   auto-gain, export) no cambia.

## Plan propuesto

| Paso | Qué | Horas |
|---|---|---:|
| ~~1~~ | ~~Convertir el modelo de **4 stems** de Deezer a ONNX (tf2onnx) y comprobar que corre en onnxruntime-web; sherpa-onnx solo publica el de 2~~ — **ya no hace falta**: MDX-Net Track A viene en ONNX (revisión del 20) | ~~2-4~~ |
| 2 | Worker de separación: STFT, los modelos y espectrogramas por stem, con caché por tema y aviso de descarga (113 MB la primera vez con MDX-Net) | 5-7 |
| 3 | `stem` en la modulación por sonido (migración), selector en el panel y lectura en el motor (vista previa y export) | 4-6 |
| **Total** | | **9-13** |

## Revisión del 2026-09-20 — alternativas open source al paso 1

Hugo pidió agotar la vía open source antes de preguntar a nadie. Lo buscado ese día cambia el
paso 1 y cierra del todo la vía de Demucs:

**Demucs queda descartado, y ya no por duda.** Su autor lo dice por escrito: *«The model weights
are not covered by the MIT license, and are provided only for scientific purposes»* (adefossez,
`facebookresearch/demucs` #327). Eso vale también para los exports ONNX que han aparecido desde el
spike (`StemSplit/demucs-onnx`, `htdemucs-onnx` en Hugging Face): **su MIT cubre el código de
exportación, no los pesos**, aunque su página diga «MIT-licensed, matching the original
HT-Demucs». Para un proyecto que se va a publicar, no sirve. De paso resuelve el otro problema que
medía el spike: sí hay exports que arrancan en `onnxruntime-web`, así que el bloqueo técnico ya no
existe — el que queda es el de licencia, que es el que no se puede rodear.

**Candidatos con los pesos de verdad libres**, por si interesa más calidad que Spleeter:

| Modelo | Stems | Pesos | Estado |
|---|---|---|---|
| **Spleeter** (Deezer) | 2, 4, 5 | MIT, del propio Deezer | La vía segura, la del spike. Solo hay ONNX publicado de 2 stems (`sherpa-onnx`); el de 4 hay que convertirlo con tf2onnx. |
| **MDX-Net Track A** (kuielab) | **4, ya en ONNX** | MIT en el repo oficial | `kuielab/mdx-net-submission`, rama `leaderboard_A`: los cuatro modelos (voz, batería, bajo, resto) se bajan hechos de Zenodo (`onnx_A.zip`). Entrenado solo con MUSDB18-HQ. **Se ahorra el paso 1 entero.** |
| **UVR (MDX-NET y VR)** | 2 casi siempre | MIT **con crédito obligatorio** a UVR (Anjok07, aufr33) | Más calidad en voz; hay que citarlos. |
| Kim Mel-Band RoFormer | voz | MIT | El más moderno de los libres. |

**Comprobado el mismo día. MDX-Net Track A vale, y el paso 1 se cierra.** Se bajó `onnx_A.zip`
de Zenodo y se midió en el Mac de Hugo (M4 Pro, 12 núcleos; Chrome sin cabeza servido con
`Cross-Origin-Opener-Policy`/`Embedder-Policy` para que WASM pueda usar hilos):

| | MDX-Net Track A | Spleeter 2 stems (spike del 19) |
|---|---|---|
| Tamaño por stem | **28,3 MB** (4 stems = 113 MB) | ~20 MB |
| Entrada / salida | `float32 [1, 4, 2048, 512]` — la STFT compleja de los dos canales | espectrograma de magnitud |
| Audio por pasada | 11,9 s (salto de 1024, 512 tramas a 44,1 kHz) | 11,6 s |
| Crear la sesión | 0,7-0,9 s | — |
| WASM, 8 hilos | **1,27 s** por pasada y stem | 258 ms |
| WebGPU | peor que WASM (ver abajo) | 15 ms |

Con WASM, un tema de 3 minutos son 16 pasadas × 4 stems ≈ **81 s** la primera vez, y después sale
de la caché. Es tiempo de sobra para un editor que ya precalcula el espectrograma al importar la
canción.

**WebGPU aquí no sirve, y conviene no perder tiempo con ello.** Con Spleeter era el camino rápido
(15 ms); con MDX-Net la primera pasada tarda **153 s** —reproducido dos veces: 154,9 s y 153,2 s—
compilando los shaders, y las tres pasadas siguientes no llegaron a terminar en más de diez
minutos de margen. Son convoluciones mucho más grandes (2048 × 512) y el runtime acaba yendo y
viniendo entre GPU y CPU. Queda **WASM con hilos como el camino bueno** para este modelo, lo que
además obliga a servir la aplicación con `Cross-Origin-Opener-Policy: same-origin` y
`Cross-Origin-Embedder-Policy: require-corp`; sin esas dos cabeceras no hay `SharedArrayBuffer`,
WASM cae a un solo hilo y el tiempo se multiplica. **Es la única condición nueva que la separación
le impone al resto del proyecto** y hay que comprobar que no rompe nada de lo que ya se carga de
fuera. La medida se hizo en Chrome sin cabeza; en el Chrome de Hugo, con GPU de verdad, WebGPU
podría comportarse mejor, pero el plan no debería depender de ello.

**Comprobada la condición COOP/COEP antes de escribir nada (2026-09-20).** Era el riesgo que
podía tumbar el plan, porque WASM solo usa hilos si la página está aislada entre orígenes, y ese
aislamiento puede romper lo que se cargue de fuera. Dos hallazgos:

1. **La aplicación no carga NADA de fuera**: las cinco fuentes van embebidas, no hay CDN ni script
   externo en el `index.html`. Por ahí no hay problema.
2. **Salvo una cosa, y es importante:** el mapa de profundidad baja los pesos del modelo del CDN
   de Hugging Face en tiempo de ejecución, y ese CDN **no manda la cabecera
   `Cross-Origin-Resource-Policy`** (comprobado con `curl -I`: manda `Access-Control-Allow-Origin`
   pero no `CORP`). Con `Cross-Origin-Embedder-Policy: require-corp` esa descarga **se bloquea** y
   la profundidad deja de funcionar.

Así que **no se puede usar `require-corp`**. La salida es
**`Cross-Origin-Embedder-Policy: credentialless`**, que deja pasar los recursos de fuera pedidos
sin credenciales y sigue habilitando `SharedArrayBuffer`. Lo soporta Chrome —que es el navegador
del proyecto— y no Safari, que de todos modos tampoco es objetivo hoy.

La alternativa de fondo, y que hay que hacer igual para el paquete que se distribuye y para Tauri,
es **servir los pesos del modelo de profundidad desde el propio origen** en vez del CDN. El día
que se haga, `require-corp` vuelve a ser posible y el proyecto deja de depender de que Hugging Face
siga en pie.

**La cabecera hay que ponerla en dos sitios:** el servidor de desarrollo (`vite.config.ts`, que
Hugo arranca) y el despliegue del paquete distribuible.

**La licencia también se cierra, y a favor.** El registro de Zenodo que publica los pesos
(`10.5281/zenodo.6513062`, *KUIELab-MDX-Net: A Two-Stream Neural Network for Music Demixing*) está
bajo **Creative Commons Attribution 4.0**: se pueden redistribuir, también en un producto, con
crédito a los autores. Eso es lo que faltaba — el `LICENSE` del repo es MIT pero, como en Demucs,
habla del código y no de los pesos; aquí los pesos llevan su propia licencia y es permisiva. CC BY
4.0 es compatible con GPL-3.0 en un solo sentido (se puede meter en un proyecto GPL, no al revés),
que es justo lo que hace falta.

**Queda como deuda:** citar a KUIELab (Choi, Kim, Kim, Lee; ISMIR 2021 MDX Challenge) en los
créditos y en el `NOTICE` del repo el día que se integre.

**Preguntar al hermano de Álvaro queda como última opción**, no como primer paso (Hugo,
2026-09-20).

**Límites:**

- Solo con fichero: en directo no hay canción entera que separar de antemano.
- Spleeter separa peor que Demucs (se cuela algo de un instrumento en otro), pero para modular
  un efecto basta con que la batería domine en su stem.
- **Pendiente de Hugo:** probar la separación con temas suyos antes de comprometer el paso 3.
  (Preguntar al hermano de Álvaro se movió a última opción el 2026-09-20: primero se agota la vía
  open source.)

---

## Lo construido el 2026-09-20 (noche)

El paso 2 del plan, a medias y con lo difícil resuelto. Todo lo que hay está probado.

**Los parámetros del modelo, sacados de la fuente.** `configs.py` de `kuielab/mdx-net-submission`
dice exactamente con qué se entrenó cada uno, y ninguno se puede redondear: una ventana de otro
tamaño da un resultado convincente y completamente equivocado.

| Stem | Ventana (`n_fft`) | Alcance con 2048 bins |
|---|---:|---:|
| Batería | 4096 | hasta 22 kHz |
| Voz | 6144 | hasta 14,7 kHz |
| Resto | 8192 | hasta 11 kHz |
| Bajo | 16384 | hasta 5,5 kHz |

Salto de 1024 y trozos de 523.264 muestras (11,9 s), de los que se tira media ventana por cada
lado. Lo interesante del diseño: **cada instrumento se analiza con la resolución que necesita** —
el bajo con una ventana ocho veces más larga, finísima en frecuencia, y la batería con la más
corta, porque de un golpe lo que importa es cuándo.

**Lo que ya existe en el repo:**

- `src/engine/stft.ts` — STFT y su inversa, con la ventana Hann *periódica* de PyTorch y trama
  centrada. 5 tests: lo que se vigila es que desmontar y volver a montar el audio lo devuelva
  igual, porque de eso cuelga todo lo demás.
- `src/engine/stemModels.ts` — la forma del modelo y la aritmética alrededor: troceado, el tensor
  `[1, 4, 2048, 512]` (real e imaginario de cada canal) y la vuelta a audio en mono. 7 tests,
  incluido **el caso identidad**: si el modelo devolviera lo que le entra, tiene que salir la
  mezcla. Es lo que demuestra que entrada y salida encajan de verdad.
- `src/engine/stems.worker.ts` — el worker que ejecuta los cuatro ONNX y devuelve el audio de cada
  instrumento en mono, con avisos de progreso.
- `vite.config.ts` — las cabeceras COOP/COEP `credentialless`. **Comprobado en el navegador:**
  `crossOriginIsolated === true`, `SharedArrayBuffer` disponible, la descarga del CDN de Hugging
  Face sigue funcionando y el e2e de profundidad sigue en verde.
- Los cuatro modelos en `public/modelos/stems/`, fuera de Git (`.gitignore`).

**La decisión de diseño que ahorra más trabajo:** el worker devuelve **audio**, no espectrogramas.
Con el audio del stem en la mano, el worker de espectrograma que ya existe hace su trabajo de
siempre y **nada del motor tiene que aprender qué es un stem** — ni las bandas, ni la respuesta,
ni el auto-gain, ni el export. Solo cambia de qué pista se pide el análisis.

## Lo construido el 2026-09-22

**El cliente y el banco de pruebas.** Paso 1 de la lista anterior hecho, más una interfaz mínima
para que Hugo pueda juzgar la separación antes del paso 3.

- `src/engine/stemsClient.ts` (commit `df3927d`) — separa UNA vez por tema (dos clics se enganchan
  a la separación en curso), agrega el progreso de los cuatro modelos a un solo número y entrega
  cada pista al worker de espectrograma con su clave `<url>#drums`. `stemsClient.filas(stem, …)`
  da las filas de un stem igual que `spectrogramClient.rows` las de la mezcla.
- **El remuestreo a 44,1 kHz, que no estaba en ningún sitio.** `decodeAudioData` remuestrea a la
  tasa del `AudioContext` (48 kHz en el Mac de Hugo) y los pesos están entrenados a 44.100:
  separar ese buffer estira cada ventana un 8,8 % y devuelve algo que SUENA a instrumentos
  separados y está mal. El cliente devuelve el audio a 44.100 con un `OfflineAudioContext` antes
  de meterlo al modelo, y declara las pistas a esa tasa. `RATE_MODELO` en `stemModels.ts`.
- `spectrogram.worker.ts` guardaba una sola pista; ahora seis por clave (la más vieja fuera), para
  que la mezcla y un stem pedidos en el mismo fotograma no se echen el uno al otro.
- `src/ui/StemsSection.tsx` + `src/engine/stemAudition.ts` — en el panel de audio, bajo
  «Latencia del equipo»: «Separar batería, bajo, voz y resto», barra de progreso y cuatro botones
  para escuchar cada instrumento **solo**, desde el cabezal y con el tema en pausa. Decisiones de
  Hugo del 2026-09-22: solo escuchar en la app (sin descargar WAV), los cuatro de golpe, en el
  panel de audio. La escucha va por su propio `AudioContext` a 44,1 kHz, fuera del grafo que
  alimenta a los visuales.
- `tests/e2e/stems-separar.mjs` — de punta a punta con los modelos de verdad: aislamiento,
  remuestreo (WAV a 48 kHz a propósito), duración y ausencia de NaN en las cuatro pistas, filas de
  un stem y de la mezcla a la vez, marcar y desmarcar al escuchar, y que la segunda vez no se
  vuelve a separar. **Escrito pero SIN CORRER**: necesita el servidor de desarrollo, que arranca
  Hugo.

## Lo que queda

0. **Comprobar que funciona en el navegador** (pendiente desde el 2026-09-22). Todo lo de arriba
   pasa type-check, lint y los tests unitarios, pero **ni el worker de separación ni la interfaz
   se han visto funcionar todavía en un navegador**. Hace falta, en este orden:
   1. Hugo arranca `pnpm dev --port 5199 --strictPort` y se corre
      `node tests/e2e/stems-separar.mjs 5199`. Si pasa, se añade a `test:e2e` en `package.json`.
   2. Lo que más puede fallar, por no haberse ejecutado nunca: que `onnxruntime-web` encuentre sus
      `.wasm` desde el worker con Vite, que la sesión de ONNX acepte el nombre de entrada del
      modelo, la memoria con un tema largo (cuatro pistas de 3 min son ~127 MB) y que el mensaje
      de error cuando faltan los modelos se reconozca bien.
   3. Hugo recarga a fondo (⌘⇧R), carga temas suyos y escucha cada stem. **Esto es lo que decide
      si se hace el paso 3**: si la separación no sirve con su música, se valora Spleeter o se
      aparca.
2. **El paso 3**: campo `stem` en `AudioModulation` (migración a la v22), selector en el panel al
   lado de la banda, y que el motor lea las filas con `stemsClient.filas`.
3. **Dónde viven los modelos.** Hoy están en `public/` porque los bajé a mano, y así el servidor de
   desarrollo los sirve desde el propio origen. Para distribuirlo hay que resolverlo: **Zenodo no
   manda `Access-Control-Allow-Origin`** (comprobado), así que el navegador no puede bajarlos de
   ahí, y tampoco hay espejo de Track A en Hugging Face. Las salidas son subirlos a un repo de
   Hugging Face de Hugo o meterlos en el paquete que se distribuye.
4. **La caché.** Separar un tema de tres minutos son unos 80 s de inferencia más la STFT en
   JavaScript. Hoy las pistas viven en memoria mientras dura la sesión. Guardar las cuatro en crudo
   son 127 MB por canción, demasiado para IndexedDB: lo razonable es cachear el ESPECTROGRAMA ya
   calculado de cada stem (unos 22 MB) y no el audio.

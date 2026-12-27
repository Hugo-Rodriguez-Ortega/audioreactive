# Auditoría 11 · Análisis de audio y exportación

Fecha: 2026-12-27 · Commit auditado: `2dd89af` · Equipo objetivo: MacBook Air M1/M2.

**Método.** Lectura del código, más una comprobación ligera en Node de las funciones puras (`tempo.ts`, `fft.ts`, `bands.ts`, `shaping.ts`). No se ha arrancado ningún servidor ni navegador, así que los tiempos y la memoria reales en Chrome quedan por medir.

**Confianza.** «Comprobado leyendo»: el defecto se sigue del código. «Comprobado ejecutando»: además se reprodujo en Node. «Hipótesis a medir»: falta verlo en el navegador.

**Esfuerzo.** Horas de una persona que conozca el proyecto, con su test incluido. Son estimaciones.

**Rutas.** Sin carpeta, los archivos están en `src/engine/`.

## Resumen

| Severidad | Hallazgos |
|---|---:|
| Crítica | 0 |
| Alta | 7 |
| Media | 12 |
| Baja | 5 |

| ID | Severidad | Horas | Qué |
|---|---|---:|---|
| AUD-1 | Alta | 1 | Cambiar de canción mientras se decodifica la anterior analiza la canción equivocada |
| AUD-2 | Alta | 4 | Un fallo de worker cuelga el export, y Cancelar solo funciona dentro del bucle |
| AUD-3 | Alta | 2 (parche) / 10 (solución) | Una búsqueda de vídeo de más de 300 ms codifica un fotograma equivocado sin avisar |
| AUD-4 | Alta | 4 | El export hereda el estado de la vista previa y arranca con un golpe falso |
| AUD-5 | Alta | 2 | Si fallan los stems o la profundidad, el export termina «bien» sin el efecto |
| AUD-6 | Alta | 3 | La separación de la canción anterior sigue viva y contamina la nueva |
| AUD-7 | Alta | 8 | La memoria crece con la duración: unos 750 MB con 5 min y stems |
| AUD-8 | Media | 2 | Se puede editar el documento, incluido el formato, durante el render |
| AUD-9 | Media | 5 | El modo golpe depende de los fps, y los stems pierden subidas a 24 y 30 fps |
| AUD-10 | Media | 1 | El detector de tempo se desvía 10 ms cada 20 s de canción |
| AUD-11 | Media | 1,5 | ⏺ Grabar con fichero adelanta el sonido unos 43-46 ms |
| AUD-12 | Media | 2 | Los errores al arrancar una grabación dejan el motor y el fichero abiertos |
| AUD-13 | Media | 1 | Un fallo al preparar el render deja la aplicación congelada |
| AUD-14 | Media | 2 | El export en tiempo real no vigila la pestaña oculta ni una pausa externa |
| AUD-15 | Media | 3 | Profundidad: el fallo del modelo es permanente y los mapas no se liberan |
| AUD-16 | Media | 2 | Los códecs se sondean a 1080p30, no con la configuración real |
| AUD-17 | Media | 1 (texto) / 6 (alfa) | La interfaz promete transparencia, pero el lienzo es opaco |
| AUD-18 | Media | 3 | Trabajo por muestra de los stems en el hilo principal |
| AUD-19 | Media | 1 | Decodificaciones simultáneas del mismo fichero |
| AUD-20 | Baja | 1 | Cancelar deja un archivo de 0 bytes |
| AUD-21 | Baja | 1 | El export a disco no comprueba tamaño ni espacio |
| AUD-22 | Baja | 4 | La FFT recalcula factores y no aprovecha que la señal es real |
| AUD-23 | Baja | 1 | La estimación de tempo bloquea el hilo principal por tramos |
| AUD-24 | Baja | 0,2 | `fmtSecs` puede mostrar «0:60» |

**Orden propuesto:** AUD-1, AUD-10, AUD-5, AUD-13 y AUD-8 (cortos y con efecto directo), después AUD-2, AUD-6 y AUD-4, y por último AUD-3 y AUD-7.

## Severidad alta

### AUD-1 · Las muestras de una canción se guardan con la clave de otra
- **Dónde:** `spectrogramClient.ts:80-104`; `decode()` en `audio.ts:267-275`.
- **Qué pasa:** `asegurarCargada` espera a `decode()` y después lee `sourceUrl`. Si la canción cambió de A a B durante la espera, recibe las muestras de A y las carga en el worker con la clave de B. La petición de B se une a la carga en curso (`:84`), así que nadie lo corrige. La sonoridad, los mapas de tiempo, el scrub y el espectrograma del export de B salen de A. El audio del vídeo sí es el de B.
- **Reproducir:** cargar un MP3 largo e, inmediatamente, otro distinto. Comparar `trackLufs` con el de cargar solo el segundo. En un test, un `decode()` retardado lo hace determinista.
- **Ganancia:** desaparece un export incorrecto y silencioso que dura hasta volver a cambiar de canción.
- **Arreglo:** capturar la clave antes de `decode()` y comprobar que sigue vigente. Si cambió, repetir con la nueva. Guardar `cargando` junto a su clave. `stemsClient.ts:172` ya hace esta comprobación.
- **Confianza:** comprobado leyendo.

### AUD-2 · Un worker que falla cuelga el export y no se puede cancelar
- **Dónde:** `spectrogramClient.ts:48-70`, `stemsClient.ts:73-89`, `exporter.ts:514-567` y `:615-624`; botón en `src/ui/ExportPanel.tsx:433`.
- **Qué pasa:** los clientes no escuchan `onerror` ni `onmessageerror`, y `spectrogram.worker.ts` no captura excepciones. Si falla una reserva de memoria, la promesa no se resuelve nunca. Además, `isCancelled()` solo se consulta dentro del bucle de fotogramas: no durante el análisis, la separación de stems (unos 80 s según `stemCache.ts`), la profundidad ni el pre-roll del eco. `isExporting` queda en `true` y bloquea transporte y proyectos.
- **Reproducir:** lanzar un `throw` en el worker al recibir `rows` y exportar. Para la cancelación, exportar un proyecto con stems sin caché y pulsar Cancelar al empezar.
- **Ganancia:** Cancelar responde siempre y un fallo se convierte en un mensaje.
- **Arreglo:** respuesta `error` en el worker con `try/catch`; `onerror` que rechace todas las peticiones pendientes y recree el worker; un `AbortSignal` común para todas las esperas del export.
- **Confianza:** comprobado leyendo. El umbral de memoria que lo dispara es hipótesis a medir.

### AUD-3 · El límite de 300 ms por búsqueda acepta un fotograma equivocado
- **Dónde:** `VisualEngine.ts:2217-2253`, sobre todo `:2243`; se llama desde `exporter.ts:571`.
- **Qué pasa:** si `seeked` no llega en 300 ms, la promesa se resuelve igual y se codifica lo que hubiera. No hay reintento, contador ni aviso. El resultado depende de la carga del equipo, justo lo que el render offline quiere evitar. Cada temporizador queda vivo aunque la búsqueda termine antes. Cada fotograma paga además una búsqueda completa de `<video>`.
- **Reproducir:** vídeo 4K H.264 con fotogramas clave muy separados, dos capas de vídeo y CPU limitada. Contar cuántas veces gana el temporizador y comparar los hashes de dos secuencias PNG.
- **Ganancia:** fotogramas exactos. La decodificación secuencial debería ser también bastante más rápida (hipótesis a medir).
- **Arreglo corto:** subir el límite a unos segundos, comprobar `video.seeking` y fallar con un mensaje si no llega.
- **Arreglo de fondo:** decodificar en el export con `CanvasSink` de `mediabunny`, que ya se usa en `reverseProxy.ts`. Conservar `<video>` como alternativa para formatos que no abra.
- **Confianza:** el defecto, comprobado leyendo; su frecuencia en un M1/M2, hipótesis a medir. También hay que medir si pedir el instante exacto del borde de un fotograma devuelve a veces el anterior.

### AUD-4 · El export no parte de un estado limpio
- **Dónde:** `VisualEngine.ts:2967-2974` (`beginOffline`), `:2447-2463`, `:1936`, `:1218-1248`; `fft.ts:151-192`; `exporter.ts:543-563`.
- **Qué pasa:** hay tres causas.
  1. `beginOffline` no vacía `envelopes`, `slowAverages`, `lastOnsets` ni las estelas. `previewAt` sí vacía los tres primeros (`:2294-2296`). El inicio del vídeo depende de lo que se estuviera viendo.
  2. El suavizado del espectrograma empieza en cero en cada fragmento. Si empieza con música sonando, los primeros fotogramas suben de golpe y el modo golpe dispara sin que haya golpe.
  3. El CRT y la onda expansiva leen el reloj acumulado del motor (`ctx.time`, `src/effects/defs/pattern.ts:431-484`). El ROADMAP ya lo reconoce para la onda expansiva.
- **Medido en Node:** con ruido constante a 30 fps, el fotograma 1 da un flujo de 0,084, veinte veces el suelo de disparo (0,004), y `isOnset` devuelve `true`.
- **Reproducir:** exportar dos veces a PNG el fragmento 0:30-0:32 con modo golpe y estela, tras reproducir zonas distintas, y comparar hashes.
- **Ganancia:** dos exports idénticos y sin destello al principio.
- **Arreglo:** pedir el espectrograma desde 1,5 s antes, avanzar señales y estelas en ese tramo sin emitir y reiniciar el estado del motor. Usar `songTime` en CRT y onda. El pre-roll del eco podría usar esas filas reales y perder su aproximación actual.
- **Confianza:** golpe falso comprobado ejecutando; el resto, comprobado leyendo.

### AUD-5 · El export termina «bien» aunque falte un efecto
- **Dónde:** `stemFrames.ts:66-68` y `:93-95`; `depth.ts:81-83`, `:205-208` y `:315-318`; `exporter.ts:558-574`.
- **Qué pasa:** `listas()` descarta los `null` de una separación fallida y `depthReady()` resuelve aunque el estado sea `error`. En vídeo, un fallo deja el mapa anterior o ninguno y el bucle sigue. El mando queda quieto en todo el archivo y el usuario no recibe aviso del export.
- **Reproducir:** renombrar un modelo de stem o quitar el de profundidad sin red, y exportar.
- **Ganancia:** se evita descubrir el fallo al abrir un render largo.
- **Arreglo:** que las esperas devuelvan o lancen el error, y parar antes del primer fotograma con el nombre del recurso que falta.
- **Confianza:** comprobado leyendo.

### AUD-6 · La separación de la canción anterior sigue viva
- **Dónde:** `stemsClient.ts:136-213`, `:267-280`; `stems.worker.ts:83-115`.
- **Qué pasa:** al cambiar de canción, `olvidar()` limpia los mapas pero no detiene el worker. Siguen hasta ocho hilos WASM trabajando para nada. Su progreso se publica como si fuera de la canción nueva. Al terminar, `:188` compara la clave capturada consigo misma, así que las pistas viejas vuelven a `pistas` y se publica `lista`. Si se pide otra separación, el `onmessage` asíncrono puede intercalar las dos sobre las mismas sesiones ONNX.
- **Reproducir:** separar A, cargar B al 20 % y observar la barra, la CPU y `stemsClient.pistas`.
- **Ganancia:** libera CPU en un equipo sin ventilador y evita retener unos 212 MB por canción de 5 min.
- **Arreglo:** `terminate()` del worker al cambiar de canción, rechazando lo pendiente; comprobar `audioEngine.sourceUrl` antes de publicar; botón de cancelar.
- **Confianza:** comprobado leyendo. El efecto de dos `run()` intercalados es hipótesis a medir.

### AUD-7 · La memoria crece con la duración de la canción
- **Dónde:** `audio.ts:182`, `spectrogram.worker.ts:39-49`, `stemsClient.ts:47` y `:235`, `stemFrames.ts:28`, `exporter.ts:626-640`, `loudness.ts:120-133`.
- **Qué pasa:** conviven varias copias sin comprimir. Cálculo teórico con salida a 48 kHz:

| Copia | 5 min | 60 min |
|---|---:|---:|
| `AudioBuffer` estéreo | 115 MB | 1,38 GB |
| Mono en el worker | 58 MB | 691 MB |
| Cuatro stems, hilo principal | 212 MB | 2,54 GB |
| Cuatro stems, worker (si se usan todos) | 212 MB | 2,54 GB |
| Cuatro tablas a 60 filas/s | 147 MB | 1,77 GB |
| **Total residente con stems** | **744 MB** | **8,9 GB** |
| Copia extra al exportar todo con audio | 115 MB | 1,38 GB |
| Suma acumulada de LUFS (temporal) | 115 MB | 1,38 GB |

  No incluye los modelos ONNX (113 MB de pesos, sesiones nunca liberadas), las texturas ni el vídeo. El worker conserva además hasta seis pistas, también de canciones anteriores.
- **Reproducir:** tomar instantáneas de memoria con 5, 15 y 60 min, con y sin stems.
- **Ganancia:** unos 430 MB menos en el caso de 5 min con los cuatro stems, al no retener sus muestras una vez hechas las tablas.
- **Arreglo:** tras crear las tablas, soltar las pistas y releerlas de IndexedDB si cambia la corrección; vaciar el worker al cambiar de canción; pasar el audio al codificador en trozos; calcular LUFS con una ventana móvil; avisar por encima de cierta duración.
- **Confianza:** copias comprobadas leyendo y tamaños calculados. El pico real y el punto de fallo, hipótesis a medir.

## Severidad media

### AUD-8 · Se puede editar durante el render
- **Dónde:** `VisualEngine.ts:1941` lee el documento en cada fotograma. `isExporting` no aparece en `src/App.tsx`, `src/ui/LayersPanel.tsx` ni `src/ui/EffectsPanel.tsx`.
- **Qué pasa:** mover un mando, deshacer o cambiar el formato altera el archivo a mitad. Con el formato, cambia el tamaño del lienzo de origen mientras `format` y el lienzo de salida siguen fijados al inicio.
- **Reproducir:** exportar 10 s y cambiar de 16:9 a 9:16 a la mitad.
- **Ganancia:** el archivo corresponde a un único estado del proyecto.
- **Arreglo:** bloquear la edición con una capa `inert` y rechazar los cambios de documento en el store mientras dure el export offline. ⏺ Grabar debe seguir permitiendo tocar mandos.
- **Confianza:** comprobado leyendo; el aspecto exacto del fallo, hipótesis a medir.

### AUD-9 · El modo golpe depende de los fps
- **Dónde:** `bands.ts:94-122`, `audio.ts:877-888`, `VisualEngine.ts:2431-2435`, `shaping.ts:30-33`.
- **Qué pasa:** en la mezcla, el flujo compara fotogramas consecutivos: 16,7 ms en una pantalla de 60 Hz y 33,3 o 41,7 ms en un export a 30 o 24 fps. El suelo de disparo es fijo. En los stems ocurre lo contrario: siempre se compara con 1/60 s antes, de modo que a 30 fps se ignora una de cada dos subidas y a 24 fps, más.
- **Reproducir:** exportar el mismo fragmento a 24, 30 y 60 fps y comparar los instantes en que dispara cada mando.
- **Ganancia:** los mismos golpes en la vista previa y en cualquier export.
- **Arreglo:** calcular los golpes a un paso fijo de 60 Hz y acumular los que caen dentro de cada fotograma, para la mezcla y para los stems.
- **Confianza:** mecanismo comprobado leyendo; cuántos golpes cambian en música real, hipótesis a medir.

### AUD-10 · Las costuras del detector de tempo añaden tiempo
- **Dónde:** `tempo.ts:364-375`.
- **Qué pasa:** cada trozo empieza 1024 muestras antes, que son 2,1-2,3 saltos, pero se descarta solo un fotograma. Cada costura añade 10 ms a la curva.
- **Medido en Node** (pulsos sintéticos, 4 min):

| Frecuencia | BPM real | Curva entera | Curva troceada |
|---|---:|---:|---:|
| 44,1 kHz | 140 | 140 | **139,9** |
| 48 kHz | 140 | 140 | **139,9** |
| 48 kHz | 128 | 128 | **127,9** |

- **Efecto:** 0,1 BPM en 140 son unos 170 ms de desfase al final de 4 min, visibles en los LFOs sincronizados.
- **Arreglo:** solapar un número entero de saltos y descartar esos mismos fotogramas, o calcular la curva entera en un worker. Test: la curva troceada debe ser igual a `onsetCurve` sobre todo el audio.
- **Confianza:** comprobado ejecutando.

### AUD-11 · ⏺ Grabar con fichero adelanta el sonido
- **Dónde:** `audio.ts:829-831`, frente a `visualLatency` en `:802-806`.
- **Qué pasa:** la imagen va retrasada media ventana (42,7 ms a 48 kHz, 46,4 ms a 44,1 kHz) más la latencia del equipo. El sonido grabado solo recibe la latencia del equipo. En directo sí se suma la media ventana. Afecta también al export en tiempo real. `latencia-equipo.mjs` no comprueba el archivo grabado.
- **Reproducir:** grabar una pista de clics con un destello en modo golpe y medir la distancia entre ambos en el MP4.
- **Ganancia:** más de un fotograma de sincronía a 30 fps.
- **Arreglo:** `recordingDelay()` debe devolver `FFT_SIZE / 2 / sampleRate + deviceLatency` con fichero.
- **Confianza:** comprobado leyendo; el valor final en el archivo, hipótesis a medir.

### AUD-12 · Los errores de grabación no limpian
- **Dónde:** `exporter.ts:122-156`; `src/ui/RecordButton.tsx:147-169`.
- **Qué pasa:** `beginExport` cambia el motor antes de crear `MediaRecorder`. Si el constructor o `start()` lanzan, nadie llama a `endExport()` ni para la pista. `RecordButton` tampoco aborta el `sink` abierto. No hay `recorder.onerror`, así que un corte del codificador puede guardarse como grabación válida. Un fallo de escritura solo se comunica al parar. En `exportVideo`, si falla el arranque, el audio sigue sonando.
- **Reproducir:** sustituir `MediaRecorder` por uno cuyo constructor lance.
- **Ganancia:** el editor vuelve a su estado normal y no se pierde una toma larga sin saberlo.
- **Arreglo:** `try/catch` con limpieza en `startRealtimeRecording`, `sink.abort()` en el `catch` del botón y detener la grabación al primer error.
- **Confianza:** comprobado leyendo.

### AUD-13 · Preparar el render queda fuera del `try`
- **Dónde:** `exporter.ts:522-530`.
- **Qué pasa:** `beginOffline`, `downscale` y `getContext('2d')!` se ejecutan antes del `try/finally`. `beginOffline` ya ha parado el ticker y marcado `offline`. Si algo falla después, `endOffline()` no se llama y la vista previa queda congelada.
- **Reproducir:** forzar una excepción en `downscale`.
- **Ganancia:** un fallo de memoria gráfica no obliga a recargar.
- **Arreglo:** meter la preparación dentro del `try`.
- **Confianza:** comprobado leyendo.

### AUD-14 · El export en tiempo real no se vigila
- **Dónde:** `exporter.ts:196-249`; `MP4_CANDIDATES` en `:52-59` y `recordingFormat.ts:18-35`.
- **Qué pasa:** `playUntil` depende de `requestAnimationFrame`. Con la pestaña oculta, la imagen se congela y el audio puede pasar del final. A diferencia de ⏺ Grabar, no se avisa después. Si algo pausa el audio, la espera no termina sin cancelar. La reproducción empieza antes que la grabación, así que se pierde el principio del fragmento. Se piden H.264 Baseline 3.0 y 12 Mbps fijos incluso para 4K.
- **Reproducir:** exportar 20 s en tiempo real, ocultar la pestaña 5 s y revisar la duración; repetir pausando con una tecla multimedia.
- **Ganancia:** se detectan las tomas dañadas.
- **Arreglo:** dejarlo como alternativa explícita, como ya pide el ROADMAP; preparar el grabador antes de reproducir; reutilizar el aviso de visibilidad; escuchar `pause` y `ended`; calcular el bitrate por tamaño.
- **Confianza:** comprobado leyendo; la pérdida inicial y la calidad, hipótesis a medir.

### AUD-15 · Profundidad: fallo permanente y mapas que no se liberan
- **Dónde:** `depth.ts:50`, `:96-121`, `:188-211`.
- **Qué pasa:** si el modelo no carga, la promesa rechazada queda guardada y todos los intentos fallan hasta recargar. Cada foto en `error` tampoco se reintenta. `cache` no tiene borrado, así que las texturas de proyectos cerrados se acumulan. El modelo se invoca desde el hilo principal; sin WebGPU, el proyecto midió unos 6 s por mapa, que en vídeo se pagan en cada fotograma del export.
- **Reproducir:** pedir profundidad sin red ni modelo local, recuperar la red y reintentar. Para la fuga, abrir varios proyectos con mapas y contar texturas.
- **Ganancia:** se recupera sin recargar y la memoria gráfica queda estable.
- **Arreglo:** poner `pipeline` a `null` al fallar, botón de reintento y `olvidarProfundidad()` al cerrar proyecto. Llevar el modelo a un worker aparte (unas 5 h más).
- **Confianza:** comprobado leyendo; el bloqueo real con WASM, hipótesis a medir.

### AUD-16 · Los códecs no se sondean con la configuración real
- **Dónde:** `exporter.ts:281-347`; `src/ui/ExportPanel.tsx:94-101`.
- **Qué pasa:** se pregunta por 1920×1080 a 30 fps y 8 Mbps, pero se exporta hasta 4K a 60 fps, donde `suggestedBitrate` da unos 109 Mbps. Una configuración no admitida falla después de analizar el audio. No se comprueba el codificador de audio (AAC u Opus). La cadena de HEVC declara nivel 3.1, insuficiente para 1080p, y puede ocultar un H.265 disponible.
- **Reproducir:** ejecutar `isConfigSupported` en M1 y M2 para cada códec, tamaño y fps del menú.
- **Ganancia:** errores antes de empezar y quizá H.265 por hardware.
- **Arreglo:** sondear con `canEncodeVideo` y `canEncodeAudio` de `mediabunny`, con el tamaño, los fps y el bitrate elegidos. Ofrecer exportar sin audio si falta el códec.
- **Confianza:** sondeo comprobado leyendo; disponibilidad real, hipótesis a medir.

### AUD-17 · La transparencia prometida no existe
- **Dónde:** `VisualEngine.ts:573-584`; textos en `src/ui/ExportPanel.tsx:454-460` y `:485`; `exporter.ts:349-374`.
- **Qué pasa:** el renderizador se inicia con un color de fondo y sin `backgroundAlpha: 0`, cuyo valor por defecto es opaco. La interfaz afirma que la secuencia PNG conserva la transparencia. Además, `mediabunny` 1.51 puede codificar color y alfa por separado (`alpha: 'keep'`), así que el sondeo directo de `VideoEncoder` no demuestra que WebM con alfa sea imposible.
- **Reproducir:** exportar una capa pequeña sin fondo y leer el alfa de una esquina.
- **Ganancia:** se deja de prometer algo falso, o se gana una función muy útil para After Effects y Resolve.
- **Arreglo:** corregir el texto ya. Después, opción «Fondo transparente» con `backgroundAlpha` a 0. En ese caso hay que llamar a `clearRect` antes del `drawImage` de `exporter.ts:581`; si no, los fotogramas se acumularían.
- **Confianza:** comprobado leyendo; WebM con alfa, hipótesis a medir.

### AUD-18 · Los stems trabajan en el hilo principal
- **Dónde:** `stemsClient.ts:120-124`, `:192-195` y `:235`; `stemCache.ts:37-57`; `spectrogramClient.ts:92`.
- **Qué pasa:** la mezcla a mono, las copias por canal, el redondeo a 16 bits y la conversión para IndexedDB recorren todas las muestras en el hilo de la interfaz. Con 5 min son unos 53 millones de muestras en cada pasada de los cuatro stems. Al recuperar de caché también.
- **Reproducir:** grabar un perfil al terminar una separación y al reabrir un proyecto con stems.
- **Ganancia:** menos tirones al cargar y al terminar.
- **Arreglo:** cuantizar en `stems.worker.ts` y transferir `Int16Array`; leer y escribir IndexedDB desde el worker.
- **Confianza:** comprobado leyendo; duración del bloqueo, hipótesis a medir.

### AUD-19 · Decodificaciones simultáneas del mismo fichero
- **Dónde:** `audio.ts:267-275`.
- **Qué pasa:** `decode()` guarda el resultado, pero no la promesa en curso. Al cargar una canción se mide la sonoridad; si a la vez se detecta el tempo o hay un mapa de tiempo, cada uno decodifica por su cuenta. Una decodificación antigua que acabe tarde también sustituye en caché a la nueva.
- **Reproducir:** contar las llamadas a `decodeAudioData` al cargar y pulsar enseguida la detección de tempo.
- **Ganancia:** evita repetir segundos de CPU y otros 115 MB por cada copia de 5 min.
- **Arreglo:** guardar la promesa por URL y escribir en caché solo si la URL sigue vigente. Conviene hacerlo junto con AUD-1.
- **Confianza:** comprobado leyendo.

## Severidad baja

### AUD-20 · Cancelar deja un archivo vacío
- **Dónde:** `saveTarget.ts:148-159`; comentario en `src/ui/ExportPanel.tsx:279-286`.
- **Qué pasa:** el selector ya crea el archivo vacío, como indica el comentario de `saveTarget.ts:138`. `abort()` descarta lo escrito, pero no borra ese archivo.
- **Reproducir:** cancelar un export a disco y mirar la carpeta.
- **Ganancia:** no quedan archivos que parecen exports.
- **Arreglo:** llamar a `handle.remove?.()` tras abortar, solo si el archivo estaba vacío al elegirlo, para no borrar uno que se iba a sobrescribir.
- **Confianza:** comprobado leyendo; hipótesis a medir en Chrome.

### AUD-21 · El export a disco no comprueba tamaño ni espacio
- **Dónde:** `saveTarget.ts:148-159`, frente a la comprobación de `:141-146`.
- **Qué pasa:** `write()` compara el tamaño final; `openStream()`, no. Tampoco se muestra el tamaño estimado. A 4K y 60 fps, 5 min son unos 4,1 GB.
- **Reproducir:** exportar a un volumen casi lleno.
- **Ganancia:** se detecta un archivo incompleto y se evita empezar sin espacio.
- **Arreglo:** registrar la última posición escrita, compararla al cerrar y mostrar «≈ X GB» antes de exportar.
- **Confianza:** comprobado leyendo.

### AUD-22 · La FFT tiene margen
- **Dónde:** `fft.ts:53-89` y `:132-195`.
- **Qué pasa:** los factores se recalculan en cada llamada y la señal real se trata como compleja. En Node, 600 ventanas tardaron 182 ms, unos 0,3 ms cada una. A ese ritmo, 5 min a 60 filas/s son unos 5,5 s, y los cuatro stems unos 22 s seguidos en el único worker, que mientras tanto no atiende el scrub.
- **Reproducir:** cronometrar `rows` en el worker con 5 min a 60 fps.
- **Ganancia:** quizá la mitad del tiempo (hipótesis a medir).
- **Arreglo:** tabla de factores y FFT real empaquetada. Atender por trozos para intercalar peticiones y admitir cancelación. Cambia el redondeo, así que hay que revisar los fotogramas de referencia.
- **Confianza:** comprobado ejecutando en Node, con otras tareas en marcha; Chrome, por medir.

### AUD-23 · La estimación de tempo bloquea por tramos
- **Dónde:** `tempo.ts:143-229` y `:347-385`.
- **Qué pasa:** la curva se calcula en trozos de 20 s de audio, pero `estimateTempo` corre entera en el hilo principal. El análisis completo de 4 min tardó 0,6-0,9 s en Node, repartido entre trozos.
- **Reproducir:** perfil de rendimiento al detectar el tempo de una sesión de 60 min.
- **Ganancia:** interfaz fluida durante la detección.
- **Arreglo:** añadir `tempo` a `spectrogram.worker.ts`, que ya tiene las muestras. Elimina también las costuras de AUD-10.
- **Confianza:** comprobado leyendo; duración del bloqueo, hipótesis a medir.

### AUD-24 · «0:60» en el resumen
- **Dónde:** `src/ui/ExportPanel.tsx:52-57`.
- **Qué pasa:** se redondean los segundos después de separar los minutos: 59,7 s se muestra como «0:60».
- **Reproducir:** marcar un fragmento de 59,7 s.
- **Ganancia:** texto correcto.
- **Arreglo:** redondear el total antes de dividir.
- **Confianza:** comprobado leyendo.

## Lo que está bien

- Los tiempos del vídeo offline salen del índice de fotograma, no de una suma, y el audio se recorta del mismo rango: no hay deriva acumulada.
- El export espera tipografías, SVG, mapas de tiempo, profundidad y stems antes del primer fotograma.
- El vídeo se escribe a disco según se codifica, y los PNG, de uno en uno.
- `mediabunny` limita la cola del codificador, así que los fotogramas no se acumulan sin control.
- No se han encontrado fugas en el grafo de audio: la entrada en directo se desconecta y para sus pistas, y las URL `blob:` se liberan. Los nodos de grabación son permanentes a propósito.
- La vista previa y el export comparten `energyOf`, `fluxOf` y la corrección de sonoridad.

## Limitaciones

- **Navegador:** guardar por trozos y la secuencia PNG dependen de los selectores de archivos de Chrome. Sin ellos, el vídeo se junta entero en memoria.
- **Igualdad entre vista previa y export:** el `AnalyserNode` usa otra ventana (Blackman) que el análisis offline (Hann) y su suavizado depende del ritmo de lectura. Se parecen, pero no son iguales bit a bit. Falta medir la diferencia por banda.
- **Frecuencia de muestreo:** el audio se decodifica a la frecuencia de la salida del equipo. El mismo proyecto puede dar un análisis ligeramente distinto a 44,1 y a 48 kHz.
- **Stems:** sin aislamiento de origen, ONNX usa un hilo y tarda unas ocho veces más, según `stems.worker.ts`. El servidor de producción debe enviar las cabeceras COOP y COEP; `vite.config.ts` solo cubre desarrollo y vista previa local.
- **MP4 a disco:** el índice se escribe al final. Un cierre inesperado pierde el archivo.
- **Fuera de alcance:** no se ha probado en navegador, ni se ha revisado el importador de audio con archivos reales, ni la sincronía del AAC exportado en QuickTime.

## Escalabilidad

| Escenario | Primer límite | Qué lo desbloquea |
|---|---|---|
| Canción de 3-5 min, imágenes | Coste de los efectos en la GPU | Fuera de esta área |
| Canción de 5 min con stems, 8 GB | Memoria | AUD-6 y AUD-7 |
| Varias capas de vídeo 4K | Búsquedas de `<video>` | AUD-3 con `CanvasSink` |
| Vídeo con profundidad | Unos 160 ms por fotograma a 518 px: 24 min de inferencia por 5 min a 30 fps | Guardar mapas por fotograma o exportar a menos resolución |
| Sesión de 60 min | Memoria y workers sin control de errores | AUD-2 y AUD-7, con análisis por tramos |

## Ideas

1. **Informe al terminar:** tamaño, duración, fotogramas y avisos de recursos que fallaron.
2. **Tiempo restante** en la barra, con la media de los últimos fotogramas.
3. **Prueba rápida:** exportar 3 s con los mismos ajustes antes del render largo.
4. **Export con fondo transparente** en PNG y WebM (AUD-17).
5. **WAV de cada stem:** `pistaDe()` ya da acceso a las muestras, en mono.
6. **Tabla única de análisis para la mezcla,** como la de los stems. Vista previa y export leerían los mismos números, y AUD-4 y AUD-9 se simplificarían.
7. **Reanudar una secuencia PNG** cancelada desde el último fotograma escrito, cuando el inicio sea reproducible (AUD-4).

## Mediciones pendientes en el MacBook Air

1. Memoria con 5, 15 y 60 min, con y sin stems.
2. Cuántas búsquedas de vídeo superan 300 ms, con una y tres capas.
3. Hash de dos secuencias PNG del mismo fragmento.
4. Desfase entre clic y destello, offline y con ⏺ Grabar.
5. Soporte real de códecs por tamaño y fps.
6. Fotogramas por segundo del export a ×1, ×2 y ×3. El valor por defecto es ×2, que a 4K dibuja a 7680×4320.

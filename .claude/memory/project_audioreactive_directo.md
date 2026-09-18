---
name: project_audioreactive_directo
description: Entrada de audio en directo (pestaña, todo el ordenador, micro) y el botón ⏺ Grabar (2026-09-12), y la capa de cámara (2026-09-14) — decisiones de Hugo e invariantes que fallan en silencio.
metadata:
  type: project
---

El **12 de septiembre de 2026** entró la **Fase A** de las entradas en directo: el audio que mueve la escena puede venir de una **pestaña** (YouTube), de **todo el ordenador** (Spotify, Ableton) o de un **micrófono / interfaz / dispositivo virtual** (BlackHole), y **⏺ Grabar** guarda en tiempo real lo que se ve y lo que suena. La **Fase B, la capa de cámara**, entró el **14 de septiembre de 2026** (detalle en `ROADMAP.md`, «Capa de cámara»). Tags: `v0.09` antes de la Fase A y `v0.10` antes de la B. **Punto de control a mano superado el 2026-09-18**: Hugo probó las dos fases y todo funciona, micrófono incluido (el retardo que notó el 2026-09-12 ya no le molesta). Lo único que echó en falta es exportar lo tocado en directo con las opciones del export; eligió «grabar la toma y renderizar después» para más adelante (`ROADMAP.md`, punto 13b).

**Why:** son decisiones de producto que no se deducen del código, y varias piezas fallan sin avisar si se tocan.

Decisiones de Hugo:
- Fuente **conmutable**: «Fichero» o «En directo», nunca mezcladas.
- **Al recargar no se activa sola**: queda preseleccionada con «Activar». Elección guardada en `localStorage` (`audioreactive:audioInput:v1`), no en el proyecto (el `deviceId` es de cada navegador y la pestaña no se puede recordar).
- **Al cambiar de proyecto el directo sigue**; mientras se graba, cambiar de proyecto se bloquea (`isExporting`).
- **El directo nunca sale por los altavoces.**
- **⏺ Grabar en la barra de reproducción**; con fichero reproduce y graba hasta el final de la pista o hasta parar.
- En directo, **Tap fija también la fase** del compás; Detectar BPM y el export offline se desactivan.
- Con una **capa de cámara visible** (Fase B) solo se podrá grabar en directo; espejo activo por defecto.

**How to apply:**
- **Grafo** (`audio.ts`): `fileInput`/`liveInput` → analizador → `outputDelay` → `monitor` → altavoces. Cambiar de fuente es mover ganancias, nunca desconectar. `monitor` a 0 en directo; el analizador sigue colgando del destino o el navegador deja de procesarlo.
- **Ventana de dB separada**: `autoGain` (fichero) y `liveTrim` (sensibilidad del directo) con `applyDbWindow`. Con un solo número, cargar la pista de otro proyecto borraba la sensibilidad.
- **Rama de grabación** con `recDelay` (0 con fichero; media ventana en directo, para que golpe y destello coincidan en el vídeo) y un **`ConstantSourceNode` a 0**: sin él, `MediaRecorder` deja de escribir vídeo en silencio (2,5 s grabados salían como 0,23 s, medido).
- **Reloj**: `songClock.ts` es la tabla pura. En directo `songTime = liveElapsed` (reloj del contexto de audio), sin latencia y nunca congelado; sin eso LFOs, vídeos y shaders se quedaban quietos. Los vídeos corren solos en directo (`syncVideosLive`).
- **`getDisplayMedia` exige vídeo**: se pide y se para la pista (el audio sigue vivo, comprobado en Chrome 154). Hay que mirar `getAudioTracks().length`: compartir sin marcar el audio llega sin pista y sin error.
- **Mensajes**: `mediaErrors.ts` traduce cada `DOMException` según la fuente (cancelar el selector no es un permiso bloqueado; «denied by system» manda a Ajustes del Sistema).
- La máquina de estados del directo es `ui/liveAudioState.ts`; el orquestador, `ui/liveAudio.ts`. Ni el panel ni la barra abren streams por su cuenta.
- La grabación es `exporter.startRealtimeRecording` (sin final); con el selector de carpeta escribe **por trozos** a disco (`SaveTarget.openStream`). `exportVideo` (rango en tiempo real) va encima.
- **Cámara**: el stream vive en `view.liveVideo`, **nunca en `view.video`** (duración infinita → `NaN` en tramo, Velocidad y export, y `beginOffline` la pausaría). Se comparte por `cameraPool` con 1,5 s de margen antes de apagar; `dropCamera` solo actúa si la vista tiene `cameraKey` (si no, el sprite es de una imagen). El espejo se aplica en `animate`, que reescribe la escala en cada fotograma. Sin permiso (etiquetas vacías) no se abre sola: marcador + «Activar», y `activateCamera` sube la generación de permiso que entra en la clave. Con una cámara visible, el export fotograma a fotograma y la secuencia se bloquean con aviso (`hasVisibleCamera`).
- Verificación: `tests/e2e/camara.mjs` (cámara falsa de Chromium) y `tests/e2e/directo-audio.mjs` y `grabar-directo.mjs` con los dispositivos falsos de Chromium (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream --auto-select-desktop-capture-source=Entire screen`). En ese Chromium `permissions.query` dice `prompt` aunque haya permiso: no fiarse de él para decidir. **La captura real de pestaña/sistema, BlackHole y abrir la grabación en QuickTime se prueban a mano.**

Relacionado: [[project_audioreactive_roadmap]], [[project_audioreactive_encargos_pendientes]], [[project_audioreactive_tests_playwright]], [[project_audioreactive_posicionamiento]].

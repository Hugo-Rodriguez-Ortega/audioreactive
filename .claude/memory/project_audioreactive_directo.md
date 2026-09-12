---
name: project_audioreactive_directo
description: Entrada de audio en directo (pestaña, todo el ordenador, micro) y el botón ⏺ Grabar (2026-09-12) — decisiones de Hugo e invariantes que fallan en silencio; la capa de cámara (Fase B) queda pendiente.
metadata:
  type: project
---

El **12 de septiembre de 2026** entró la **Fase A** de las entradas en directo: el audio que mueve la escena puede venir de una **pestaña** (YouTube), de **todo el ordenador** (Spotify, Ableton) o de un **micrófono / interfaz / dispositivo virtual** (BlackHole), y **⏺ Grabar** guarda en tiempo real lo que se ve y lo que suena. La **Fase B, la capa de cámara**, está diseñada pero sin empezar: el plan aprobado vive en `~/.claude/plans/preparemos-bien-el-siguiente-fluffy-beaver.md` y el resumen en `ROADMAP.md`. Tags: `v0.09` antes de la Fase A; `v0.10` va antes de la B.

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
- Verificación: `tests/e2e/directo-audio.mjs` y `grabar-directo.mjs` con los dispositivos falsos de Chromium (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream --auto-select-desktop-capture-source=Entire screen`). En ese Chromium `permissions.query` dice `prompt` aunque haya permiso: no fiarse de él para decidir. **La captura real de pestaña/sistema, BlackHole y abrir la grabación en QuickTime se prueban a mano.**

Relacionado: [[project_audioreactive_roadmap]], [[project_audioreactive_encargos_pendientes]], [[project_audioreactive_tests_playwright]], [[project_audioreactive_posicionamiento]].

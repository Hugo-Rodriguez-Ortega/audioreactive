---
name: project_audioreactive_stems
description: El spike de stems quedó cerrado el 2026-09-20 con MDX-Net Track A; qué modelo, por qué, y los dos callejones que no hay que volver a recorrer.
metadata:
  type: project
---

Separar la canción en cuatro pistas (voz, batería, bajo, resto) para que un mando reaccione a un
instrumento en vez de a una banda de frecuencias. Punto 11 del plan (Bloque E). El spike está
**cerrado**: informe completo en `docs/SPIKE-STEMS.md`.

**Modelo elegido: MDX-Net Track A** (kuielab, del MDX Challenge de ISMIR 2021). Cuatro modelos
ONNX ya publicados, 28,3 MB cada uno, que se bajan de Zenodo (`10.5281/zenodo.6513062`). Entrada y
salida `float32 [1, 4, 2048, 512]` — la STFT compleja de los dos canales, 11,9 s de audio por
pasada. Medido en el M4 Pro: **1,27 s por pasada y stem en WASM con 8 hilos** → un tema de 3
minutos son ~81 s la primera vez, después caché.

**Los pesos son CC BY 4.0**, no MIT: el `LICENSE` del repo cubre el código, pero el registro de
Zenodo pone licencia propia a los pesos y es permisiva. Se pueden redistribuir **citando a
KUIELab**, y eso hay que hacerlo en los créditos y en el `NOTICE` el día que se integre.

**Lo que NO hay que reintentar:**

- **Demucs**, por muy buena que sea su calidad: su autor escribió que los pesos «are provided only
  for scientific purposes». Los exports ONNX que circulan con etiqueta MIT cubren el código de
  exportación, no los pesos. No es una duda: está cerrado.
- **WebGPU con este modelo.** Con Spleeter era el camino rápido (15 ms); con MDX-Net la primera
  pasada tarda **153 s** compilando shaders (reproducido dos veces) y las siguientes no terminaron
  en diez minutos. El camino es WASM con hilos.
- **Convertir el Spleeter de 4 stems con tf2onnx**: era el paso 1 del plan y ya no hace falta.
  Spleeter queda como plan B más ligero (2 stems, 20 MB, 258 ms).
- **Preguntar al hermano de Álvaro**: era la pista original y Hugo la dejó como última opción. Ya
  no hace falta.

**La condición nueva que impone al resto del proyecto, ya comprobada (2026-09-20):** WASM solo
usa hilos si la página está aislada entre orígenes. La aplicación no carga nada de fuera —las
fuentes van embebidas, no hay CDN en el `index.html`— **salvo los pesos del modelo de
profundidad**, que bajan del CDN de Hugging Face, y ese CDN **no manda la cabecera
`Cross-Origin-Resource-Policy`**. Por eso **`require-corp` rompería la profundidad** y hay que
usar `Cross-Origin-Embedder-Policy: credentialless` junto a
`Cross-Origin-Opener-Policy: same-origin`. Va en `vite.config.ts` y en el despliegue del paquete.
La solución de fondo, que hace falta igual para el paquete offline y para Tauri, es servir esos
pesos desde el propio origen.

**Estado a 2026-09-26: TERMINADO** salvo distribuir los modelos. Hugo lo probó con sus temas y
lo dio por bueno. Al correr el e2e salió que **la voz nunca se había separado**: su ventana es
6144 y `fft()` es radix-2 → NaN. Arreglado con `fftN` en `stft.ts` (commit `f25b2e6`). **Invariante
nueva: cualquier FFT de tamaño no potencia de dos pasa por `fftN`, nunca por `fft`.** El paso 3
está hecho: `AudioModulation.stem` (v23), selector «Un instrumento» en «Lo mueve», tablas por stem
a 60 filas/s en `stemFrames.ts` que leen igual vista previa, cabezal, export y mapas de tiempo, y
caché en IndexedDB propia (`audioreactive-stems`) por SHA-256 del fichero, en 16 bits; las
separaciones frescas también se cuantizan para que caché y fresco den el mismo export. Queda
decidir dónde servir los modelos (HF de Hugo o dentro del paquete) y el NOTICE.

**Estado a 2026-09-22 (histórico):** worker (`795a491`), cliente `stemsClient.ts` (`df3927d`) y banco de
pruebas en el panel de audio (escuchar cada stem solo) **escritos y con tests unitarios, pero
NUNCA ejecutados en un navegador**. El e2e `tests/e2e/stems-separar.mjs` está escrito y sin correr
porque el servidor lo arranca Hugo. Antes de dar nada por hecho o empezar el paso 3: correr ese
e2e y que Hugo escuche la separación con sus temas. Lista de riesgos y siguientes pasos en
`docs/SPIKE-STEMS.md` → «Lo que queda», punto 0.

**Invariante que no hay que perder:** el modelo se alimenta SIEMPRE a 44.100 Hz. `decodeAudioData`
entrega a la tasa del `AudioContext` (48 kHz en el Mac de Hugo); separar sin remuestrear da un
resultado que suena bien y está mal. `RATE_MODELO` en `stemModels.ts`, remuestreo en
`stemsClient.ts`.

**Decisiones de Hugo (2026-09-22) para el banco de pruebas:** solo escuchar en la app (sin WAV),
los cuatro stems de golpe, botón en el panel de audio.

**Lo que queda después:** paso 3 (campo `stem` en la modulación, migración v22, selector junto a
la banda; el motor lee con `stemsClient.filas`), dónde servir los modelos para distribuir, y la
caché del espectrograma por stem. Hugo tiene que validar la separación antes del paso 3
([[project_audioreactive_debe_hugo]]).

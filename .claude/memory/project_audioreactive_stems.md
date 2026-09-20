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

**Lo que queda:** el worker de separación con caché (5-7 h) y el campo `stem` en la modulación por
sonido, con selector en el panel y lectura en el motor (4-6 h). Clave del diseño: para modular
basta el ESPECTROGRAMA de cada stem, sin reconstruir audio, y el motor ya trabaja con
espectrogramas precalculados. Antes del paso 3, Hugo tiene que probar la separación con temas
suyos ([[project_audioreactive_debe_hugo]]).

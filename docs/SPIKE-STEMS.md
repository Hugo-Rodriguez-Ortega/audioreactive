# Spike: separar el audio en stems en el navegador

Punto 11 del plan de software (Bloque E). Fecha: **2026-09-19**. Pregunta: ¿se puede dividir la
canción importada en 3-4 pistas (voz, batería, bajo, resto) dentro del navegador, para que un
mando reaccione a UN instrumento en vez de a una banda de frecuencias?

**Veredicto: sí, por la vía de Spleeter.** La vía de Demucs, la de más calidad, no funciona con
los modelos publicados y exigiría re-exportarlo a mano. Medido en el Mac de Hugo (Chrome sin
cabeza, WebGPU sobre Metal).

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
| 1 | Convertir el modelo de **4 stems** de Deezer a ONNX (tf2onnx) y comprobar que corre en onnxruntime-web; sherpa-onnx solo publica el de 2 | 2-4 |
| 2 | Worker de separación: STFT, los modelos y espectrogramas por stem, con caché por tema y aviso de descarga (~40-80 MB la primera vez) | 5-7 |
| 3 | `stem` en la modulación por sonido (migración), selector en el panel y lectura en el motor (vista previa y export) | 4-6 |
| **Total** | | **11-17** |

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

**Qué falta por comprobar antes de elegir** (es el paso 1 revisado, 2-4 h): bajar `onnx_A.zip`,
mirar el tamaño real de los cuatro modelos y probar si arrancan en `onnxruntime-web` con WebGPU,
igual que se hizo con Spleeter. Si arrancan, MDX-Net es mejor trato que Spleeter —más calidad, sin
convertir nada— y solo queda mirar con calma si los pesos entrenados con MUSDB18-HQ se pueden
redistribuir, que es la única pregunta abierta. Si no arrancan, se convierte el Spleeter de 4
stems y se sigue el plan tal como está.

**Preguntar al hermano de Álvaro queda como última opción**, no como primer paso (Hugo,
2026-09-20).

**Límites:**

- Solo con fichero: en directo no hay canción entera que separar de antemano.
- Spleeter separa peor que Demucs (se cuela algo de un instrumento en otro), pero para modular
  un efecto basta con que la batería domine en su stem.
- **Pendiente de Hugo:** probar la separación con temas suyos antes de comprometer el paso 3.
  (Preguntar al hermano de Álvaro se movió a última opción el 2026-09-20: primero se agota la vía
  open source.)

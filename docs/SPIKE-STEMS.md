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

**Límites:**

- Solo con fichero: en directo no hay canción entera que separar de antemano.
- Spleeter separa peor que Demucs (se cuela algo de un instrumento en otro), pero para modular
  un efecto basta con que la batería domine en su stem.
- **Pendiente de Hugo:** preguntar al hermano de Álvaro por su solución (el plan lo apuntaba
  antes de empezar), y probar la separación con temas suyos antes de comprometer el paso 3.

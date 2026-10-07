# Spike: mapa de profundidad en el navegador

Punto 10 del plan de software (Bloque E). Fecha: **2026-09-19**. Pregunta: ¿se puede sacar un
mapa de profundidad de una foto o de un vídeo dentro del navegador, lo bastante rápido como para
construir efectos encima? Referencias: DaVinci Resolve lo tiene y Ladybug también.

**Veredicto: sí.** Para fotos, sin reservas. Para vídeo, en tiempo real a resolución reducida
y a calidad completa en el export offline. Queda validar la CALIDAD con material de Hugo (aquí
solo se ha medido el coste, con imágenes sintéticas).

---

## Qué se probó

- **Modelo:** Depth Anything V2 **Small** (`onnx-community/depth-anything-v2-small`), en ONNX.
  **Licencia Apache-2.0** (las variantes Base y Large son CC-BY-NC: no valen para un proyecto
  GPL que se pueda usar comercialmente).
- **Motor:** transformers.js 3.7 (Apache-2.0), que usa onnxruntime-web (MIT). Cargado desde CDN
  para la prueba; no se añadió ninguna dependencia al repo.
- **Máquina:** el Mac de Hugo, Chrome sin cabeza con WebGPU sobre Metal (`apple metal-3`).
  Ojo: el Chromium que trae Playwright NO tiene GPU real sin cabeza (solo SwiftShader); hay que
  medir con el Chrome instalado (`channel: 'chrome'`).
- **Entrada:** una imagen de 1920 × 1080.

## Resultados

Tiempo por fotograma (mediana de 10), con WebGPU y pesos fp16:

| Entrada del modelo | Modelo | Preproceso | Total aprox. | Fotogramas/s |
|---|---:|---:|---:|---:|
| 518 × 924 (la de serie) | 133 ms | 24 ms | ~160 ms | ~6 |
| 364 × 644 | 54 ms | 15 ms | ~70 ms | ~14 |
| 252 × 448 | 25 ms | 10 ms | ~35 ms | ~28 |

- **Con el `pipeline` completo** (que además reescala la salida a 1920 × 1080 en la CPU): ~194 ms
  por fotograma a 518. Ese reescalado se hace mejor en la GPU (la salida del modelo se sube como
  textura y el shader la lee con filtrado bilineal).
- **Sin GPU (WASM, pesos q8):** ~5,6 s por fotograma. Solo sirve como respaldo para fotos.
- **Carga:** ~8 s la primera vez con WebGPU (descargar ~50 MB y compilar). El navegador guarda el
  modelo en caché; las siguientes cargas son mucho más rápidas.

## Qué significa para el producto

| Caso | Cómo | Coste |
|---|---|---|
| **Foto** | Se calcula UNA vez al cargar (o al activar el efecto) y se guarda como textura. | Nada por fotograma. |
| **Vídeo, vista previa** | A 252 px, ~35 ms: una estimación cada 2-3 fotogramas, interpolando entre medias. | Asumible en un Mac con GPU. |
| **Vídeo, export offline** | A 518 px, fotograma a fotograma (el export ya espera a cada uno). | +~0,16 s por fotograma: un tema de 3 min a 30 fps son ~14 min más de render. |
| **Cámara en directo** | A 252 px, asíncrono (el mapa va uno o dos fotogramas por detrás). | Posible, a validar. |

La profundidad no depende del tiempo de canción, sino del fotograma del medio, así que el export
sigue siendo determinista: el mismo fotograma de vídeo da el mismo mapa.

## Qué efectos salen de aquí

Una vez hay una textura de profundidad por capa, los efectos son shaders normales que la leen:

1. **Desenfoque por profundidad** (foco en un plano, el resto borroso; el foco se modula con el audio).
2. **Niebla** por profundidad.
3. **Recorte por profundidad:** aplicar un efecto solo a lo cercano o solo al fondo (una máscara
   automática sin rotoscopia).
4. **Relieve 2.5D / paralaje:** desplazar cada píxel según su profundidad, con el bombo empujando
   lo cercano. Es el que más se ve en una demo.

## Plan de implementación propuesto

| Fase | Qué | Horas | Estado |
|---|---|---:|---|
| 1 | Servicio de profundidad (worker + WebGPU, caché por capa/fotograma, WASM de respaldo, aviso de descarga del modelo la primera vez) | 6-8 | ✅ 2026-09-19 (`engine/depth.ts`) |
| 2 | Textura de profundidad en la capa y los efectos 1-3 (foto y export offline de vídeo) | 6-8 | ✅ 2026-09-19 |
| 3 | Vídeo en vista previa a resolución reducida y paralaje 2.5D | 5-8 | ✅ 2026-09-19 |
| **Total** | | **17-24** | |

**Añadido después:** el mapa de cada foto se guarda en el proyecto, así que solo se calcula una
vez en la vida del montaje (y un proyecto ya calibrado se abre sin conexión).

**Medido al implementarlo (2026-09-19), con el modelo de verdad y el camino del export:** ~140 ms
por fotograma a 518 px y 9,2 s el primero (cargar el modelo). Es el orden de magnitud que decía
este informe. En la vista previa el mapa se rehace a 252 px como mucho cada 0,06 s de vídeo.

**Riesgos:**

- Descarga de ~50 MB la primera vez: hay que avisar y enseñar el progreso.
- Sin WebGPU (Firefox, Safari antiguos) solo hay WASM, que sirve para fotos pero no para vídeo.
- La calidad del modelo Small en material real (bordes de pelo, cielos, reflejos) está sin ver:
  **pendiente de probar con fotos y vídeos de Hugo** antes de comprometer la fase 3.
- Con Tauri (WKWebView), WebGPU no está garantizado en todas las versiones de macOS; allí se
  podría usar onnxruntime nativo.

## Sin conexión (2026-10-07)

Para el paquete que se da a terceros, la profundidad ya no necesita internet. `depth.ts` busca el
modelo primero en `public/modelos/onnx-community/depth-anything-v2-small/` y solo si no está lo
pide a Hugging Face; el wasm de ONNX Runtime va dentro del build en vez de bajarse de jsdelivr.
Los dos `config` se versionan; los pesos no (`.gitignore`). Para bajarlos:

```bash
cd public/modelos/onnx-community/depth-anything-v2-small
B=https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main
mkdir -p onnx
curl -fL -o onnx/model_quantized.onnx $B/onnx/model_quantized.onnx   # q8, camino WASM
curl -fL -o onnx/model_fp16.onnx      $B/onnx/model_fp16.onnx        # fp16, camino WebGPU
```

`scripts/empaquetar.sh` no deja empaquetar si faltan.

# Auditoría 13: peso, build y stack

Fecha: 2026-12-27, sobre `2dd89af`. Solo lectura del código. Las pruebas de cambio se hicieron en una copia en `/tmp`; no se ha abierto la aplicación en el navegador.

## Resumen

El problema de peso está en el paquete descargable, no en la aplicación. El arranque son 1,29 MB de JS y CSS (375 KB con gzip) y lo pesado ya se carga a demanda. El paquete pesa 234 MB (190 MB en zip) y puede bajar a **157 MB (129 MB en zip)** con dos cambios: compartir un solo ONNX Runtime y guardar los pesos de los stems en fp16.

Lo más urgente no es de peso: **el repositorio es público en GitHub**, aunque la documentación dice que es privado, y el zip se reparte sin la licencia GPL ni los avisos de terceros.

| Severidad | Nº | Hallazgos |
|---|---:|---|
| Crítica | 0 | |
| Alta | 4 | PES-1 a PES-4 |
| Media | 6 | PES-5 a PES-10 |
| Baja | 6 | PES-11 a PES-16 |

## Medidas

### Paquete completo

| Parte | Tamaño | Nota |
|---|---:|---|
| Stems, 4 modelos ONNX | 118,8 MB | 29,7 MB cada uno, float32; gzip solo quita un 7 % |
| Profundidad fp16 (WebGPU) | 49,6 MB | |
| Profundidad q8 (respaldo WASM) | 27,3 MB | |
| Dos wasm de ONNX Runtime | 43,5 MB | unos 10,1 MB con gzip |
| Resto de la aplicación | ~5 MB | JS, CSS, fuentes, worker de PDF |

### JavaScript

| Trozo | Minificado | Gzip | Cuándo se carga |
|---|---:|---:|---|
| Arranque (`index`, trozos de PixiJS y CSS) | 1.293 KB | 375 KB | Siempre |
| `transformers.web` | 856 KB | 218 KB | Primer mapa de profundidad |
| `src` (`mediabunny`) | 498 KB | 124 KB | Exportar o invertir vídeo |
| `pdf` y su worker | 431 + 1.265 KB | 129 KB sin el worker | Importar AI o PDF |
| `stems.worker` | 399 KB | sin medir | Separar stems |
| `dist` (`ag-psd`) | 282 KB | 83 KB | Importar PSD |

Dentro de `index` (900 KB): `react-dom` 180, `src/ui` 132, `src/engine` 103, `pixi-filters` 51 y `src/store` 51 KB.

Tiempos: `vite build` 2,2 s, `tsc -b` 3,6 s, `oxlint` 0,4 s, `vitest` 2,9 s (555 tests en verde).

### ¿Son duplicados los dos wasm?

**No byte a byte, pero sí en función.** Tienen SHA-1 distinto (`37b18856…` y `6bd90a5b…`) y tamaño distinto (21.596.019 y 21.872.216 bytes). Son dos compilaciones del mismo motor: `transformers` fija `onnxruntime-web@1.22.0-dev.20250409-89f8206ba4` y el worker de stems usa `1.22.0`. Al tener contenido distinto, Vite emite los dos.

## Hallazgos de severidad alta

### PES-1. El repositorio es público y la documentación dice que es privado

- **Evidencia:** la API de GitHub devuelve `"private": false, "visibility": "public"`. `LEEME.md:59` y `LEEME.md:78` dicen «privado». Entre `.claude` y `docs/uso-ia` hay 32 ficheros versionados, incluida la memoria de trabajo. El escaneo de secretos y Dependabot están desactivados.
- **Impacto:** cualquiera puede leer las notas internas y su historial. Puede ser intencionado, porque la licencia GPL y el README se añadieron el 2026-12-21; no consta en el repositorio.
- **Propuesta:** Hugo confirma la visibilidad. Si es intencionada, corregir `LEEME.md`, revisar `.claude/memory` y el historial, y activar el escaneo de secretos. Si no lo es, volver a privado.
- **Esfuerzo:** 0,5 a 2 h. **Ganancia:** 0 MB. **Confianza:** alta en el dato; la intención no se conoce.

### PES-2. El zip se distribuye sin licencia, código fuente ni avisos de terceros

- **Evidencia:** `scripts/empaquetar.sh` copia `dist`, los dos servidores, el lanzador y `LEEME.txt`. No incluye `LICENSE`, no enlaza el código y no lleva los textos de terceros. Dentro van modelos CC BY 4.0 (KUIELab) y Apache-2.0 (Depth Anything V2 Small), fuentes OFL-1.1, `mediabunny` (MPL-2.0) y librerías MIT y Apache-2.0. `docs/AUDITORIA-DEPENDENCIAS.md` y `docs/SPIKE-STEMS.md` ya lo apuntaban como pendiente.
- **Impacto:** entregar ese zip a terceros incumple condiciones de atribución y de la GPL-3.0. Las licencias en sí son compatibles: no hay que cambiar ninguna dependencia.
- **Propuesta:** añadir al paquete `LICENSE`, un `NOTICE.txt` (KUIELab con su DOI, Depth Anything, ONNX Runtime, OFL, MPL) y la URL del código con el commit exacto. Generar la lista de npm con `pnpm licenses list --prod --json`. Mostrar los créditos también en la aplicación.
- **Esfuerzo:** 2 a 3 h. **Ganancia:** 0 MB; permite repartir el paquete. **Confianza:** alta en lo que falta; no es asesoramiento legal.

### PES-3. Los pesos de los stems ocupan el doble de lo necesario

- **Evidencia:** los 220 tensores de cada modelo son float32. Se convirtieron a fp16 con un nodo `Cast` a float32 al cargar, de modo que el cálculo sigue en float32. Cada fichero pasa de 29,7 a 14,9 MB.

| Modelo | SNR frente al original | Inferencia original (3 pasadas) | Inferencia fp16 (3 pasadas) |
|---|---:|---:|---:|
| Batería | 52,8 dB | 5,0 a 6,0 s | 6,1 a 7,0 s |
| Bajo | 59,9 dB | 5,0 a 5,3 s | 5,1 a 5,9 s |
| Voz | 47,1 dB | 5,8 a 7,4 s | 5,8 a 6,7 s |
| Resto | 57,4 dB | 4,9 a 5,6 s | 4,7 a 6,0 s |

- **Límites de la prueba:** entrada sintética, Node y máquina cargada (carga media de 12). Los tiempos valen para comparar, no como rendimiento real en Chrome, donde el spike midió 1,27 s.
- **Propuesta:** convertir los cuatro modelos, publicar los convertidos con su cita indicando la modificación (lo pide CC BY) y pasar `stems-separar.mjs` y `stems-modulacion.mjs`. Hugo escucha dos canciones antes de darlo por bueno. Versionar la clave de `stemCache.ts` para no mezclar separaciones de los dos modelos.
- **Esfuerzo:** 2 a 3 h. **Ganancia:** **59,2 MB** en disco. **Confianza:** alta en tamaño, media-alta en calidad.

### PES-4. No hay integración continua

- **Evidencia:** no existe `.github/`. `empaquetar.sh` ejecuta `pnpm build`, que no pasa ni el linter ni los tests, así que se puede empaquetar una versión con tests en rojo.
- **Propuesta:** un workflow en Linux con `pnpm install --frozen-lockfile`, `pnpm check` y `pnpm exec vite build`, y un límite de tamaño para el arranque. Usar `pnpm check && pnpm build` en `empaquetar.sh`. Dejar fuera los fotogramas de referencia y los e2e de GPU: dependen de Chrome y GPU reales, y los hashes pueden cambiar entre máquinas.
- **Coste de GitHub:** gratis con runners estándar mientras el repositorio sea público. En privado hay una cuota mensual que sobraría para este uso.
- **Esfuerzo:** 1 a 2 h. **Ganancia:** 0 MB; las comprobaciones locales suman unos 7 s. **Confianza:** alta.

## Hallazgos de severidad media

### PES-5. Dos ONNX Runtime donde basta uno

- **Evidencia:** ver «¿Son duplicados los dos wasm?». En la copia se forzó una sola versión con `overrides` y `depth.ts` se apuntó al mismo wasm que los stems. El build emite un solo wasm, y `tsc` y los 555 tests pasan.
- **Propuesta:** en `pnpm-workspace.yaml`, `overrides: { onnxruntime-web: 1.22.0 }`, y en `src/engine/depth.ts` importar el `.wasm` y el `.mjs` de `onnxruntime-web/dist`.

| Opción | Wasm en total | Ahorro en disco | Efecto en los stems |
|---|---:|---:|---|
| Hoy | 43,5 MB | | Carga 21,9 MB |
| **A. Un solo `jsep` (recomendada)** | 21,9 MB | **21,6 MB** | Sin cambios |
| B. Stems con `onnxruntime-web/wasm` | 33,1 MB | 10,4 MB | Carga 11,2 MB y el worker baja de 399 a 51 KB |

- **Por qué A:** ahorra el doble en el paquete. B solo compensa en una versión web donde se use separar stems sin usar profundidad.
- **Esfuerzo:** 1 h, más probar la profundidad en Chrome con WebGPU y con WASM. **Ganancia:** 21,6 MB en disco, unos 5 MB en el zip. **Confianza:** alta en el build; falta la prueba en navegador.

### PES-6. Vulnerabilidades en las dependencias: muchas, casi todas ajenas a lo que se distribuye

- **Evidencia:** `pnpm audit` da 49 avisos (1 crítico, 36 altos, 11 moderados, 1 bajo). El crítico es de Vite: ejecución remota si el servidor de desarrollo se expone a la red. Afecta a la 8.1.5 y se corrige en la 8.1.7. No se ha encontrado `--host` en la configuración ni en la documentación, así que el riesgo actual es bajo.
- **Ruido:** `tar`, `sharp` y `semver` llegan por la parte de Node de `transformers`. `@xmldom/xmldom` llega por `pixi.js` y no aparece en los sourcemaps del build.
- **Propuesta:** subir Vite a una versión corregida y excluir los dos paquetes de Node:

```yaml
overrides:
  onnxruntime-web: 1.22.0
  '@huggingface/transformers>onnxruntime-node': '-'
  '@huggingface/transformers>sharp': '-'
```

- **Resultado probado** (los tres `overrides`, sin subir Vite): de 49 a 22 avisos y `node_modules` de 771 a 430 MB. Build, tipos y tests en verde.
- **Esfuerzo:** 1 h. **Ganancia:** 341 MB en cada máquina de desarrollo; 0 MB en el paquete. **Confianza:** alta.

### PES-7. Los modelos no se pueden reproducir con un comando

- **Evidencia:** `empaquetar.sh` exige seis ficheros fuera de Git y, si faltan, remite a dos documentos. Los de profundidad se bajan de `main`, sin fijar revisión, y ninguno se verifica con hash. Un clon limpio no puede generar el paquete.
- **Propuesta:** `scripts/bajar-modelos.sh` con URL de revisión fija y SHA-256, usado también antes de empaquetar. Alojar los stems convertidos en una release de GitHub o en Hugging Face.
- **Esfuerzo:** 1,5 h más la subida. **Ganancia:** 0 MB. **Confianza:** alta.

### PES-8. Si el puerto cambia, los proyectos parecen haber desaparecido

- **Evidencia:** los dos servidores empiezan en 5173 y pasan al siguiente si está ocupado. IndexedDB va por origen, y el puerto forma parte de él: en 5174 la aplicación sale vacía. 5173 es además el puerto por defecto de Vite, y basta con abrir el lanzador dos veces. `LEEME.txt` menciona el puerto, pero la aplicación no avisa.
- **Propuesta:** usar un puerto propio y fijo (por ejemplo 47615). Si ya responde Audio Reactive, abrir esa instancia; si lo ocupa otro programa, parar con un mensaje claro. A quien ya tenga proyectos en 5173, avisarle de que los exporte a `.arproj` antes de actualizar.
- **Esfuerzo:** 1 a 2 h. **Ganancia:** evita una aparente pérdida de datos. **Confianza:** alta, por lectura del código.

### PES-9. Versiones de render sin fijar

- **Evidencia:** `pixi.js`, `pixi-filters` y `mediabunny` usan `^`. El lockfile protege la instalación normal, pero un `pnpm update` puede cambiar píxeles o exportaciones. La auditoría de septiembre ya recomendaba fijarlas.
- **Propuesta:** versión exacta en esas tres y actualizar una a una, con los fotogramas de referencia delante.
- **Esfuerzo:** 0,5 h, más 1 a 2 h por cada actualización de PixiJS. **Ganancia:** estabilidad. **Confianza:** alta.

### PES-10. La justificación de `credentialless` parece incorrecta

- **Evidencia:** `vite.config.ts` y `SPIKE-STEMS.md` dicen que `require-corp` bloquearía la descarga de Hugging Face. Según la especificación, `require-corp` exige CORP a las peticiones `no-cors`; un `fetch` en modo CORS con `Access-Control-Allow-Origin` válido pasa sin esa cabecera. Es el caso que describe el propio documento.
- **Impacto:** se descarta una configuración más compatible con otros navegadores por un motivo que probablemente no existe.
- **Propuesta:** probar `require-corp` sin modelos locales. Si funciona, usar la misma cabecera en desarrollo y en el paquete, y corregir los comentarios.
- **Esfuerzo:** 0,5 h. **Ganancia:** un solo comportamiento en los dos entornos. **Confianza:** media-alta; no se ha probado en navegador.

## Hallazgos de severidad baja

| ID | Evidencia | Propuesta | Horas | Ganancia | Confianza |
|---|---|---|---:|---|---|
| PES-11 | `servidor.mjs` llama a `decodeURIComponent` sin `try`: una URL mal codificada lanza una excepción no capturada y puede cerrar el servidor. La comprobación `startsWith(RAIZ)` acepta carpetas hermanas con el mismo prefijo. Solo escucha en `127.0.0.1`. | Responder 400 y comparar con `RAIZ + sep`. | 0,5 | Robustez | Alta |
| PES-12 | `servidor.mjs` manda `no-cache` sin `ETag` ni `Last-Modified`, así que el navegador no puede revalidar y relee los modelos. El de Python sí admite fecha de modificación. | Caché `immutable` para `/assets/` y validador para `/modelos/`. | 0,5 | Hasta ~120 MB releídos del disco local por sesión con stems | Media |
| PES-13 | El modelo q8 (27,3 MB) solo se usa si WebGPU falla. | **Mantenerlo.** Sin él, un equipo sin WebGPU se queda sin profundidad cuando no hay red. | 0 | 27,3 MB si algún día se quita | Alta |
| PES-14 | El arranque incluye código de PixiJS que no se usa, como parte del renderer WebGPU (~34 KB en `index`), porque el motor fuerza `preference: 'webgl'`. | No tocar. Separar paneles con `lazy()` tampoco compensa en una aplicación local. | 0 | Menos de 100 KB | Media |
| PES-15 | `package.json` no fija `packageManager` ni `engines`, y la versión es `0.0.0` con etiquetas hasta `v0.24`. `empaquetar.sh` solo detecta cambios sin commitear en `src`, no en `public`, `scripts` ni la configuración. | Declarar pnpm 11.17.0 y Node 24, y mirar todo el árbol en `git status`. | 0,5 | Builds repetibles | Alta |
| PES-16 | `test:e2e` encadena más de 50 scripts con `&&` en una línea: el primer fallo oculta los siguientes. | Un lanzador corto que recorra `tests/e2e/*.mjs` y resuma los fallos. | 1 | Diagnóstico más rápido | Alta |

## Dependencias

Última versión publicada en npm a 2026-12-27.

| Paquete | Instalada | Última | Licencia | Recomendación |
|---|---|---|---|---|
| `pixi.js` | 8.19.0 | 8.24.0 | MIT | Actualizar con fotogramas de referencia |
| `pixi-filters` | 6.1.5 | 6.1.5 | MIT | Mantener. Sin versiones desde noviembre de 2025: vigilar |
| `mediabunny` | 1.51.0 | 1.66.8 | MPL-2.0 | Actualizar probando códecs y exportación |
| `@huggingface/transformers` | 3.7.1 | 4.3.2 | Apache-2.0 | No subir antes de la entrega: salto mayor y arrastra otro ONNX Runtime |
| `onnxruntime-web` | 1.22.0 | 1.31.1 | MIT | Mantener junto a `transformers`; subir los dos a la vez |
| `ag-psd` | 31.0.2 | 34.4.1 | MIT | Sin urgencia |
| `pdfjs-dist` | 6.3.289 | 6.5.438 | Apache-2.0 | Actualización menor |
| `react`, `react-dom` | 19.2.8 | 19.3.1 | MIT | Actualización menor |
| `zustand` | 5.0.14 | 5.1.1 | MIT | Actualización menor |
| `vite` | 8.1.5 | 8.4.6 | MIT | **Actualizar primero** (PES-6) |

Las licencias de ejecución son compatibles con GPL-3.0. `sharp` arrastra `libvips` (LGPL-3.0), pero es solo de Node y no llega al paquete.

## Decisiones de stack

| Alternativa | Veredicto | Motivo |
|---|---|---|
| React, Vite, Zustand, PixiJS | **Mantener** | Build de 2 s y arranque de 375 KB con gzip. Cambiarlos no resuelve ningún problema medido. |
| Render de PixiJS en WebGPU | **No ahora** | Los 32 efectos propios están en GLSL y habría que portarlos a WGSL y rehacer los fotogramas de referencia. Reconsiderar solo si un perfil muestra que el límite es WebGL. |
| WebGPU para profundidad | **Mantener** | Ya funciona: ~0,16 s por fotograma frente a ~5,6 s en WASM, según el spike. |
| WebGPU para stems | **No** | El spike midió más de 150 s en la primera pasada. |
| Tauri | **No antes de la entrega** | En macOS usa WKWebView, no Chromium. Peligran las APIs de carpetas y de fuentes locales, y habría que validar WebCodecs, WebGPU e hilos. El ROADMAP calcula 25 a 40 h. |
| Electron | **La opción prudente si hace falta una app** | Conserva Chromium y las APIs actuales a cambio de unos 100 MB más (estimación, sin medir). Permite carpetas reales y elimina el problema del puerto. |
| Demo web pública | **Merece la pena estudiarla** | Con PES-3 cada stem baja de 25 MiB, el límite por fichero que recuerdo de Cloudflare Pages (verificar). La profundidad fp16 seguiría viniendo de Hugging Face. Hacen falta las cabeceras COOP y COEP. |

## Orden propuesto

1. **PES-1**: confirmar la visibilidad del repositorio.
2. **PES-2**: licencia y avisos, antes de volver a repartir el zip.
3. **PES-5 y PES-6** juntos: son los mismos `overrides`.
4. **PES-3 y PES-7** juntos: convertir los modelos y publicarlos con hash.
5. **PES-4 y PES-8**: CI y puerto fijo.

| Paquete | Carpeta | Zip |
|---|---:|---:|
| Hoy (`dist` del 7 de octubre) | 234 MB | 189,8 MB |
| Con PES-3 y PES-5 | 157 MB | 129,4 MB |
| **Ahorro** | **77 MB (33 %)** | **60,4 MB (32 %)** |

La simulación comprimió `dist` sin el lanzador ni los servidores, que pesan unos KB.

## Lo que no se ha comprobado

- Nada en navegador: ni tiempo de arranque real, ni profundidad con el ONNX Runtime unificado, ni stems fp16 con música.
- El contenido de `.claude/memory` y del historial en busca de datos sensibles.
- Tauri, Electron y Cloudflare Pages: valoración por conocimiento general, sin prototipo.

## Fuentes externas

- [COEP en MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Embedder-Policy) y [HTML Standard](https://html.spec.whatwg.org/dev/browsers.html), para PES-10.
- [Precios de GitHub Actions en 2026](https://latchkey.dev/learn/cost/github-actions-pricing-explained), fuente secundaria, para PES-4.

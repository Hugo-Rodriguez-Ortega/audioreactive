# Auditoría de dependencias y de código propio

Punto 7 del plan de software del TFG (Bloque C). Fecha: **2026-09-19**, sobre el commit `b8a7dfa`.

Para qué sirve: responder con datos a la pregunta que va a hacer el tribunal —**qué has hecho tú y
qué es de otros**— y dejar decidido qué pasa con cada dependencia antes de publicar el proyecto
con licencia GPL-3.0.

Es la mitad «auditoría» del punto 7. La otra mitad, **limpiar la huella de la herramienta de IA
en el código antes de publicar**, se hace justo antes de abrir el repositorio: hacerla ahora
obligaría a repetirla. Limpiar no es ocultar: cada uso de IA se declara en `docs/USO-IA.md`, como
exige la guía docente 26-27.

---

## 1. Resumen

- **9 dependencias de ejecución** (6 hasta el 2026-09-19), todas con licencias compatibles con
  GPL-3.0 (seis MIT, una MPL-2.0 y dos Apache-2.0).
- **~24.300 líneas de código propio** en `src/` (sin contar tests), más ~12.300 de tests (3.900
  unitarias, 7.700 de extremo a extremo y 640 de fotogramas de referencia).
- **De los 61 efectos, 32 son propios** (shaders GLSL escritos para el proyecto o lógica del
  motor) y **29 envuelven un filtro de `pixi-filters` o de PixiJS**. Incluso en esos 28, lo
  audio-reactivo es propio: los mandos, su modulación por sonido o LFO, el randomizer y el
  orden en la cadena.
- Lo que hace que esto sea **un visualizador audio-reactivo** y no un editor de imagen —el motor
  de audio, la detección de tempo, la sonoridad, el reloj de canción, los mapas de tiempo, la
  reconciliación del documento con el motor, el export determinista— **es todo propio**.

---

## 2. Dependencias de ejecución

| Paquete | Versión | Licencia | Qué hace aquí | ¿Se puede sustituir? |
|---|---|---|---|---|
| `pixi.js` | 8.19.0 | MIT | Motor WebGL: árbol de escena, texturas, filtros, render a textura. | No compensa. Es la base del render; reescribirlo sería otro proyecto. |
| `pixi-filters` | 6.1.5 | MIT | 25 de los filtros de efecto (desenfoques, glitch, CRT, bloom, ASCII…). | Sí, uno a uno. Ver §4. |
| `mediabunny` | 1.51.0 | **MPL-2.0** | Empaquetar MP4/WebM y hablar con WebCodecs en el export offline. | Con Tauri, en parte (codificador nativo). En el navegador no hay alternativa razonable. |
| `ag-psd` | 31.0.2 | MIT | *(Desde el 2026-09-19.)* Leer `.psd` con sus capas separadas al importarlos. Se carga a demanda: quien no importe un PSD no la descarga. Arrastra `pako` (MIT, descomprimir) y `base64-js` (MIT). | Sí, pero caro: el formato de Photoshop está documentado pero es enorme. No compensa. |
| `pdfjs-dist` | 6.3.289 | Apache-2.0 | *(Desde el 2026-09-19.)* Leer la copia PDF que Illustrator guarda dentro de un `.ai`, y los PDF. A demanda, con su worker. | Sí en teoría (es el lector de PDF de Firefox), no en la práctica: un motor de PDF es un proyecto entero. |
| `react`, `react-dom` | 19.2.8 | MIT | La interfaz. | No tiene sentido. |
| `zustand` | 5.0.14 | MIT | El store del documento (con historial y agrupación de cambios propios encima). | Sí (es pequeño), pero no aporta nada hacerlo. |
| `@huggingface/transformers` | 3.7.1 | Apache-2.0 | *(Desde el 2026-09-19.)* El mapa de profundidad (Depth Anything V2 Small, Apache-2.0) en el navegador, sobre onnxruntime-web (MIT). Se carga a demanda en su propio trozo. | Sí: se podría usar onnxruntime-web directamente con el preproceso escrito a mano (~1 día). |

**Pesos de modelos:** el de profundidad (Depth Anything V2 **Small**) es Apache-2.0; las variantes
Base y Large son CC-BY-NC y no se deben usar. Los pesos no van en el repositorio: se descargan
de Hugging Face la primera vez.

Tres dependencias de `@huggingface/transformers` son solo para Node (onnxruntime-node, sharp,
protobufjs) y `pnpm-workspace.yaml` les niega los scripts de compilación.

**Compatibilidad con GPL-3.0:** MIT y Apache-2.0 son compatibles. **MPL-2.0 también**: es
copyleft *por fichero*, así que solo obligaría a publicar cambios hechos DENTRO de los ficheros
de mediabunny, y no se modifica ninguno. Basta con conservar su aviso de licencia al distribuir.

### Dependencias de desarrollo

TypeScript, Vite, Vitest, oxlint, Playwright y los tipos de React y Node (MIT o Apache-2.0).
No se distribuyen con la aplicación.

**Las fuentes de fábrica** (Inter, JetBrains Mono, Playfair Display, Space Grotesk, Anton, vía
`@fontsource`) están bajo **OFL-1.1**, que permite incluirlas en el programa y embeberlas en los
proyectos. Al distribuir hay que acompañarlas de su licencia. **Pendiente para el empaquetado:**
añadir los textos OFL al paquete que se publique.

**Iconos:** 11 trazos de Feather Icons (MIT), copiados en `src/ui/Icon.tsx` con su aviso. No
son dependencia.

---

## 3. Lo propio, por módulos

| Zona | Líneas | Qué contiene |
|---|---:|---|
| `src/engine` | ~9.200 | Motor visual (reconciliación del documento con PixiJS, estelas, eco, máscaras, cámara), motor de audio (FFT de 4096, bandas por octava, auto-gain por sonoridad BS.1770, latencia), detección de tempo y golpes, LFOs sin estado, randomizer, mapas de tiempo del vídeo, ida y vuelta, anillo de retardo, export determinista y sus destinos, selección en el lienzo. |
| `src/store` | ~4.900 | Modelo del documento, historial con agrupación, 15 migraciones de versión, proyectos en IndexedDB y `.arproj`. |
| `src/ui` | ~6.100 | Paneles, selector de efectos, línea de tiempo, espectro, osciloscopio de respuesta, marco de selección. |
| `src/effects` | ~3.700 | Registro de efectos (contrato de mandos) y las definiciones de los 61 efectos, con los 32 shaders propios. |
| `src/fonts`, `src/shapes`, `src/text` | ~800 | Fuentes embebidas en el proyecto, capas de forma y de texto. |

Decisiones de ingeniería que conviene contar en la memoria porque son del proyecto y no de una
biblioteca: el export que coincide fotograma a fotograma con la vista previa (todo es función
del tiempo de canción), el auto-gain para que un preset reaccione igual con cualquier máster, el
espectrograma en un worker, la reconciliación por huella de estructura (60 cambios de un mando
no reconstruyen nada) y los fotogramas de referencia que vigilan los shaders.

---

## 4. Efectos: propios y de biblioteca

**Propios (32):** Bolas, Umbral, Invertir, Quitar blancos, Quitar negros, Relleno, Mapa de
degradado, Reemplazar color, Giro 3D, Calor, Onda senoidal, Aberración cromática, Rejilla de
cristal, Caleidoscopio, Duplicar (con su anillo de retardo), Simetría, Posterizar, Viñeta,
Median, Buscar trazados, Relieve, los seis de Profundidad (desenfoque, niebla, recorte, paralaje,
Luz de relieve y Ver la profundidad), y los de motor: Velocidad, Estelas, Zoom de estela, Giro de estela y Echo.

**De `pixi-filters` o PixiJS (29):** Brillo, Contraste y Saturación (`AdjustmentFilter`), Tono y
color, Difuminar, Glitch, Separación RGB, Retorcer, Zoom borroso, Desenfoque de movimiento,
Reflejo, Maqueta, Ruido simplex, Rayos de sol, Ojo de pez, Desenfoque de giro, Televisor,
Contorno, Onda expansiva, Pixelar, Granulado, Semitono, Sombra paralela, Bloom, Resplandor,
Película antigua, ASCII, Desenfoque rápido y Repujado.

### Candidatos a reescribir para que sean del proyecto

Por orden de lo que se gana frente a lo que cuesta:

1. **Brillo, Contraste y Saturación.** Tres líneas de GLSL cada uno; reescritos, se pueden
   fundir en un solo pase («Ajustes») y ahorran dos pases a pantalla completa por capa (punto 15
   del plan, rendimiento). Coste: 1-2 h.
2. **Pixelar, Granulado y Semitono.** Shaders cortos, y hacerlos propios permite que respeten el
   formato (el píxel en píxeles de la mesa, no de la vista previa) como el resto de efectos
   propios. 2-3 h.
3. **Glitch y Separación RGB.** Son de los más audio-reactivos y los que más se ven en una
   demo; uno propio podría cortar a compás con el mismo hash que el randomizer. 4-6 h.

**No compensa reescribir** los desenfoques (Kawase, Gaussiano, Zoom, Movimiento, Giro): son
algoritmos estándar y bien optimizados. Tampoco Bloom, Rayos de sol, Televisor, Película antigua
y ASCII: mucho código para el mismo resultado.

---

## 5. Riesgos que no son de licencia

- **El proyecto funciona, en la práctica, solo en Chrome** (WebCodecs, `VideoEncoder`, File
  System Access, `preference: 'webgl'`), y la interfaz lo dice donde toca. Con Tauri en macOS el
  motor web es WKWebView, no Chromium, y esas APIs no están garantizadas: es el riesgo principal
  del punto 12. La abstracción `FrameSink` (2026-09-19) deja preparado el sitio para un
  codificador nativo.
- **Dependencias con versión «^»**: una actualización menor de PixiJS o `pixi-filters` podría
  cambiar un fotograma. Los dos fotogramas de referencia (`tests/visual/`) lo detectan; antes de
  publicar conviene fijar versiones exactas.

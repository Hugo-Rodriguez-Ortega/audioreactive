# 14 · Arquitectura, calidad de código y escalabilidad

Fecha: 2026-12-27 · Commit base: `2dd89af` · Alcance: `src/` y `tests/`

## 1. Resumen

La base es buena: `strict` activado, 0 errores de TypeScript, 555 tests unitarios en verde, ningún `any`, ningún ciclo de imports en ejecución, migraciones versionadas y la aritmética delicada separada en módulos puros con tests (`shaping`, `timeMap`, `videoTime`, `songClock`, `viewport`).

El problema está concentrado en tres sitios:

1. **`VisualEngine.ts` reúne unas doce responsabilidades** y no se puede instanciar en un test. Ahí han aparecido seis defectos de comportamiento, tres de ellos reproducidos.
2. **Un tipo de capa nuevo se escribe a mano en más de diez sitios.** Dos ya se olvidaron para forma, texto y degradado (ARQ-3 y ARQ-4).
3. **El store repite cuatro veces la misma API de mandos.**

**Recomendación:** corregir primero ARQ-1 a ARQ-7, cada uno en su commit y con su test. Después, extraer sin cambiar comportamiento. Mezclar las dos cosas haría imposible saber si un cambio de imagen es un arreglo o una regresión.

### Recuento

| Severidad | Nº | Hallazgos |
|---|---|---|
| Crítica | 0 | — |
| Alta | 7 | ARQ-1, 2, 3, 5, 8, 12, 20 |
| Media | 14 | ARQ-4, 6, 7, 9, 11, 13, 14, 16, 17, 18, 19, 21, 22, 26 |
| Baja | 7 | ARQ-10, 15, 23, 24, 25, 27, 28 |

### Cómo se ha verificado

- **Reproducido:** ARQ-1, ARQ-2 y ARQ-3, llamando a los métodos reales desde Node con el audio simulado y un cálculo de tabla falso. No se ha visto el efecto en pantalla.
- **Leído en el código:** todo lo demás.
- **Ejecutado:** `tsc -p tsconfig.app.json` (0 errores), `oxlint` (sin avisos) y `vitest run` (36 archivos, 555 tests).
- **No ejecutado:** `test:e2e` ni `test:visual`, porque necesitan servidor y navegador.

### Qué significan las horas

Son horas de **trabajo de un agente de Claude Code** (escribir el cambio y pasar tipos y unitarios), calculadas por volumen de código. **No incluyen** la revisión de Hugo ni lo que tarden `test:visual` y `test:e2e`, que no se han medido. Son estimaciones, no mediciones.

---

## 2. Hallazgos

### 2.1 Defectos de comportamiento

Corregir antes de dividir archivos.

| ID | Archivo:línea | Problema | Sev. | Horas | Arreglo propuesto |
|---|---|---|---|---|---|
| **ARQ-1** | `src/engine/PixiCanvas.tsx:26,419` · `src/store/tree.ts:1018` · `src/engine/VisualEngine.ts:839,3125` | El mapa de tiempo solo se recalcula en `syncLayers`, y este se lanza con `structuralKey`, que excluye `params`. **Mover «Velocidad» no actualiza el mapa.** Tampoco lo hacen tempo, LFO ni canción. La preview busca posiciones con el mapa viejo; el export lo rehace en `beginOffline`. Preview y archivo no coinciden. | Alta | 0,2 | Suscribir `TimeMaps.sync()` a una clave propia (efectos `time`, tempo, LFO, audio, duración, `autoGainDb`), con espera corta durante el arrastre. |
| **ARQ-2** | `VisualEngine.ts:783,839,3195` | `syncTimeMaps` se llama al final de **cada nivel** de `syncLevel`. La llamada de un grupo solo ve a sus hijos y borra los mapas de los demás. **Con un grupo en el proyecto, aunque esté vacío, cada reconciliación deja los vídeos a velocidad natural** hasta recalcular. Puede afectar al export si una capa cruza su tramo a mitad de render; esto último no se ha comprobado. | Alta | 0,1 | Llamarlo una sola vez desde `syncLayers`, con el árbol completo. |
| **ARQ-3** | `VisualEngine.ts:692-708` · `src/engine/levels.ts:29-32` | La limpieza de señales solo reconoce como vivos los efectos y `tr:`. **Borra las envolventes de `sh:`, `tx:` y `gr:` en cada reconciliación.** Los mandos con audio de formas, textos y degradados saltan; en pausa vuelven a su base. | Alta | 0,1 | Una función `signalOwnersOf(node)` en `levels.ts`, usada por la limpieza y por ARQ-4. |
| **ARQ-4** | `VisualEngine.ts:2318` | `warmSignals` calienta colocación y efectos, pero no forma, texto ni degradado. Al arrastrar el cabezal en pausa, esos mandos no se recolocan. | Media | 0,1 | Recorrer los mandos con un único iterador, `forEachNumberParam(node)`. |
| **ARQ-5** | `VisualEngine.ts:1936,2545,2967` · `src/engine/exporter.ts:522-562` · `src/effects/defs/pattern.ts:431,484` | `beginOffline` no reinicia `t`, envolventes, medias ni golpes. CRT y onda expansiva leen `ctx.time`. **Dos exports del mismo proyecto en la misma sesión pueden salir distintos**, en contra de lo que promete `effects/types.ts`. | Alta | 0,3 | Reiniciar el estado temporal al empezar, calentar señales antes de `start` y pasar esos dos efectos a `songTime`. Cambia sus imágenes de referencia. |
| **ARQ-6** | `VisualEngine.ts:2297,2457` | Al calentar en pausa, `this.t` no avanza dentro del bucle. En modo golpe solo cuenta el primer golpe del tramo. | Media | 0,1 | Dar a `SignalEngine` un reloj explícito que avance con cada paso. |
| **ARQ-7** | `VisualEngine.ts:1000,1019` | Las texturas del eco se crean sin `exportScale`; estela, máscara, degradado y profundidad sí lo usan. Con supermuestreo, las copias salen a menor resolución que la capa. | Media | 0,1 | Usar la fábrica común de ARQ-16 e incluir la escala en la condición de reconstrucción. |

### 2.2 Arquitectura

| ID | Archivo:línea | Problema | Sev. | Horas | Arreglo propuesto |
|---|---|---|---|---|---|
| **ARQ-8** | `VisualEngine.ts:463-3659` | Clase de ~3.200 líneas: reconciliación, señales, vídeo, cámara, dibujo, eco, estela, profundidad, mapas de tiempo, vista, geometría, export y medición. `LayerView` mezcla el estado de todas. | Alta | 1 | Plan de la sección 3. |
| **ARQ-9** | `src/store/useStore.ts:944-2331` | Un solo `create` con documento, historial, preferencias, portapapeles, audio, directo y export. | Media | 0,6 | Plan de la sección 4. |
| **ARQ-10** | `src/App.css` | 2.214 líneas en un archivo global. Funciona, pero cuesta encontrar y borrar reglas. | Baja | 0,1 | Plan de la sección 5. |
| **ARQ-11** | `src/ui/EffectsPanel.tsx` | 1.824 líneas con más de 15 componentes. `ShapeSection`, `TextSection` y `GradientSection` son casi iguales. | Media | 0,4 | Carpeta `ui/params/` y una `ParamSection` común, después de ARQ-13. |
| **ARQ-12** | `src/store/tree.ts:684` y sitios de la sección 6.2 | Añadir un tipo de capa obliga a tocar ~10 archivos sin que el compilador avise de los olvidos. | Alta | 0,6 | Registro `LAYER_TYPES` y contrato `LayerContent` (sección 6.2). |
| **ARQ-19** | `src/engine/PixiCanvas.tsx:7` · `useStore.ts:72-78` · `src/store/useProjects.ts` | Capas invertidas: el motor importa UI (4 imports), el store importa UI (1) y motor (4). No hay ciclos hoy, pero el margen es pequeño. | Media | 0,2 | Mover `PixiCanvas` a `ui/` y `liveAudioState` a `store/`. Inyectar en `useProjects` lo que necesita del motor. |

### 2.3 Duplicación

| ID | Archivo:línea | Problema | Sev. | Horas | Arreglo propuesto |
|---|---|---|---|---|---|
| **ARQ-13** | `useStore.ts:1041-1147,1573-1581,1673-1936` | Base, sensibilidad, banda, respuesta, fuente y keyframe existen por separado para efecto, colocación, forma, texto y degradado: unas 30 acciones para seis operaciones. | Media | 0,4 | Acciones por `ParamTarget`, que ya existe: `setBase(target, v)`, `setBand(target, …)`. Conservar las claves de agrupación del historial. |
| **ARQ-14** | `useStore.ts:1252,1309,1355,1389,1416,1790,1861` | Cinco literales completos de `Layer` y dos de `Group`. Un campo nuevo se escribe siete veces. | Media | 0,1 | `createLayer(mediaType, patch)`, `createGroup(patch)` e `insertAndSelect(layer)`. |
| **ARQ-15** | `useStore.ts:1582,1646` | `moveNodeKeys` y `copyNodeKeys` son iguales salvo una función. | Baja | 0,1 | `mapNodeParams(node, fn)`, útil también para ARQ-4. |
| **ARQ-16** | `VisualEngine.ts:861,958,1000,1019,1227,1577,2592` · `1443/1469` · `2031/2147` · `1286/1527/1645/2472/3303` | Siete creaciones de `RenderTexture` del tamaño de la mesa, dos liberaciones de cámara, dos bucles de vídeo con reglas comunes y cinco cálculos de «valor modulado». ARQ-7 sale de esta copia. | Media | 0,3 | `createStageTexture(ctx)`, `releaseCameraStream(view)` y `resolveNumericParams(defs, params, owner)`. |

### 2.4 Tipado

| ID | Archivo:línea | Problema | Sev. | Horas | Arreglo propuesto |
|---|---|---|---|---|---|
| **ARQ-17** | `tree.ts:684` | `Layer` no se discrimina por `mediaType`: puede ser texto con `text: null` o tener `shape` y `camera` a la vez. Obliga a comprobar nulos por todo el código. | Media | 0,4 | Unión discriminada **solo en memoria**, estrechada en `normalizeNodes`. El JSON guardado no cambia. |
| **ARQ-18** | `src/effects/types.ts` (`FilterEffectDef`) · `src/effects/defs/depth.ts:167-432` · `timeDisplace.ts:127-129` · `tree.ts:398` · `useStore.ts:1592,1656` | `create` devuelve `Filter` y `apply` lo recibe sin tipo: cada efecto hace un cast y 14 son `as unknown as`. `LayerTransform` necesita otros cuatro casts dobles. | Media | 0,3 | `defineFilterEffect<F extends Filter>({ create, apply })`, que oculta la genericidad en un punto. `mapTransform(t, fn)` para la colocación. |

### 2.5 Tests

| ID | Archivo:línea | Problema | Sev. | Horas | Arreglo propuesto |
|---|---|---|---|---|---|
| **ARQ-20** | `src/engine/audio.ts:176,804` · `VisualEngine.ts` · `useStore.ts` | Los dos módulos más grandes **no tienen tests unitarios**. Importar el motor crea un `AudioContext`, así que falla en Node. | Alta | 0,5 | Crear el contexto en el primer uso. Añadir `useStore.test.ts` y, tras extraer, tests de `SignalEngine` y `TimeMaps`. |
| **ARQ-21** | `package.json` (`test:e2e`) · `tests/e2e/*.mjs` | 61 scripts encadenados con `&&`: el primer fallo oculta el resto. Todos repiten el arranque del navegador y casi todos su propio `check`. No hay CI ni comprobación de tipos en los `.mjs`. | Media | 0,4 | `tests/e2e/_harness.mjs` y un lanzador que ejecute todos y resuma. CI con `pnpm check` en cada push. |
| **ARQ-22** | `tests/e2e/*` | Los tests usan `engine.views` (10 veces) y `viewZoom` (4), que son privados, y buscan por texto en español (45 usos). Romperán con la división y con la traducción. | Media | 0,3 | Fachada `__engine.debug` solo en desarrollo y `data-testid` en los elementos que se buscan por texto. |

**Huecos de cobertura concretos:**

- Vídeo con «Velocidad» y un grupo en el mismo proyecto (ARQ-2). `video-speed.mjs` no crea grupos.
- Mover «Velocidad» sin pasar por `beginOffline` (ARQ-1). El test pasa por ahí y tapa el fallo.
- Forma, texto y degradado modulados por audio al reconciliar o arrastrar en pausa (ARQ-3, ARQ-4).
- Dos exports seguidos con el mismo hash (ARQ-5).
- Eco con supermuestreo (ARQ-7).
- La escena de `golden-frame.mjs` no incluye formas, texto ni degradado.
- Sin unitarios: historial y portapapeles del store, `persist`, `projectFile`, `exporter`, `saveTarget`, `reverseProxy`, `depth` y `stemsClient`. Varios sí tienen e2e.

### 2.6 Mantenimiento

| ID | Archivo:línea | Problema | Sev. | Horas | Arreglo propuesto |
|---|---|---|---|---|---|
| **ARQ-23** | Ver lista | Código muerto o exportado sin necesidad. | Baja | 0,1 | Borrar la primera lista; quitar `export` en la segunda. |
| **ARQ-24** | `VisualEngine.ts:171-230,981,2185-2204,2998-3018,3495-3514` · `useStore.ts:856-876,1033` · `exporter.ts:612` | Comentarios JSDoc separados de su función: el editor enseña la explicación equivocada. | Baja | 0,1 | Recolocarlos al extraer cada módulo. |
| **ARQ-25** | `VisualEngine.ts:620,836-838` | Comentarios que ya no son ciertos: dicen que `syncLayers` corre con cada cambio, incluido un deslizador. Es el origen de ARQ-1. | Baja | 0,1 | Corregirlos junto con ARQ-1. |
| **ARQ-26** | `useStore.ts:996-1010` | El historial agrupa por clave, sin fin de gesto. **Dos arrastres separados del mismo mando son un solo ⌘Z.** | Media | 0,2 | `endGesture()` al soltar el puntero o el foco, que ponga `lastCoalesce = null`. |
| **ARQ-27** | `VisualEngine.ts:3654` | `destroy()` no libera por su cuenta vídeos, copias invertidas, mapas de profundidad ni temporizadores. Afecta sobre todo a recargas en desarrollo. | Baja | 0,1 | Extraer `disposeView(view)` de `syncLayers:660-680` y usarlo en los dos sitios. |
| **ARQ-28** | `.oxlintrc.json` · `src/ui/NumberValue.tsx:91` | Lint mínimo: no revisa dependencias de hooks, y hay una excepción a una regla que no está activa. Nada impide que una capa importe a otra. | Baja | 0,2 | Activar `exhaustive-deps` y prohibir `engine → ui` y `store → ui`. |

**Para borrar (sin usos encontrados):**

- `insertNode` (`tree.ts:879`), `paramDef` (`effects/registry.ts`), `transformOwner` (`levels.ts:29`; mejor usarlo en vez del literal `tr:`), `TEXT_PARAM_MAP` (`text/index.ts`) y `MAX_LADO_PSD` (`psdImport.ts`).
- `src/assets/react.svg`, `vite.svg` y `hero.png`: ninguna referencia en `src` ni en `index.html`.
- Clases `.file-row` y `.reset-btn`. Las `.drop-*` parecen construirse con plantilla: **no borrarlas sin mirar**.
- `resetZoom` (`VisualEngine.ts:3640`) solo existe para scripts externos.

**Usados solo por tests:** `replaceNode`, `cloneParam`, `hasSpans`, `averageSpeed`, `buildSpectrogram`, `contarCapas`, `isDefaultDepthAdjust`. Decidir si se quedan. Hay además unas decenas de tipos y constantes exportados que solo usa su propio archivo.

---

## 3. División de `VisualEngine.ts`

**Principio:** `VisualEngine` queda como fachada con los mismos métodos públicos. Los módulos reciben un contexto explícito y no leen el store por su cuenta.

```ts
interface EngineContext {
  renderer: Renderer
  format: { width: number; height: number }
  songTime: number
  exportScale: number
  offline: boolean
}
```

| Paso | Módulo nuevo | Sale de (líneas) | Riesgo | Tests que lo protegen |
|---|---|---|---|---|
| 0 | Arreglos ARQ-1 a 7 y sus tests | — | Medio | Los de la lista de huecos |
| 1 | `engineRef.ts`, `mediaElements.ts`, `cameraPlaceholder.ts`, `canvasUtils.ts` | 27-42, 129-156, 3661-3767 | Muy bajo | `tsc`, `arranque`, `gpu-limits` |
| 2 | `view/CanvasView.ts` (zoom y paneo) y `view/CanvasGeometry.ts` (cajas y conversiones) | 2904-2932, 3422-3652 | Bajo | `viewport.test`, `lienzo-vista`, `lienzo-seleccion`, `seleccion-multiple`, `trazados` |
| 3 | `signals/SignalEngine.ts` | 548-557, 689-708, 2317-2533 | Medio | `shaping.test`, `lfo.test`, `golpes`, `lfo`, `randomizer`, `stems-modulacion`, `golden-frame` |
| 4 | `video/TimeMaps.ts` | 105-127, 559-570, 3112-3407 | Medio | `timeMap.test`, `video-speed` |
| 5 | `video/VideoSync.ts` y `video/ReverseClip.ts` | 219-229, 1774-1837, 2020-2178, 2217-2253 | **Alto** | `videoTime.test`, `video-clip`, `video-speed`, `video-pingpong`, `pingpong-fluido` |
| 6 | `layers/{shape,text,gradient,camera,media}.ts` con contrato `LayerContent` | 1258-1772, 2856-2863 | Medio | `formas`, `trazados`, `texto`, `degradado`, `camara` |
| 7 | `passes/{Echo,Trail,Depth,Matte}.ts` | 171-254, 855-904, 948-1256, 2552-2657 | **Alto** | `echo`, `trail-order`, `profundidad`, `capas-sombra`, `golden-frame` |
| 8 | `FilterChain.ts` | 1839-1917 | Medio | `golden-shaders`, `trail-order`, `catalogo` |
| 9 | `export/OfflineSession.ts` y `benchmark.ts` | 2934-3110 | Medio | `secuencia-png`, `codecs`, `export-a-disco`, `golden-frame` |

**Queda en `VisualEngine.ts`:** `init`, `syncLayers`, `syncLevel`, `step`, `animate`, `previewAt`, `resize` y `destroy`; objetivo, 700-900 líneas.

**Reglas de cada paso:**

- Un commit por paso: solo mover y pasar dependencias.
- `golden-frame` y `golden-shaders` deben dar **el mismo hash**. Si cambia, el paso está mal.
- `LayerView` se reparte al final de cada paso: cada módulo guarda su parte (`view.echo`, `view.video`…).
- Antes del paso 2 hay que resolver ARQ-22, porque los e2e leen `views` y `viewZoom`.
- En `animate`, no tocar el orden: colocar → eco → estela → textura de máscara. Los comentarios de 2796-2851 explican por qué.

## 4. División de `useStore.ts`

`useStore` sigue siendo un único store y conserva su API; solo cambian los archivos.

| Paso | Módulo nuevo | Sale de (líneas) | Riesgo | Tests que lo protegen |
|---|---|---|---|---|
| 0 | `useStore.test.ts`: historial, agrupación, selección, pegar y `hydrate` | — | — | Se crea aquí |
| 1 | `preferences.ts` y `formats.ts` | 300-422 | Muy bajo | `latencia-equipo`, `directo-audio`, `gpu-limits` |
| 2 | `nodeFactory.ts` (ids, clonado, ARQ-14) y `registryDefaults.ts` | 140-298 | Bajo | `tree.test`, `formas`, `texto`, `degradado`, `migrate-v1` |
| 3 | `modSource.ts` | 856-935 | Muy bajo | `stems-modulacion`, `lfo` |
| 4 | `history.ts` (`snapshot`, `commit`, `undo`, `redo`) | 957-1010, 2281-2329 | Medio | Paso 0 |
| 5 | `slices/session.ts` (audio, directo, export) | 2230-2279 | Bajo | `liveAudioState.test`, `directo-audio`, `grabar-directo` |
| 6 | `slices/nodes.ts` y `slices/transform.ts` | 1248-1552, 1912-2037 | Medio | `tree.test`, `sacar-de-grupo`, `seleccion-multiple` |
| 7 | `slices/effects.ts`, `slices/tempo.ts`, `slices/clipboard.ts` | 1555-1572, 2039-2228 | Medio | `selector-efectos`, `lfo`, `randomizer` |
| 8 | `slices/params.ts` por `ParamTarget` (ARQ-13) | 1018-1185, 1573-1859 | **Alto** | `keyframes`, `keyframes-carriles`, `keyframes-copiar`, `sensibilidad-bipolar` |

- El paso 8 cambia la API interna. Mantener los nombres antiguos como alias hasta migrar paneles y tests.
- `Doc` se enumera a mano en `snapshot` (dos veces) y en `SavedDoc`. Una lista `DOC_KEYS` tipada evita olvidar un campo en el historial.

## 5. División de `App.css`

**Paso 1, sin riesgo de cascada:** cortar por tramos **contiguos** e importarlos en el mismo orden desde `src/styles/index.css`. La prueba es exacta: los archivos concatenados deben ser idénticos byte a byte al original.

| Archivo | Líneas | Archivo | Líneas |
|---|---|---|---|
| `01-base.css` | 1-33 | `11-node-transform.css` | 1603-1640 |
| `02-layout.css` | 34-123 | `12-preview-storage.css` | 1641-1703 |
| `03-projects.css` | 124-207 | `13-tempo.css` | 1704-1785 |
| `04-value-controls.css` | 208-349 | `14-clip.css` | 1786-1844 |
| `05-layers.css` | 350-550 | `15-notices.css` | 1845-1928 |
| `06-presets.css` | 551-615 | `16-keyframes.css` | 1929-1993 |
| `07-effects.css` | 616-1119 | `17-lfo-curve.css` | 1994-2024 |
| `08-export.css` | 1120-1235 | `18-canvas-editors.css` | 2025-2129 |
| `09-stage.css` | 1236-1428 | `19-keyframe-lanes.css` | 2130-2214 |
| `10-transport.css` | 1429-1602 | | |

Antes de cortar, ajustar cada límite al final de su regla: los números salen de los comentarios de sección.

**Paso 2, opcional:** agrupar reglas lejanas (cabecera del efecto en 1403, renombrar capa en 1879) y pasar a variables los colores repetidos (`#221c33` ×10, `#3a3a48` ×8, `#f5c542` ×6; `#8b5cf6` ya es `--accent`). Aquí sí cambia el orden, y **ningún test actual lo protege**: harían falta capturas de la interfaz.

---

## 6. Coste de crecer

### 6.1 Añadir un efecto

**Un filtro normal es barato y está bien resuelto:** un objeto en `src/effects/defs/`, y panel, presets, dado, keyframes y migración funcionan solos. Solo hay que añadir su imagen de referencia.

**Se encarece cuando el efecto no es un filtro puro.** Cada `kind` nuevo toca `EffectDef`, `animate`, `LayerView`, la limpieza de `syncLayers` y, si guarda pasado, `echoPreRoll` (que ya nombra `duplicate` a mano en `VisualEngine.ts:1137`). El exportador además espera cada recurso con una llamada escrita a mano (`exporter.ts:548-561`).

**Mejora previa (0,4 h):**

```ts
interface NodePass {
  sync(view, node, ctx): void
  draw(view, values, ctx): void
  preRollSeconds?(fx): number
  ready?(): Promise<void>
  dispose(view): void
}
```

Con eso, eco, estela, partículas y secuencia comparten un contrato, y el motor deja de conocer efectos concretos.

### 6.2 Añadir un tipo de capa

Sitios que hoy se tocan a mano:

| Zona | Qué hay que añadir |
|---|---|
| `tree.ts` | Estado, `mediaType` y campo en `Layer` |
| `useStore.ts` | Alta, 6-7 acciones, `withRegistryDefaults`, `ParamTarget`, `patchTarget`, `moveNodeKeys`, `copyNodeKeys` |
| `migrations.ts` | Normalizador y versión |
| `levels.ts` | Dueño de la señal |
| `VisualEngine.ts` | `LayerView`, `createView`, rama en `syncLevel` y un `drop*` en **todas las demás**, rama en `animate`, contenido en 2780 y 3572, limpieza en 660-680 |
| `EffectsPanel.tsx`, `LayersPanel.tsx`, `KeyframeLanes.tsx`, `keyClipboard.ts` | Sección, icono y etiquetas |
| **Olvidados hasta hoy** | `warmSignals` (ARQ-4) y dueños vivos (ARQ-3) |

**Propuesta (ARQ-12):** `LAYER_TYPES: Record<MediaType, LayerTypeDef>` con mandos, prefijo de señal, etiqueta, icono, valores iniciales y normalizador, más un `LayerContent` por tipo en el motor. Al ser `Record`, TypeScript avisa si falta un tipo.

### 6.3 Emisor de partículas

- **Encaje:** `kind: 'emitter'` sobre `NodePass`; no cabe en `filter`, porque necesita dibujar objetos.
- **Decisión clave: que no dependa del pasado.** Cada partícula se calcula con `semilla + índice + (songTime − nacimiento)`. Así el cabezal, la preview y el export coinciden sin precalentar.
- **Límite:** si la música cambia la **cantidad emitida**, los nacimientos dependen de la historia. Hay que precalcular la integral, como hace `timeMap.ts`. Para empezar: emisión fija y audio sobre tamaño, velocidad visual, opacidad y dispersión.
- **Dibujo:** probar primero `ParticleContainer` de PixiJS con filtros, máscara y export a escala 2.
- **Previo:** ARQ-5 y `NodePass`.
- **Estimación:** 0,8 h la primera versión, con test de determinismo e imágenes de referencia.

### 6.4 Efecto de secuencia de imágenes

- **El problema es guardar los archivos, no dibujarlos.** Hoy hay un blob por capa (`layerKey`, `persist.ts:194`) y ningún efecto tiene archivos propios. Los SVG de las Bolas van como texto JSON; con fotos, eso inflaría el documento y el historial.
- **Guardado:** mando con una lista de ids de recurso y una clave **nueva** por recurso en IndexedDB. Es un añadido: no cambia ninguna clave existente.
- **Ciclo de vida que hay que cubrir:** duplicar, pegar, borrar con deshacer, duplicar proyecto, `.arproj` y presets. `cloneNode` solo informa de capas copiadas, no de efectos.
- **Dibujo:** fotograma = función de `songTime`, con límite de texturas en memoria y espera antes de exportar.
- **Decisión pendiente de Hugo:** qué hace un preset con una secuencia dentro, si lleva las imágenes o las pide. Recomendación: pedirlas.
- **Estimación:** 1,2 h; más de la mitad es persistencia y sus tests.

---

## 7. Qué criticaría un revisor sénior

1. **Preview y export no comparten todo el estado.** Es la promesa central del producto, y ARQ-1, 2 y 5 la rompen por caminos distintos.
2. **La clase central no se puede probar.** Los unitarios cubren lo fácil; los defectos están en lo que no cubren.
3. **El motor lee el store desde muchos métodos.** Debería recibir el fotograma como dato.
4. **Las reglas viven en comentarios, no en tipos.** Son buenos, pero dos ya mienten y han escondido un fallo.
5. **Demasiado comentario narrativo.** El *por qué* es valioso; la historia de cada decisión va mejor en git o en `docs/`.
6. **Dos idiomas en la misma función** (`esperado`, `drift`, `señales`, `steps`).
7. **Sin CI** y con una cadena e2e que se para en el primer fallo.
8. **Lo que elogiaría:** contrato de efectos, migraciones, semillas estables, módulos puros y pruebas de shaders por hash.

---

## 8. Aparte: código en inglés e interfaz en/es

Trabajo independiente de los hallazgos. No suma en el recuento.

### 8.1 Volumen medido

Conteo automático y aproximado: los identificadores se detectan con una lista de palabras, así que son un **mínimo**; los textos incluyen algún falso positivo.

| Zona | Archivos | Identificadores en español | Textos en español | Comentarios en español |
|---|---|---|---|---|
| `src/engine` | 44 | ≥ 252 | ~113 | 17 bloques |
| `src/ui` | 35 | ≥ 159 | ~318 + 206 en JSX | 32 bloques |
| `src/store` | 15 | ≥ 74 | ~39 | 1 bloque |
| `src/effects` | 13 | ≥ 14 | ~328 | — |
| `shapes`, `text`, `gradient`, `fonts` | 10 | ≥ 51 | ~104 | — |
| Unitarios de `src` | 35 | ≥ 94 | ~579 | 37 bloques |
| `tests/e2e` | 61 | ≥ 385 | ~963 | ~1.800 líneas |

La interfaz ronda **1.000-1.100 textos**. La mayoría de los comentarios de `src` ya está en inglés.

### 8.2 Diccionario propio, sin librería

- `src/i18n/en.ts` es la fuente; `es.ts` se declara `Record<keyof typeof en, string>`. **Si falta una traducción, no compila.**
- `t(key, vars?)` y `useLocale()`. El idioma es una preferencia del equipo, con clave propia en `localStorage`; no va en el documento.
- **Efectos:** no poner textos en cada definición. Derivar la clave de los ids estables: `effect.blur.label`, `effect.blur.param.amount`. Los mandos repetidos caen a `param.amount`.
- **Categorías:** hoy el texto visible («Luz y sombra») es también el identificador (`effects/types.ts:28`). Pasar a ids (`light`, `blur`) y traducir al pintar. No se guardan en proyectos.
- **Errores:** motor y workers deben lanzar códigos, no frases. Hay unos 40 sitios entre `throw` y `audioError`.
- **Textos dentro del lienzo:** el aviso de cámara (`VisualEngine.ts:3668`) se dibuja en la textura; hay que redibujarlo al cambiar de idioma.
- Revisar también `aria-label`, `title`, `lang` en `index.html`, números con coma y el paquete distribuible.

### 8.3 Lo que no puede cambiar

- `type` de efectos y `key` de mandos. **Ya están en inglés.**
- Campos del documento: `mediaType`, `kind`, `maskMode`, `pingPong`, `span`, `stem`, ondas y easings.
- Ids generados: `fx`, `ly`, `lfo` más número. El id del efecto es además la **semilla** del azar.
- `ARPROJ1`, `DOC_VERSION`, claves `audioreactive:*`, nombres y claves de IndexedDB, y la caché de stems.
- La ruta `public/modelos/`: no se guarda en el proyecto, pero la usan el paquete y el servidor. Renombrarla es un cambio aparte.
- **Los nombres de capa sí se guardan.** «Capa 1» se queda como está en proyectos antiguos; las nuevas nacen como «Layer 1». `siguienteNombre` numera por prefijo, así que las dos series conviven.

**Red de seguridad previa:** un test que congele la lista de `type` y `key`, y un proyecto real de ejemplo cuyo JSON guardado sea idéntico antes y después.

### 8.4 Orden y estimación

| Paso | Trabajo | Riesgo | Horas |
|---|---|---|---|
| 1 | Test de claves congeladas y `data-testid` (ARQ-22) | Bajo | 0,2 |
| 2 | `i18n/`, selector de idioma y categorías con id | Bajo | 0,2 |
| 3 | Textos de efectos, formas, texto y degradado | Bajo | 0,3 |
| 4 | Textos de `src/ui` y `App.tsx` | Medio | 0,5 |
| 5 | Errores por código en motor, store y workers | Medio | 0,3 |
| 6 | Identificadores y archivos de `src` con renombrado del compilador | Medio | 0,6 |
| 7 | Tests: identificadores, nombres de archivo, comentarios y `package.json` | Medio | 0,8 |
| **Total** | | | **~2,9 h** |

- **Cuándo:** pasos 1-2 antes de dividir. Paso 6 **a la vez** que cada extracción, para tocar cada archivo una sola vez. Pasos 3-5 después.
- Hacer el renombrado del compilador por símbolo, nunca con buscar y reemplazar: `error`, `color` o `final` existen en los dos idiomas.
- Hugo debería revisar los ~330 textos de efectos: son vocabulario del producto, no traducción literal.

---

## 9. Orden recomendado

| Fase | Contenido | Horas |
|---|---|---|
| 1 | ARQ-20 (contexto perezoso y test del store) y ARQ-1 a 7 | 1,5 |
| 2 | ARQ-21, ARQ-22, CI y test de claves congeladas | 0,9 |
| 3 | `App.css` paso 1, `useStore` pasos 1-5, motor pasos 1-4 | 1 |
| 4 | Motor pasos 5-9 y ARQ-16 | 0,9 |
| 5 | ARQ-12, 13, 14, 15, 17, 18 y panel (ARQ-11) | 2,3 |
| 6 | `NodePass`, partículas y secuencia de imágenes | 2,4 |
| Aparte | Inglés e i18n | 2,9 |

Si hay poco tiempo antes de la entrega del TFG: **fases 1 y 2, y parar ahí.** El resto mejora el mantenimiento, no lo que ve quien usa la herramienta.

## 10. Límites de esta auditoría

- No se ha abierto la aplicación, ni medido rendimiento, ni ejecutado los e2e.
- `VisualEngine.ts` se ha leído entero, y `useStore.ts` casi entero (salvo la lista de tipos de sus acciones). Del resto se han leído fragmentos, con búsquedas y análisis automático.
- La lista de código muerto sale de una búsqueda por nombre: confirmar cada caso antes de borrar.
- Durante la auditoría apareció `scripts/bench.mjs` sin seguimiento en git. No es de esta revisión.

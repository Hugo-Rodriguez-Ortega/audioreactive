# Auditoría 10 · Render y rendimiento de GPU

Fecha: 2026-12-27 · Commit auditado: `2dd89af` · PixiJS 8.19.0, pixi-filters 6.1.5, WebGL2.

Método: lectura del código del motor, de los efectos y de PixiJS en `node_modules`. No se ha ejecutado nada (había bancos de pruebas en paralelo), así que **ninguna cifra de este informe es una medida**: las de píxeles, pases y memoria son cálculos, y las ganancias son estimaciones. «Comprobado leyendo» significa que la cadena de código se ha seguido entera; el síntoma exacto en pantalla queda por reproducir. Las rutas `pixi:` cuelgan de `node_modules/pixi.js/lib/` y `VE` es `src/engine/VisualEngine.ts`.

## Resumen

| ID | Hallazgo | Severidad | Esfuerzo | Confianza |
|---|---|---|---|---|
| REN-1 | Cambiar de formato con una máscara puesta deja el filtro de recorte destruido y puede parar el lienzo | crítica | 1-2 h | comprobado leyendo |
| REN-2 | La calidad de previsualización no abarata ni los filtros ni las texturas intermedias | alta | 4-6 h | comprobado leyendo |
| REN-3 | Se redibuja todo a la frecuencia de la pantalla aunque no cambie nada | alta | 6-10 h | comprobado leyendo |
| REN-4 | Los filtros en valor neutro pagan todos sus pases | alta | 3-5 h | comprobado leyendo |
| REN-5 | Una capa pequeña con un filtro cuesta la mesa entera | alta | 6-10 h | comprobado leyendo |
| REN-6 | Los ajustes de color seguidos no se fusionan | alta | 8-12 h | comprobado leyendo |
| REN-7 | Las capas estáticas repiten su cadena en cada fotograma | alta | 10-16 h | comprobado leyendo |
| REN-8 | El recorte se queda con la textura de la máscara anterior | alta | 1 h | comprobado leyendo |
| REN-9 | Una excepción dentro de `step` detiene el bucle para siempre | alta | 1-2 h | comprobado leyendo |
| REN-10 | Texturas de filtro en potencias de dos, que nunca se liberan | media | 3-5 h | comprobado leyendo |
| REN-11 | «Resplandor» lee la textura unas 520 veces por píxel | media | 3-5 h | comprobado leyendo |
| REN-12 | El anillo de retardo se rehace cada vez que cambia el número de pasos | media | 1-2 h | comprobado leyendo |
| REN-13 | Los vídeos ocultos se siguen decodificando y subiendo | media | 2 h | comprobado leyendo |
| REN-14 | Una capa con opacidad 0 paga toda su cadena | media | 1-2 h | comprobado leyendo |
| REN-15 | El supermuestreo del export no llega a los filtros ni al eco | media | 2-3 h | comprobado leyendo |
| REN-16 | Las imágenes suben a tamaño original y sin mipmaps | media | 3-5 h | comprobado leyendo / coste a medir |
| REN-17 | El pivote de los grupos se queda en el centro del formato anterior | media | 0,5 h | comprobado leyendo |
| REN-18 | Las cifras de coste del ROADMAP no parecen de una GPU real | media | 1-2 h | hipótesis a medir |
| REN-19 | Basura por fotograma en `animate` | baja | 3-4 h | comprobado leyendo / coste a medir |
| REN-20 | El eco recompone la capa entera en cada captura | baja | 2-4 h | comprobado leyendo |
| REN-21 | El marco de selección mide el DOM en cada fotograma | baja | 1 h | comprobado leyendo / coste a medir |
| REN-22 | MSAA y `preserveDrawingBuffer` siempre activos | baja | 1-2 h | hipótesis a medir |

Recuento: 1 crítica, 8 altas, 9 medias, 4 bajas.

**Orden recomendado:** REN-1, REN-8, REN-9 y REN-17 (fallos, medio día). Después REN-18, para tener una referencia fiable. Luego REN-2, REN-4 y REN-14, que dan la mayor ganancia por hora. REN-3, REN-5, REN-6 y REN-7 al final, porque son cambios de motor.

## Presupuesto: por qué 20 capas no caben hoy

Un filtro no es un pase: la capa se dibuja primero en una textura y luego cada filtro la recorre. Una capa con N filtros de un pase cuesta **N + 1 recorridos de la mesa**. Los filtros se ejecutan a resolución 1 (ver REN-2), es decir, a 2,07 Mpx en 1080p.

| Escena | Recorridos | Píxeles por fotograma | Tráfico a 60 fps |
|---|---|---|---|
| 5 capas × 3 filtros, 1080p | 20 | 41 Mpx | ~20 GB/s |
| 20 capas × 3 filtros, 1080p | 80 | 166 Mpx | ~80 GB/s |
| 20 capas × 3 filtros, 4K | 80 | 664 Mpx | ~320 GB/s |

El tráfico supone una lectura y una escritura de 4 bytes por píxel, sin compresión ni caché. Un M1 dispone de unos 68 GB/s de memoria y un M2 de unos 100 GB/s, compartidos con la CPU y el decodificador de vídeo. La compresión de la GPU reduce la cifra real, pero los desenfoques leen mucho más de una vez por píxel. Conclusión: 20 capas filtradas a 1080p están en el límite, y a 4K hace falta bajar la resolución interna o eliminar pases.

Pases reales de los filtros compuestos, además del dibujo inicial:

| Efecto | Pases | Origen |
|---|---|---|
| Difuminar | 8 (4 horizontales y 4 verticales) | `BlurFilter` con su calidad por defecto, 4 |
| Bloom | 6 (extracción, 4 de Kawase y mezcla) | `AdvancedBloomFilter.apply`, calidad 4 |
| Sombra paralela | 5 (sombra, 3 de Kawase y base) | `DropShadowFilter.apply`, calidad 3 |
| Desenfoque rápido | 3 | `KawaseBlurFilter`, calidad 3 |
| Resto | 1 | |

## Hallazgos

### REN-1 · Cambiar de formato con una máscara puesta deja el recorte roto

- **Dónde:** `VE:1252-1255` (`refreshTrails`), `VE:856-870` (`ensureOffscreen`), `VE:2879-2902` (`resize`); `src/engine/PixiCanvas.tsx:412-421`; `src/store/useStore.ts:1229-1243`.
- **Qué pasa:** `setFormat` solo cambia `format`. `PixiCanvas` reacciona llamando a `resize()`, y no a `syncLayers()`, porque la huella de estructura solo mira las capas. `resize()` llega a `ensureOffscreen`, que destruye la textura de la capa y su `MatteFilter`. Nadie vuelve a enlazar `view.present`: su `texture` apunta a la textura destruida y su `filters` al filtro destruido. `Shader.destroy` pone `groups = null` y `FilterSystem._setupBindGroupsAndRender` escribe en `filter.groups[0]`, lo que lanza un `TypeError`. Por REN-9, esa excepción detiene el lienzo hasta recargar.
- **Precedente:** el comentario de `useExportResolution` (`VE:2944-2947`) describe este mismo problema para el export, y allí sí se llama antes a `syncLayers`. Falta hacerlo al cambiar de formato.
- **Cómo reproducirlo:** dos capas, la de arriba como máscara de la de abajo; cambiar de 16:9 a 1:1. Mirar la consola y si el lienzo sigue animando. Ningún e2e combina máscara y cambio de formato.
- **Severidad:** crítica. **Esfuerzo:** 1-2 h con su e2e. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** desaparece una parada total del editor con una acción corriente.
- **Arreglo:** en `resize()`, llamar a `syncLayers(useStore.getState().layers)` cuando haya cambiado el formato, antes de `refreshTrails()`. Resuelve también REN-17.

### REN-2 · La calidad de previsualización no abarata los filtros

- **Dónde:** `VE:2866-2887` (solo cambia la resolución del renderer); `VE:861-865`, `957-962`, `1000`, `1019`, `1577-1581`, `2592` (texturas intermedias); `pixi:filters/Filter.mjs` (`defaultOptions.resolution: 1`); `pixi:filters/FilterSystem.mjs` (`_calculateFilterBounds`).
- **Qué pasa:** PixiJS calcula la resolución de una cadena como el mínimo de `filter.resolution`, que vale **1** salvo que se pida `'inherit'`. El motor solo lo pide en el filtro de las capas de degradado (`VE:1625`). Por tanto, un filtro trabaja siempre a tamaño de formato × 1, elija lo que elija el usuario. Estelas, máscaras, eco, degradado y profundidad usan `exportScale`, que en la vista previa vale 1, o la resolución por defecto, que también es 1.

| Calidad (pantalla Retina, 1080p) | Lienzo final | Cada pase de filtro |
|---|---|---|
| Nativa | 3840×2160 | 1920×1080 |
| Media (rápida) | 1920×1080 | 1920×1080 |
| Baja (muy rápida) | 960×540 | **1920×1080** |

- **Consecuencias:** «Baja (muy rápida)» solo abarata la composición final, justo lo que menos pesa en una cadena larga. Los comentarios de `VE:529-536` y de `src/ui/PreviewQuality.tsx` («3840×2160 per pass») no describen lo que ocurre. Además, en Retina una capa con filtros se ve a la mitad de nitidez que una sin ellos.
- **Cómo medirlo:** escena de 10 capas × 3 filtros, comparar los ms por fotograma en Nativa, Media y Baja. Si el hallazgo es correcto, la parte de filtros no baja. También puede verse el tamaño de las texturas con Spector.js.
- **Severidad:** alta. **Esfuerzo:** 4-6 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** ×4 menos píxeles de filtro en «Baja» y hasta ×4 en las texturas intermedias.
- **Arreglo:** una sola resolución interna, `exporting ? exportScale : Math.min(1, previewResolution)`, asignada a cada filtro al crearlo y al cambiar de calidad, y usada por todas las `RenderTexture`. No conviene poner `'inherit'` sin más: en Nativa sobre Retina multiplicaría por cuatro el coste actual.
- **A vigilar:** los efectos que miden en píxeles. Los shaders propios usan `uInputSize`, que va en unidades lógicas, y deberían aguantar. Los de `pixi-filters` hay que comprobarlos uno a uno. Con export a escala 1 la resolución sigue siendo 1, así que los fotogramas de referencia no deberían cambiar.

### REN-3 · Se redibuja todo aunque no cambie nada

- **Dónde:** `VE:573-595` (sin `maxFPS`), `VE:1935-2018` (`step`), y el `render` que `Application` añade al mismo reloj.
- **Qué pasa:** el reloj está siempre en marcha. En pausa, sin tocar nada, se recalculan los mandos, se redibujan máscaras y mapas de profundidad y se ejecutan todos los pases, 60 veces por segundo, o 120 en una pantalla ProMotion. El propio comentario de `step` lo da por bueno para que un deslizador responda al instante, pero eso solo exige dibujar cuando algo cambia.
- **Por qué importa:** el MacBook Air no tiene ventilador. Mantener la GPU ocupada en pausa gasta batería y calienta el equipo antes de darle a reproducir.
- **Cómo medirlo:** proyecto en pausa 60 s; mirar la GPU en el Monitor de Actividad o en `powermetrics`.
- **Severidad:** alta. **Esfuerzo:** 6-10 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** GPU casi a cero en pausa. No mejora los fps mientras se reproduce, salvo por la temperatura; en ProMotion, limitar a 60 reduce el trabajo a la mitad.
- **Arreglo:** primero, `app.ticker.maxFPS = 60`, que es una línea. Después, una marca «hay algo que dibujar» que activen los cambios del store, la carga de medios y fuentes, el fin de una búsqueda de vídeo, un mapa de profundidad nuevo, el scrub y el cambio de tamaño. En reproducción, en directo o con el círculo inicial visible, siempre activa. Riesgo: olvidar una fuente de cambios y dejar la imagen vieja; conviene un e2e por fuente.

### REN-4 · Los filtros en valor neutro pagan todos sus pases

- **Dónde:** `VE:1909` (la cadena incluye todo efecto activado), `VE:2717-2725`; `src/effects/defs/distort.ts:25-34` («Difuminar» nace con fuerza 0).
- **Qué pasa:** nadie apaga un filtro cuyo valor no hace nada. «Difuminar» a 0 sigue ejecutando pases: con las dos fuerzas a cero, `BlurFilter.apply` cae en su última rama y ejecuta los 4 horizontales. Es el caso habitual en este programa, donde un mando parte de 0 y sube con el bombo: el coste se paga también entre golpes.
- **Cómo medirlo:** 10 capas con «Difuminar» a 0, comparar con el efecto desactivado.
- **Severidad:** alta. **Esfuerzo:** 3-5 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** todos los pases de los efectos en reposo. Si la cadena entera está en neutro, PixiJS se salta también la textura intermedia (`filters.every(!enabled)`).
- **Arreglo:** un `isNeutral?(values)` opcional en `FilterEffectDef`, y `filter.enabled = !def.isNeutral?.(values)` en `animate`. No obliga a rehacer la cadena.
- **A vigilar:** el ROADMAP ya midió que un filtro neutro altera el redondeo a 8 bits, y sin filtro el borde de las formas gana antialias. Al cruzar el neutro podría notarse un cambio mínimo: revisar el golden. No aplicarlo a los filtros con historia (`DelayRingFilter`).

### REN-5 · Una capa pequeña con un filtro cuesta la mesa entera

- **Dónde:** `VE:169` (`FILTER_AREA`), `VE:1911`, `VE:1915`.
- **Qué pasa:** el área de filtro es un rectángulo enorme que PixiJS recorta al lienzo. Evita que un desenfoque se corte en el borde de la foto, pero hace que un logo de 200×200 px con «Brillo» procese 2,07 Mpx en vez de 0,04.
- **Cómo medirlo:** 20 formas pequeñas con un ajuste de color, con y sin `filterArea`.
- **Severidad:** alta. **Esfuerzo:** 6-10 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** proporcional al área vacía: hasta ×50 en el ejemplo, nula en una foto a sangre.
- **Arreglo:** que cada efecto declare su alcance: `0` si solo toca el color del píxel, un margen en px si se derrama, o `'mesa'` si trabaja con el lienzo entero (Caleidoscopio, Duplicar, Bolas, Simetría, Giro 3D). Si ningún efecto de la cadena pide `'mesa'`, el área es la caja del contenido más el margen. Empezar solo por los de color, que no se derraman.
- **A vigilar:** `uOutputTexture` es la mesa solo en el último filtro de la cadena; en los intermedios es la textura temporal. Hoy coinciden porque el área es la mesa completa. Con áreas recortadas, `uvToCanvas` y `canvasToUv` (`src/engine/shader.ts`) darían coordenadas erróneas en mitad de la cadena.

### REN-6 · Los ajustes de color seguidos no se fusionan

- **Dónde:** `src/effects/defs/color.ts:14-41`; el resto de efectos de color en el mismo fichero y en `pattern.ts` (Posterizar, Viñeta).
- **Qué pasa:** «Brillo», «Contraste» y «Saturación» crean cada uno un `AdjustmentFilter`, cuando ese filtro ya resuelve los tres en un pase. En general, una docena de efectos dependen solo del color del propio píxel y podrían encadenarse en un único shader. El ROADMAP lo tiene como pendiente (bloque G, 15); aquí se concreta por dónde empezar.
- **Cómo medirlo:** capa con los tres efectos frente a un solo `AdjustmentFilter` equivalente.
- **Severidad:** alta. **Esfuerzo:** 8-12 h (2-3 h solo la primera fase). **Confianza:** comprobado leyendo.
- **Ganancia esperada:** de 4 recorridos a 2 en una cadena brillo + contraste + saturación.
- **Arreglo por fases:** (1) unir tramos contiguos de esos tres efectos, que son transformaciones afines del color, en una matriz compuesta en el orden de la cadena. (2) Un generador que concatene los fragmentos `vec4 fx(vec4 c)` de los efectos puntuales contiguos y cachee el programa por secuencia de tipos.
- **A vigilar:** hoy cada pase recorta a 0..1 y cuantiza a 8 bits. Al fusionar hay que mantener el recorte entre pasos o aceptar diferencias en zonas quemadas. La fase 2 compila al reordenar la cadena, con un posible tirón.

### REN-7 · Las capas estáticas repiten su cadena en cada fotograma

- **Dónde:** `VE:2666-2853` (`animate`). No hay ningún uso de `cacheAsTexture` en `src/`.
- **Qué pasa:** formas, textos y degradados evitan rehacer su contenido con una firma, pero la cadena de filtros se ejecuta siempre. Una foto de fondo desenfocada, sin modulación, paga sus 9 recorridos en cada fotograma. Es el otro pendiente del bloque G.
- **Cómo medirlo:** contar en proyectos reales cuántas capas tienen todo quieto; esa proporción es el techo de la mejora.
- **Severidad:** alta. **Esfuerzo:** 10-16 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** una capa quieta pasa de N + 1 recorridos a dibujar un sprite.
- **Arreglo:** firma por nodo con los valores ya modulados de todos sus mandos, el tamaño y la resolución. Si coincide con la del fotograma anterior, se enseña la textura guardada; la opacidad y la fusión quedan fuera, en la superficie. Excluir vídeo, cámara, estela, eco, retardo y los efectos animados con `songTime` o `time`, que deben declararlo en su definición. Un grupo solo es estático si lo son todos sus hijos.
- **A vigilar:** una textura por capa quieta. A 4K son unos 33 MB cada una, así que hace falta un tope de memoria, y conviene guardar solo tras varios fotogramas iguales.

### REN-8 · El recorte se queda con la textura de la máscara anterior

- **Dónde:** `VE:880-904` (`ensureMatte`), `VE:872-877` (`dropOffscreen`).
- **Qué pasa:** el `MatteFilter` recibe la textura de la máscara al construirse. Si ya existe, `ensureMatte` solo actualiza `luma` e `invert`. Si la capa recortada pasa directamente de una máscara a otra, sigue leyendo la primera.
- **Cómo reproducirlo:** pila [máscara A, máscara B, capa C]; C se recorta con B. (a) Intercambiar A y B: C debería usar A, pero sigue usando B, sin ningún aviso. (b) Borrar B: la textura que lee C se destruye, `BindGroup.onResourceChange` destruye el grupo de recursos y el siguiente dibujo falla, con parada del lienzo por REN-9.
- **Severidad:** alta. **Esfuerzo:** 1 h con test. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** corrección.
- **Arreglo:** guardar en la vista qué `source` usa el recorte y reconstruir el filtro si cambia. `dropOffscreen` debería soltar también `matte`.

### REN-9 · Una excepción en `step` detiene el bucle para siempre

- **Dónde:** `VE:1926`; `pixi:ticker/Ticker.mjs` (`_tick`).
- **Qué pasa:** `_tick` ejecuta los oyentes y solo después pide el siguiente `requestAnimationFrame`. Si `step` o el render lanzan una excepción, no se pide más. El lienzo se queda en el último fotograma, sin aviso, y arreglar la causa no lo reanima: hay que recargar.
- **Cómo reproducirlo:** lanzar un error una sola vez desde el `apply` de un efecto en desarrollo.
- **Severidad:** alta, porque convierte cualquier fallo puntual en una parada total. **Esfuerzo:** 1-2 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** el editor sobrevive a un efecto defectuoso.
- **Arreglo:** `try/catch` alrededor del `apply` de cada efecto (se desactiva y se avisa una vez) y otro en `update`. El render de PixiJS va en su propio oyente, así que también hay que protegerlo. En el export, por el contrario, la excepción debe seguir subiendo para que el fichero no salga mal en silencio.

### REN-10 · Texturas de filtro en potencias de dos, que nunca se liberan

- **Dónde:** `pixi:rendering/renderers/shared/texture/TexturePool.mjs` (`nextPow2`, `autoGarbageCollect: false`); `src/engine/delayRing.ts` (`capturar`). `TexturePool.clear` no se llama en `src/`.
- **Qué pasa:** cada textura temporal se redondea a la potencia de dos superior, y el margen del desenfoque (el doble de la fuerza, por cada lado) puede hacerla saltar de escalón.

| Formato | Textura | Memoria | Frente a lo necesario |
|---|---|---|---|
| 1920×1080 | 2048×2048 | 16,8 MB | ×2 |
| 1080×1080 | 2048×2048 | 16,8 MB | ×3,6 |
| 1920×1080, Difuminar > 32 | 4096×2048 | 33,6 MB | ×4 |
| 3840×2160 | 4096×4096 | 67 MB | ×2 |
| 3840×2160, Difuminar > 64 | 8192×4096 | 134 MB | ×4 |

  Un desenfoque modulado que cruza ese umbral reserva texturas nuevas en mitad de la canción. Las que dejan de usarse se quedan: tras trabajar en 4K y volver a 1080p, las grandes siguen en memoria.
- **El anillo de retardo hereda el tamaño:** copia `fuente.width/height`, que ya son potencias de dos. A 4K son 67 MB por ranura, no los 33 MB que dicen el comentario y el ROADMAP: con 11 ranuras, unos 740 MB por efecto.
- **Cómo medirlo:** memoria de GPU en el administrador de tareas de Chrome antes y después de pasar por 4K.
- **Severidad:** media (alta a 4K). **Esfuerzo:** 3-5 h. **Confianza:** comprobado leyendo; el tirón al reservar es hipótesis.
- **Ganancia esperada:** cientos de MB a 4K.
- **Arreglo:** vaciar el pool al cambiar de formato y al terminar un export, siempre fuera del render. Limitar o cuantizar el margen del desenfoque. En el anillo, guardar solo el recorte útil y ajustar la coordenada de lectura.

### REN-11 · «Resplandor» lee la textura unas 520 veces por píxel

- **Dónde:** `src/effects/defs/style.ts:430` (`distance: 20, quality: 0.2`); `node_modules/pixi-filters/lib/glow/glow2.mjs`.
- **Qué pasa:** el shader recorre ángulos de 0,25 rad (26 vueltas) por 20 distancias. A 1080p son unos 1.080 millones de lecturas por fotograma; a 4K, 4.300 millones. Es, con diferencia, el efecto de un pase más caro.
- **Otros caros por diseño:** «Duplicar» 6×6 (hasta 36 lecturas), profundidad con «borde» subido (16 más por muestra del mapa) y Desenfoque por profundidad (16). Son razonables.
- **Cómo medirlo:** botón ⏱ sobre una capa con solo ese efecto.
- **Severidad:** media. **Esfuerzo:** 3-5 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** de ~520 lecturas a unas 20-30.
- **Arreglo:** rehacerlo como alfa desenfocado con Kawase, teñido y compuesto, igual que la sombra. Cambia algo el aspecto: necesita el visto bueno de Hugo, o convivir como efecto nuevo.

### REN-12 · El anillo de retardo se rehace al cambiar el número de pasos

- **Dónde:** `src/engine/delayRing.ts` (`capturar`, condición `this.anillo.length !== quiere`); `src/effects/defs/pattern.ts:264`; `src/effects/defs/timeDisplace.ts:130-144`.
- **Qué pasa:** «Columnas», «Filas» y los pasos del desplazamiento de tiempo se pueden modular. Cada cambio de número entero destruye y vuelve a crear todas las texturas del anillo, y además borra el pasado: el retardo se vacía y las copias enseñan el presente. El eco ya lo resuelve creciendo sin encoger (`VE:983-989`).
- **Cómo reproducirlo:** «Duplicar» con retardo 0,2 s y «Columnas» modulado por un LFO.
- **Severidad:** media. **Esfuerzo:** 1-2 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** sin reservas de GPU durante la reproducción y con un retardo que no parpadea.
- **Arreglo:** `length < quiere` y añadir solo las ranuras que falten. Cuidado al insertar: el orden circular debe conservarse, o reservar desde el principio las del máximo alcanzable por la modulación.

### REN-13 · Los vídeos ocultos se siguen decodificando y subiendo

- **Dónde:** `VE:2031-2135` y `VE:2147-2178` (recorren todas las vistas sin mirar la visibilidad); `pixi:.../sources/VideoSource.mjs` (`_videoFrameRequestCallback`); `pixi:.../gl/texture/GlTextureSystem.mjs` (`onSourceUpdate`).
- **Qué pasa:** un vídeo con el ojo apagado, o fuera de su tramo, sigue reproduciéndose. Cada fotograma decodificado dispara `update()`, y PixiJS lo sube a la GPU en ese momento, se dibuje o no. En el export, `seekVideos` también busca y espera a los ocultos.
- **Cómo medirlo:** 4 vídeos 4K, 3 de ellos ocultos; comparar con borrarlos. Es el montaje normal de un videoclip con tramos.
- **Severidad:** media. **Esfuerzo:** 2 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** el coste entero de decodificar y subir cada vídeo oculto; exports más cortos con tramos.
- **Arreglo:** pausar los no visibles (contando la visibilidad de sus grupos) y recolocarlos al volver. Para que un corte no parpadee, preparar el vídeo unas décimas antes de su tramo.

### REN-14 · Una capa con opacidad 0 paga toda su cadena

- **Dónde:** `VE:2688-2690`; `pixi:.../collectRenderablesMixin.mjs` (solo descarta por visibilidad, no por alfa).
- **Qué pasa:** la opacidad se puede modular, así que una capa que aparece con el bombo pasa buena parte del tiempo a 0 y sigue ejecutando todos sus pases.
- **Cómo medirlo:** 10 capas con 3 filtros a opacidad 0 frente a ocultas con el ojo.
- **Severidad:** media. **Esfuerzo:** 1-2 h. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** el coste completo de cada capa invisible.
- **Arreglo:** `surface.renderable = alpha > 0`. No usar `visible`, porque `render()` descarta los contenedores invisibles (hay un aviso en `VE:754`). La superficie de una máscara no debe tocarse, y los efectos con historia (retardo) necesitan seguir capturando.

### REN-15 · El supermuestreo del export no llega a los filtros ni al eco

- **Dónde:** `pixi:filters/Filter.mjs` (resolución 1); `VE:1000` y `VE:1019` (texturas del eco sin `resolution`); `src/engine/exporter.ts:522-560`.
- **Qué pasa:** con escala 2 o 3, las capas sin filtros se dibujan grandes y se reducen. Las capas con filtros se procesan a escala 1, se amplían y se vuelven a reducir: no ganan nitidez ni antialias. Las copias del eco quedan igual, y pueden verse más blandas que la capa original.
- **Cómo comprobarlo:** PNG a ×1 y ×2 de una forma girada con un «Brillo» casi neutro; los bordes deberían salir prácticamente iguales.
- **Severidad:** media. **Esfuerzo:** 2-3 h, dentro de REN-2. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** calidad real del supermuestreo. No es una mejora de velocidad: el export a ×2 será más lento.
- **Arreglo:** la resolución interna única de REN-2, aplicada también al eco.

### REN-16 · Las imágenes suben a tamaño original y sin mipmaps

- **Dónde:** `VE:3759-3767` (`loadTextureFromUrl`).
- **Qué pasa:** una foto de 6000×4000 ocupa 96 MB de GPU aunque se vea a 1920 px, y no se comprueba `maxTextureSize`. Sin mipmaps, reducirla mucho produce parpadeo en los detalles finos cuando la capa se mueve.
- **Cómo medirlo:** 20 fotos de cámara en un proyecto; memoria de GPU y movimiento con escala 0,2.
- **Severidad:** media. **Esfuerzo:** 3-5 h. **Confianza:** comprobado leyendo; el impacto en fps es hipótesis.
- **Ganancia esperada:** unas ×3 menos memoria por foto de cámara.
- **Arreglo:** crear una copia de trabajo con `createImageBitmap` limitada al doble del lado mayor de la mesa y conservar el original en IndexedDB. Activar mipmaps siguiendo las notas de `glyphAtlas.ts` sobre el muestreador. El límite debe tener en cuenta la escala de la capa, o una foto muy ampliada se vería borrosa.

### REN-17 · El pivote de los grupos no sigue al formato

- **Dónde:** `VE:781` (pivote, solo en `syncLevel`) frente a `VE:2765` (posición, en cada fotograma).
- **Qué pasa:** al cambiar de formato no se reconcilia (ver REN-1), así que el pivote sigue en el centro antiguo mientras la posición usa el nuevo. El grupo sale desplazado hasta el siguiente cambio estructural.
- **Cómo reproducirlo:** grupo con una foto, pasar de 16:9 a 9:16; el desplazamiento esperado es la diferencia entre los dos centros (420 px en X y 420 px en Y).
- **Severidad:** media. **Esfuerzo:** 0,5 h, o nada si se arregla REN-1. **Confianza:** comprobado leyendo.
- **Ganancia esperada:** corrección.
- **Arreglo:** el de REN-1, o fijar el pivote en `animate`.

### REN-18 · Las cifras de coste del ROADMAP no parecen de una GPU real

- **Dónde:** `ROADMAP.md` («Coste por efecto (2.7)»); `VE:3019-3055` (`benchmarkChain`).
- **Qué pasa:** se anotan 37 ms para «Difuminar» a 1080×1080. Son 8 pases de 5 lecturas sobre 1,17 Mpx: unos 47 millones de lecturas, algo que una GPU M1 debería resolver en pocos milisegundos. Una explicación posible es que la medida se hiciera en un Chromium sin aceleración (SwiftShader), habitual en Playwright sin ventana. No está comprobado.
- **Por qué importa:** esas cifras deciden prioridades, y por ellas se añadió «Desenfoque rápido». El orden de coste entre efectos puede ser otro en el equipo de destino.
- **Cómo medirlo:** pulsar ⏱ en Chrome normal sobre un M1 o M2 y anotar `UNMASKED_RENDERER_WEBGL`. Si pone SwiftShader, la medida no vale.
- **Severidad:** media. **Esfuerzo:** 1-2 h. **Confianza:** hipótesis a medir.
- **Ganancia esperada:** prioridades basadas en datos.
- **Arreglo:** guardar el nombre de la GPU junto a cada medida y rechazar el banco de pruebas si es software. `EXT_disjoint_timer_query_webgl2`, si está disponible, daría el tiempo de GPU directamente.

### REN-19 · Basura por fotograma en `animate`

- **Dónde:** `VE:2472-2550` (`paramValues`, `transformValues`, `renderContext`), `VE:2692-2694`, `VE:436-450` (`staticParams`), `VE:2420-2437` (dos funciones por señal), `VE:1308-1310` (`JSON.stringify` de los puntos de un trazado), `VE:1682-1684`; `src/effects/defs/balls.ts` (`decodeSvgList`, un `JSON.parse` por fotograma en modo SVG).
- **Qué pasa:** por cada nodo y efecto se crean objetos, claves de texto y funciones nuevas. Con 20 capas × 3 efectos son del orden de mil a dos mil asignaciones pequeñas por fotograma. Un trazado o un SVG grande añaden textos de varios KB.
- **Cómo medirlo:** perfil de asignaciones de Chrome durante 30 s; mirar la frecuencia de las recogidas menores.
- **Severidad:** baja; el cuello es la GPU. **Esfuerzo:** 3-4 h. **Confianza:** comprobado leyendo; coste a medir.
- **Ganancia esperada:** probablemente menos de 1 ms por fotograma, y menos tirones aislados.
- **Arreglo:** empezar por lo que crece con el contenido: comparar `points` por referencia, ya que el store es inmutable, y cachear la lista de SVG por su texto. Lo demás, solo si el perfil lo pide.

### REN-20 · El eco recompone la capa en cada captura

- **Dónde:** `VE:1088-1094`.
- **Qué pasa:** al archivar, el contenedor se dibuja con toda su cadena en la ranura, y en el mismo fotograma se vuelve a dibujar en la mesa. Cada captura duplica el coste de la capa. Con una separación de 0,05 s son 20 fotogramas de cada 60 más lentos, repartidos de forma irregular.
- **Severidad:** baja. **Esfuerzo:** 2-4 h. **Confianza:** comprobado leyendo.
- **Cómo medirlo:** tiempos de fotograma con un eco de 0,05 s sobre una capa con «Difuminar».
- **Ganancia esperada:** ritmo de fotogramas más regular.
- **Arreglo:** en los fotogramas de captura, enseñar en la mesa un sprite de la ranura recién escrita en lugar de recomponer.

### REN-21 · El marco de selección mide el DOM en cada fotograma

- **Dónde:** `src/ui/SelectionFrame.tsx:147-165`; `VE:3548-3594`.
- **Qué pasa:** un bucle propio llama en cada fotograma a `selectionQuads`, que hace dos `getBoundingClientRect` y `getLocalBounds` por nodo. Si React ha tocado estilos antes, fuerza un recálculo de diseño.
- **Cómo medirlo:** buscar «Forced reflow» en el panel de rendimiento con una selección activa.
- **Severidad:** baja. **Esfuerzo:** 1 h. **Confianza:** comprobado leyendo; coste a medir.
- **Ganancia esperada:** décimas de milisegundo.
- **Arreglo:** guardar las dos cajas y refrescarlas al cambiar el tamaño o la vista; salir antes si no hay selección.

### REN-22 · MSAA y `preserveDrawingBuffer` siempre activos

- **Dónde:** `VE:573-584`.
- **Qué pasa:** el lienzo se crea con antialias y conservando el búfer. En Retina a 1080p son 8,3 Mpx con varias muestras por píxel, más una copia por fotograma. Solo las formas sin filtros aprovechan el MSAA: con filtros, PixiJS lo desactiva (`antialias: 'off'`).
- **Cómo medirlo:** misma escena con cada opción apagada.
- **Severidad:** baja. **Esfuerzo:** 1-2 h de prueba. **Confianza:** hipótesis a medir.
- **Ganancia esperada:** desconocida.
- **Arreglo:** `snapshot` y `renderFrame` ya dibujan justo antes de leer, así que `preserveDrawingBuffer` quizá sobre. Comprobar todas las rutas de lectura antes de quitarlo: `toBlob`, `captureStream` y el codificador, que lee tras una espera.

## Lo que está bien resuelto

- Formas, textos, degradados y tablas de color solo se rehacen cuando cambia su firma.
- `EFFECT_MAP` y la huella de estructura evitan reconciliar al mover un deslizador.
- Al borrar una capa se liberan texturas, filtros, cámara, eco, estela y mapa de profundidad. No he encontrado fugas de texturas por capa.
- La subida de vídeo sigue los fotogramas decodificados, no los de la pantalla.
- El eco guarda capturas en lugar de recalcular la capa N veces.
- Una capa oculta con el ojo no ejecuta filtros.

## Limitaciones, escalabilidad e ideas

**Limitaciones**
- Cada capa con filtros necesita su propia textura del tamaño de la mesa. El coste crece con capas × filtros × píxeles.
- WebGL2 no tiene sombreadores de cómputo. Pasar a WebGPU exigiría reescribir los shaders propios en WGSL; no lo recomiendo ahora, porque el problema es el número de pases.
- Las texturas intermedias son de 8 bits: las cadenas largas acumulan redondeo y las estelas muy largas pueden dejar restos.
- Si se pierde el contexto de WebGL hay que recargar. A 4K, con varios ecos o retardos, la memoria lo hace más probable.

**Escalabilidad (estimación por cálculo, sin medir)**

| Escena | Hoy | Con REN-2, 4, 5, 6 y 7 |
|---|---|---|
| 1080p, 5-8 capas con 2-3 filtros | debería ir fluido | fluido |
| 1080p, 20 capas con 3 filtros | en el límite o por debajo de 60 fps en M1 | viable si la mayoría son estáticas o pequeñas |
| 4K, 20 capas con 3 filtros | no viable en vista previa | viable con la resolución interna reducida |
| 4K, export | lento pero correcto; riesgo de memoria | igual, con menos memoria |

Memoria a 4K de los efectos con historia: estela 2 × 33 MB; eco de 12 pasos 13 × 33 MB (unos 430 MB); retardo de 9 pasos unos 740 MB. Tres capas así agotan un Air de 8 GB. Hace falta un presupuesto global con aviso.

**Ideas**
1. **Calidad automática:** medir el tiempo de fotograma y bajar la resolución interna por pasos (1 → 0,75 → 0,5) al reproducir, volviendo a la máxima en pausa. Depende de REN-2, y es la medida que mejor garantiza fluidez en un Air.
2. **Desenfoques a media resolución:** un desenfoque fuerte no necesita todos los píxeles. Reducir a 1/2 o 1/4 antes de los pases ahorra entre ×4 y ×16.
3. **Coste visible por capa:** contar pases y MB por nodo sin medir la GPU y enseñarlo en el panel.
4. **Escena de referencia de rendimiento:** 5, 10 y 20 capas, a 1080p y 4K, en Chrome con GPU real, con el resultado guardado por versión.
5. **Congelar capa:** botón manual que la convierte en textura hasta que se edite. Cubre buena parte de REN-7 con menos riesgo.
6. **Decodificar vídeo a menor tamaño** para la vista previa, con la misma técnica que ya usa `reverseProxy.ts`.

## Sin comprobar

- Ningún fallo se ha reproducido en el navegador; REN-1 y REN-8 son los primeros que hay que confirmar.
- No se ha revisado a fondo el código de cada filtro de `pixi-filters`, ni su comportamiento con una resolución distinta de 1.
- No se ha auditado el coste de los modelos de profundidad ni el del codificador de vídeo.

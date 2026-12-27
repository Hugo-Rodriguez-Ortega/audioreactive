# 15 · Interfaz: rendimiento, accesibilidad y producto

Auditoría del 2026-12-27 sobre el commit `2dd89af`. Ámbito: `src/ui/`, `src/App.tsx`, `src/App.css` y lo que tocan en `src/store/` y `src/engine/`.

**Método y límites.** Solo lectura de código: no se ha abierto la aplicación ni se han medido fotogramas, porque otros benchmarks corrían en paralelo. Los contrastes están calculados con la fórmula de WCAG 2.x sobre los colores del CSS. Los tiempos de serialización salen de un documento sintético en Node, no de un proyecto real. Lo que depende de verlo en pantalla lleva la confianza rebajada. Las horas son de una persona desarrollando, con su prueba incluida.

No se han leído enteros `ClipSection`, `SpanSection`, `DepthSection`, `FontPicker`, `SvgStampControl` ni `TextEditOverlay`, ni la segunda mitad de `TempoPanel` y `SelectionFrame`.

## Resumen

| Severidad | Nº | Hallazgos |
|---|---:|---|
| Crítica | 1 | UI-1 |
| Alta | 9 | UI-2 a UI-10 |
| Media | 14 | UI-11 a UI-24 |
| Baja | 5 | UI-25 a UI-29 |

**Orden recomendado:** primero UI-1 y UI-2 (se pierde trabajo sin aviso); después el bloque barato que se nota cada día, UI-3, UI-4, UI-5 y UI-6 (unas 7 h); luego UI-7 y UI-8.

---

## Crítica

### UI-1 · Borrar una capa y deshacer pierde su imagen al recargar
- **Dónde:** `src/App.tsx:108`, `src/ui/LayersPanel.tsx:869`, `src/store/useSession.ts:136-142`; restauración en `src/store/useProjects.ts` (`restoreNodes`).
- **Problema:** al borrar una capa se elimina en el acto su fichero de IndexedDB. Deshacer recupera la capa en el documento y la imagen se ve, porque la url `blob:` sigue viva, pero nadie vuelve a guardar el fichero. Al recargar, `restoreNodes` no lo encuentra y deja `imageUrl: null`.
- **Cómo reproducir:** cargar una foto → ⌫ → ⌘Z (la foto vuelve) → esperar al autoguardado → recargar. La capa sigue en la lista, vacía.
- **Esfuerzo:** 3 h.
- **Arreglo:** no borrar ficheros al quitar la capa. Limpiar los huérfanos al abrir o cerrar el proyecto, cuando el historial ya se descarta: `listProjectFileKeys` menos los ids del documento. Añadir un e2e de borrar, deshacer y recargar.
- **Confianza:** alta por lectura (las únicas llamadas que guardan ficheros de capa son importar y duplicar). Falta verlo en el navegador. Puede solaparse con la auditoría de persistencia.

## Alta

### UI-2 · Si falla el guardado, la interfaz no se entera
- **Dónde:** `src/store/persist.ts:165-182` (`withStore` devuelve `null` ante cualquier error), `src/store/useSession.ts:81` y `:122-125`, `src/ui/ProjectsPanel.tsx:232-235`.
- **Problema:** disco lleno, cuota agotada o modo privado acaban en `null` sin aviso. `saveActive` actualiza la fecha de la lista aunque no se haya escrito nada, y el panel sigue diciendo que «se guarda solo mientras trabajas». Los presets tienen el mismo silencio (`persist.ts:137-143`).
- **Cómo reproducir:** en DevTools → Application → Storage, simular una cuota pequeña, cargar un vídeo grande y recargar.
- **Esfuerzo:** 4 h.
- **Arreglo:** que las escrituras propaguen el error (también `tx.onabort`, que hoy no se escucha), un estado único «Guardado / Guardando / No se ha podido guardar» en la barra superior y una salida directa a exportar el `.arproj`.
- **Confianza:** alta en el silencio; media en el momento exacto en que Chrome lanza el error de cuota.

### UI-3 · Tras mover un deslizador, ⌘Z y Espacio dejan de funcionar
- **Dónde:** `src/App.tsx:86-87`, `src/engine/PixiCanvas.tsx:173-182`.
- **Problema:** las dos guardas excluyen cualquier `INPUT`. Un `input[type=range]`, una casilla o un pozo de color también lo son, y Chrome les deja el foco al pulsarlos. El gesto más repetido de la herramienta, mover un mando, desactiva deshacer y reproducir hasta que se pincha en otro sitio.
- **Cómo reproducir:** arrastrar cualquier deslizador, soltar y pulsar ⌘Z o Espacio.
- **Esfuerzo:** 1 h.
- **Arreglo:** un solo `isTyping(target)` compartido por los dos ficheros, que solo sea cierto en campos de texto, `textarea` y `contentEditable`. Las flechas se siguen dejando al deslizador y al `select`.
- **Confianza:** alta en Chrome.

### UI-4 · El ancho y el alto de la mesa no se pueden escribir
- **Dónde:** `src/App.tsx:280-299`, `src/store/useStore.ts:1230-1244`.
- **Problema:** cada tecla llama a `setFormatSize`, que sube a 64 y redondea a par al momento. Al escribir «1920», el «1» se convierte en 64, el «9» en 648 y así sucesivamente. Cada tecla redimensiona además el lienzo. El máximo de la tarjeta (`maxLado`) solo está en el atributo `max`: la acción recorta a 8192, no al límite real.
- **Cómo reproducir:** seleccionar el contenido de «Ancho» y teclear 1920.
- **Esfuerzo:** 1 h.
- **Arreglo:** usar `NumberValue`, que ya trabaja con borrador y confirma con Intro o al salir, con `max={maxLado}` y `step={2}`.
- **Confianza:** alta.

### UI-5 · Arrastrar un archivo a la ventana no lo carga, y puede sacar al usuario de la aplicación
- **Dónde:** no hay ningún `drop` de ficheros en `src/`; `LayersPanel.tsx:695-715` acepta el arrastre sobre una fila y no hace nada con él.
- **Problema:** es el primer gesto de quien viene de Figma o Photoshop. Fuera de las filas, el comportamiento por defecto del navegador es abrir el archivo, con lo que se pierden el historial y cualquier exportación en marcha.
- **Cómo reproducir:** arrastrar un PNG del Finder al lienzo.
- **Esfuerzo:** 3 h.
- **Arreglo:** `dragover` y `drop` en la ventana que reutilicen `onFiles` (ya reparte SVG, PSD y AI) y envíen el audio a `onAudioFile`. Marcar visualmente la zona de destino.
- **Confianza:** alta en la ausencia; media en si Chrome navega o abre otra pestaña.

### UI-6 · El lienzo no se reajusta cuando cambia su hueco
- **Dónde:** `src/engine/PixiCanvas.tsx:77-78` (solo escucha el `resize` de la ventana), `src/engine/VisualEngine.ts:2896-2900` y `:3635`, `src/App.css:2131-2134`.
- **Problema:** al crear el primer keyframe aparece el panel «Animación» (hasta 190 px), y los avisos superiores también quitan alto. El lienzo conserva la escala anterior y queda recortado. ⌘0 tampoco lo arregla, porque reutiliza el `fitScale` viejo.
- **Cómo reproducir:** a 1440×900 y formato 9:16, animar varios mandos de una capa y pulsar ⌘0.
- **Esfuerzo:** 2 h.
- **Arreglo:** un `ResizeObserver` sobre `.pixi-host` que recalcule solo el ajuste en pantalla, separado de `renderer.resize`, para no rehacer texturas y estelas en cada cambio.
- **Confianza:** alta por lectura; falta la comprobación visual.

### UI-7 · Se puede editar el proyecto mientras se exporta, y el cambio entra en el vídeo
- **Dónde:** `src/engine/VisualEngine.ts:1941` (cada fotograma lee el store vivo), `src/engine/exporter.ts:565-583`. En la interfaz solo se bloquean la línea de tiempo, los proyectos, el audio y los mandos de exportación.
- **Problema:** capas, efectos, formato y atajos (⌫, ⌘Z, ⌘V) siguen activos. Un clic accidental en el minuto 10 cambia el resto del archivo. Cambiar el formato llega a `renderer.resize` con el codificador ya abierto.
- **Cómo reproducir:** exportar un vídeo sin conexión y mover el brillo a mitad.
- **Esfuerzo:** 3 h.
- **Arreglo:** `inert` en los paneles mientras `isExporting` sin `recording`, y la misma guarda en los atajos globales. En ⏺ Grabar se debe poder tocar: es una actuación.
- **Confianza:** alta en que el cambio entra; media en qué ocurre al cambiar el formato.

### UI-8 · Las capas no se pueden seleccionar ni ordenar con el teclado
- **Dónde:** `src/ui/LayersPanel.tsx:717-746` y `:804-811`, `src/ui/EffectsPanel.tsx:959-967`, `src/ui/Timeline.tsx:286-341`, `src/ui/Spectrum.tsx:221`, `src/ui/KeyframeLanes.tsx:195-212`.
- **Problema:** la fila es un `div` con `onClick`, renombrar exige doble clic y reordenar exige arrastrar. La línea de tiempo, la banda del ecualizador y los rombos tampoco admiten foco. Sin seleccionar una capa no se llega a sus efectos: el flujo principal queda cerrado (WCAG 2.1.1).
- **Cómo reproducir:** recorrer la aplicación con Tab e intentar elegir la segunda capa.
- **Esfuerzo:** 12 h. Un primer paso de 4 h: nombre de la capa como `button`, F2 para renombrar, ⌥↑/⌥↓ para mover capa o efecto.
- **Arreglo:** ese primer paso; después, `role="slider"` con flechas en el cabezal, el bucle y los dos bordes de la banda.
- **Confianza:** alta.

### UI-9 · Espacio no activa los botones y las flechas mueven la capa desde cualquier botón
- **Dónde:** `src/engine/PixiCanvas.tsx:181-198`, `src/App.tsx:95-111`.
- **Problema:** el atajo de reproducir anula Espacio en toda la ventana. Quien navega con Tab no puede pulsar un botón, marcar una casilla o abrir un desplegable del modo habitual. Con el foco en un botón, las flechas desplazan la capa y ⌫ la borra. Es una decisión documentada en el ROADMAP, pero se tomó pensando en el ratón.
- **Cómo reproducir:** Tab hasta «Grupo» y pulsar Espacio.
- **Esfuerzo:** 2 h, junto con UI-3.
- **Arreglo:** ceder la tecla si el elemento con foco es interactivo y cumple `:focus-visible`. Tras un clic de ratón un botón no lo cumple, así que Espacio seguiría reproduciendo como ahora.
- **Confianza:** alta.

### UI-10 · Los deslizadores y muchos botones no tienen nombre para un lector de pantalla
- **Dónde:** `src/ui/EffectsPanel.tsx:840`, `:1239`, `:1340`, `:1591`, `:1652`; `:1524`, `:1607` (desplegables); `src/ui/AudioPanel.tsx:120` y `:195`; `src/ui/TempoPanel.tsx`; `src/ui/NumberValue.tsx:95`.
- **Problema:** el texto está en un `span` vecino sin asociar, así que se anuncia «deslizador, 40» sin decir de qué. Los botones con símbolo (✕, ◒, ⧉, ⟲) se anuncian por el símbolo, porque el contenido gana al `title`. Los botones de elección (formato, códec, modo) marcan el activo solo con color, sin `aria-pressed`, y los plegables no llevan `aria-expanded`.
- **Cómo reproducir:** VoiceOver sobre cualquier tarjeta de efecto.
- **Esfuerzo:** 5 h.
- **Arreglo:** `aria-label` a partir de `def.label` en `ParamControls` y `ShapeSlider` (cubre casi todos los mandos en dos sitios), nombre en los botones de símbolo y estado en los de elección.
- **Confianza:** alta.

## Media

### UI-11 · Cada tic de un deslizador repinta los paneles enteros
- **Dónde:** `src/ui/EffectsPanel.tsx:212` y `:371-391`, `src/ui/LayersPanel.tsx:70`, `src/ui/Timeline.tsx:99`, `src/ui/KeyframeLanes.tsx:86`.
- **Problema:** cambiar un valor crea otro nodo, y los cuatro componentes dependen del nodo o de la pila completa. No hay ningún `memo` en `src/ui`, ni React Compiler en `vite.config.ts`. Con seis tarjetas abiertas se vuelven a pintar las seis, más todas las filas de capas, en cada tic.
- **Cómo reproducir:** React Profiler, seis efectos abiertos, arrastrar un mando.
- **Esfuerzo:** 5 h.
- **Arreglo:** `memo` en `EffectCard` y `LayerRow` con manejadores estables que reciban el id. El store ya comparte estructura, así que los efectos no tocados conservan su referencia. Medir antes y después.
- **Confianza:** alta en el repintado; sin medir cuánto cuesta.

### UI-12 · Durante la reproducción hay componentes que pasan por React 60 veces por segundo
- **Dónde:** `src/ui/Timeline.tsx:118-124` y `:108`, `src/ui/KeyframeLanes.tsx:102-108`, `src/ui/EffectsPanel.tsx:1422-1428`.
- **Problema:** la línea de tiempo se repinta entera y recalcula todos los keyframes de la capa en cada fotograma. `KeyframeLanes` cambia de estado aunque no haya nada animado y devuelva `null`. Cada mando animado repinta también sus desplegables. El proyecto ya tiene la solución (`useTick` escribiendo en el DOM) y aquí no se usa.
- **Cómo reproducir:** React Profiler durante la reproducción, con y sin keyframes.
- **Esfuerzo:** 4 h.
- **Arreglo:** mover cabezal, progreso y hora por `ref`; `useMemo` para `keyTimes(nodo)` y `carriles(nodo)`; en los mandos animados, aislar valor y deslizador en un componente pequeño.
- **Confianza:** alta en el patrón; sin medir el coste.

### UI-13 · El documento se serializa entero dos veces en cada cambio del store
- **Dónde:** `src/store/useSession.ts:67-72`, `src/store/tree.ts:1019-1021` usado como selector en `src/engine/PixiCanvas.tsx:26`.
- **Problema:** el autoguardado hace `JSON.stringify` antes del temporizador, y la huella estructural hace otro. Ocurre también con cambios ajenos al documento, como el progreso de exportación de cada fotograma.
- **Medida sintética (Node):** 5 capas, unos 0,2 ms por cambio; 20 capas con 5 efectos, 0,9 ms; 40 trazados de 160 puntos con 2 efectos (un SVG grande), unos 7 ms, casi medio fotograma a 60 fps.
- **Esfuerzo:** 2 h.
- **Arreglo:** comparar por referencia los campos del documento y serializar dentro del temporizador; memorizar `structuralKey` por la referencia de `layers`.
- **Confianza:** alta en el patrón; media en las cifras.

### UI-14 · Importar un PSD o un SVG vacía el historial
- **Dónde:** `src/ui/LayersPanel.tsx:116-130` y `:164-212`, `src/store/useStore.ts:329` (`MAX_HISTORY = 80`) y `:996-1010`.
- **Problema:** cada capa se crea con varias acciones sueltas y cada una deja su entrada: unas 6 por trazado y unas 8 por capa de PSD. Con unos 14 trazados o 10 capas se superan las 80, y lo anterior a la importación ya no se puede deshacer. Tampoco se deshace la importación de una vez.
- **Cómo reproducir:** importar un PSD de 15 capas y pulsar ⌘Z.
- **Esfuerzo:** 4 h.
- **Arreglo:** construir los nodos fuera del store e insertarlos con una sola acción.
- **Confianza:** alta; el número exacto por capa es aproximado.

### UI-15 · Deshacer junta gestos distintos, y seleccionar borra el rehacer
- **Dónde:** `src/store/useStore.ts:995-1010`, `:1480-1485` y `:1573`.
- **Problema:** la clave de agrupación depende del mando, no del gesto. Dos arrastres seguidos del mismo deslizador, aunque pase un minuto, son una sola entrada. Además, seleccionar una capa entra en el historial y vacía `future`: deshacer, pinchar otra capa para mirarla y ya no se puede rehacer.
- **Cómo reproducir:** mover Brillo a 2, soltar, moverlo a 3 y pulsar ⌘Z: vuelve al valor inicial y no a 2.
- **Esfuerzo:** 3 h.
- **Arreglo:** cortar la agrupación al soltar el puntero, como ya hace el arrastre del lienzo con una clave por gesto, y no vaciar `future` cuando solo cambia la selección.
- **Confianza:** alta.

### UI-16 · Un archivo que el navegador no abre deja una capa vacía sin explicación
- **Dónde:** `src/engine/VisualEngine.ts:1749-1758`, `src/ui/LayersPanel.tsx:339-345`.
- **Problema:** HEIC, ProRes o un archivo dañado acaban en `console.error`. La capa aparece en la lista y nada en el lienzo. El audio sí tiene un aviso bien resuelto.
- **Cómo reproducir:** cargar un `.mov` en ProRes o un `.heic` en Chrome.
- **Esfuerzo:** 3 h.
- **Arreglo:** publicar el estado de carga por capa, mostrar ⚠ en la fila con el motivo y ofrecer «Sustituir archivo». Los nombres de códec deben traducirse a una instrucción.
- **Confianza:** alta.

### UI-17 · Exportar no avisa al acabar, ni al cerrar la pestaña, ni dice cuánto falta
- **Dónde:** `src/ui/ExportPanel.tsx:273-291` y `:428-437`; el único `beforeunload` está en `src/ui/ProjectsPanel.tsx:75-80`.
- **Problema:** al terminar un vídeo desaparece la barra y no se confirma nada. Durante el render o la grabación, cerrar la pestaña no pregunta. Solo hay porcentaje, sin tiempo restante. La secuencia PNG sí confirma al terminar.
- **Cómo reproducir:** exportar un fragmento y observar el panel al terminar; repetir y cerrar la pestaña a mitad.
- **Esfuerzo:** 3 h.
- **Arreglo:** reutilizar el patrón `saveState` de los proyectos (archivo y tamaño), `beforeunload` con `isExporting` y una estimación por ritmo medio de fotogramas. La barra necesita `role="progressbar"`.
- **Confianza:** alta.

### UI-18 · Las capas quedan debajo de la primera pantalla en un portátil
- **Dónde:** `src/App.tsx:241-320`, `src/App.css:97-108`.
- **Problema:** el panel izquierdo apila seis secciones que no se pliegan: Proyectos, Audio, Ritmo, Capas, Formato y Exportar. En 1440×900, descontando navegador, cabecera y transporte, quedan unos 680 px. Sumando textos y botones, «Capas» empezaría hacia los 850-950 px. Lo que más se usa exige desplazarse, y Exportar queda al final.
- **Cómo reproducir:** abrir un proyecto con audio en una ventana de 1440×790.
- **Esfuerzo:** 6 h.
- **Arreglo:** Capas arriba y fijo; Proyectos y Exportar a la barra superior, hoy casi vacía; el resto, plegable y recordando su estado. Conviene hacerlo con el análisis de interfaz (I6), no antes.
- **Confianza:** media: la altura está estimada con el CSS, no medida.

### UI-19 · El rombo para animar casi no se ve
- **Dónde:** `src/App.css:1948-1955`.
- **Problema:** el rombo apagado usa `--line` sobre `--panel`: **1,27:1**, cuando WCAG pide 3:1 en controles. Es la única puerta de entrada a los keyframes, una de las funciones más potentes.
- **Cómo reproducir:** abrir cualquier efecto y buscar cómo animar un mando.
- **Esfuerzo:** 0,5 h.
- **Arreglo:** `--muted` en reposo (5,19:1) y una zona pulsable de 24 px.
- **Confianza:** alta.

### UI-20 · El morado de los textos no llega a AA
- **Dónde:** `src/App.css:8`; usos en `:819`, `:1043`, `:533`, `:118`, `:1488` y `:983`.
- **Problema:** `#8b5cf6` da 4,25:1 sobre el panel, 3,90:1 sobre las tarjetas y 3,87:1 sobre lo seleccionado, con textos de 11-13 px que piden 4,5:1. Es el color de todos los valores numéricos. El blanco sobre el botón morado da 4,23:1. Un efecto apagado baja al 50 % y su texto secundario queda en torno a 2,2:1, aunque sigue siendo editable.
- **Cómo reproducir:** medir con el inspector el número de cualquier mando.
- **Esfuerzo:** 1 h.
- **Arreglo:** un `--accent-text` más claro para texto (el `#c4b5fd` que ya se usa en `.param-name`) y dejar `--accent` para rellenos y bordes.
- **Confianza:** alta.

### UI-21 · Zonas pulsables demasiado pequeñas y nombres de capa cortados
- **Dónde:** `src/App.css:782-784`, `:479-512`, `:1948`, `:328-333`, `:470-478`; `src/ui/LayersPanel.tsx:738-875`.
- **Problema:** interruptores de 16 px, máscara y copiar de unos 13 px y rombos de 12 px, por debajo de los 24 px de WCAG 2.5.8. En una fila de 224 px compiten siete elementos, así que al nombre le quedan unos 70 px, menos 14 por nivel de grupo. El `title` no enseña el nombre completo y el panel no se puede ensanchar.
- **Cómo reproducir:** importar un PSD con nombres largos y grupos anidados.
- **Esfuerzo:** 4 h.
- **Arreglo:** acciones secundarias solo al pasar el ratón o recibir foco, nombre completo en `title` y panel redimensionable.
- **Confianza:** alta en los tamaños del CSS; media en el ancho del nombre.

### UI-22 · Sin canción no se puede exportar vídeo
- **Dónde:** `src/ui/ExportPanel.tsx:136-140` y `:476-481`, `src/ui/TempoPanel.tsx:70-75`.
- **Problema:** formas, texto, LFO y keyframes permiten montar una pieza sin sonido, pero vídeo y secuencia exigen una pista. Un diseñador que quiere un bucle de 4 compases para redes tiene que cargar un MP3 en silencio.
- **Cómo reproducir:** crear un texto con un LFO e intentar exportarlo sin audio.
- **Esfuerzo:** 8 h.
- **Arreglo:** duración de proyecto propia, en compases o segundos, con un reloj interno cuando no hay pista. Enlaza con IDEA-3.
- **Confianza:** alta en el bloqueo; el esfuerzo depende del reloj.

### UI-23 · Las importaciones pesadas no dan señal de vida
- **Dónde:** `src/ui/LayersPanel.tsx:151-240` y `:251-284`.
- **Problema:** al elegir un PSD o un AI no cambia nada hasta que termina. `readPsd` corre en el hilo principal y puede congelar la pestaña. El botón sigue activo, así que se puede lanzar dos veces.
- **Cómo reproducir:** importar un PSD de más de 100 MB.
- **Esfuerzo:** 2 h; llevarlo a un worker sería aparte.
- **Arreglo:** estado «Importando X… capa 3 de 20», botones desactivados y una pausa entre capas para que se pinte.
- **Confianza:** alta en la falta de aviso; media en la duración del bloqueo.

### UI-24 · La región del bucle no se guarda ni se deshace
- **Dónde:** `src/store/useStore.ts:2234-2235`, `src/store/useProjects.ts:72-96` y `:219-242`.
- **Problema:** los corchetes deciden qué fragmento se exporta, pero no forman parte del documento. Al recargar o cambiar de proyecto vuelven a la canción completa, y moverlos por error no se deshace. Los fps, la calidad y el códec también se pierden.
- **Cómo reproducir:** marcar un fragmento de 15 s y recargar.
- **Esfuerzo:** 3 h, con migración.
- **Arreglo:** guardar `loop` y los ajustes de exportación en el proyecto.
- **Confianza:** alta.

## Baja

### UI-25 · El documento HTML declara inglés
- **Dónde:** `index.html:2`. `lang="en"` con toda la interfaz en español: un lector de pantalla la pronuncia mal y el navegador ofrece traducirla (WCAG 3.1.1).
- **Cómo reproducir:** abrir la aplicación con VoiceOver.
- **Esfuerzo:** 0,1 h. **Arreglo:** `lang="es"`. **Confianza:** alta.

### UI-26 · La mayoría de los errores no se anuncian
- **Dónde:** `src/ui/ExportPanel.tsx:444`, `src/ui/ProjectsPanel.tsx:197-202`, `src/ui/LayersPanel.tsx:501-502`. Solo los dos avisos de `App.tsx` llevan `role="alert"`.
- **Cómo reproducir:** provocar un error de importación con VoiceOver activo.
- **Esfuerzo:** 1 h. **Arreglo:** `role="alert"` en errores y `role="status"` en progreso y confirmaciones. **Confianza:** alta.

### UI-27 · Los carriles de animación no coinciden con la línea de tiempo
- **Dónde:** `src/App.css:2164-2166` y `:1430`. Los carriles empiezan tras una etiqueta de 190 px y la barra tras los botones de transporte, así que el mismo segundo cae en dos posiciones distintas.
- **Cómo reproducir:** animar un mando y comparar los dos cabezales.
- **Esfuerzo:** 2 h. **Arreglo:** una rejilla común de etiqueta y pista. **Confianza:** alta por CSS.

### UI-28 · Se puede tocar el proyecto antes de que termine de restaurarse
- **Dónde:** `src/App.tsx:63` ignora el valor que devuelve `useSession()`. Con un proyecto pesado, lo que se añada antes de `hydrate` se sobrescribe, y mientras tanto la pantalla parece un proyecto vacío.
- **Cómo reproducir:** recargar un proyecto con varios vídeos y añadir una capa de inmediato.
- **Esfuerzo:** 1 h. **Arreglo:** «Abriendo proyecto…» e `inert` hasta que esté restaurado. **Confianza:** media: la ventana puede ser muy corta.

### UI-29 · La pluma se queda con teclas de los campos de texto
- **Dónde:** `src/ui/PathEditor.tsx:153-170`. Escucha en fase de captura y sin mirar el destino: con un trazado abierto, Intro en un campo numérico cierra la edición, y ⌫ mientras se dibuja quita un punto en vez de una letra.
- **Cómo reproducir:** dibujar un trazado y, sin terminar, escribir un valor en el panel derecho.
- **Esfuerzo:** 0,5 h. **Arreglo:** el mismo `isTyping` de UI-3. **Confianza:** alta.

---

## Lo que ya está bien resuelto

- Reloj central para los medidores, que escriben en el DOM sin pasar por React.
- `NumberValue`: borrador, Esc para cancelar, coma decimal y flechas.
- El destino del archivo se pide antes de renderizar, y la exportación comprueba el límite de la tarjeta.
- Mensajes de error que explican la salida (audio, cámara, pantalla de fallo).
- El selector de efectos: busca sin tildes, añade con Intro y anuncia lo añadido.

## Ideas de producto, por valor y esfuerzo

«Nueva» significa que no la he encontrado en `ROADMAP.md`.

| ID | Idea | Valor | Horas | Estado |
|---|---|---|---:|---|
| IDEA-1 | Bloquear y aislar capas | Alto | 4 | Nueva |
| IDEA-2 | Panel de atajos con «?» | Medio | 2 | Nueva |
| IDEA-3 | Bucle perfecto por compases y GIF | Alto | 12 | Nueva en parte |
| IDEA-4 | Marca «escucha al sonido» en cada mando | Alto | 6 | Concreta algo ya previsto |
| IDEA-5 | Guías magnéticas, alinear y distribuir | Alto | 10 | Nueva |
| IDEA-6 | Paleta de colores del proyecto | Medio | 5 | Nueva |
| IDEA-7 | Una pieza en varios formatos | Muy alto | 20-30 | Nueva |
| IDEA-8 | Versiones con nombre | Medio | 8 | Vista en Throwie |
| IDEA-9 | Zoom en la línea de tiempo | Alto | 10 | Nueva; la onda ya está prevista |
| IDEA-10 | Aviso de destellos | Medio | 8 | Nueva |

- **IDEA-1 · Bloquear y aislar capas.** El clic del lienzo coge la caja de la capa, transparencias incluidas, así que un fondo a sangre estorba siempre. Un candado y un «solo esta» son lo habitual en Figma, Photoshop y After Effects.
- **IDEA-2 · Panel de atajos.** Hay muchos gestos con ⌥, ⌘, ⇧ y doble clic que solo aparecen en textos sueltos o en `title`. Reuniría todos en una hoja y permitiría recortar las ayudas permanentes que alargan los paneles.
- **IDEA-3 · Bucle perfecto por compases y GIF.** Elegir «4 compases a 120 BPM» y exportar sin salto, usando el reloj de UI-22. Mosh-Pro exporta GIF y el ROADMAP ya señala sus bucles como referencia de claridad. Aviso: las estelas y el Echo tienen memoria y necesitan una vuelta previa para cerrar.
- **IDEA-4 · Ver de un vistazo qué escucha al sonido.** El ROADMAP ya recoge «hacer legible el control fino del audio» (Sketch Tools, Beatsee). Propuesta concreta: con sensibilidad 0, el mando ocupa una línea con nombre, valor y un icono; al pulsarlo se abre lo que hoy está siempre desplegado. En la tarjeta plegada, un punto que late por cada mando modulado. Reduce además el trabajo de UI-11, porque hoy cada mando con fuente de sonido monta su propio espectro. Es la que más refuerza la diferencia frente a Ladybug y Effect.app.
- **IDEA-5 · Guías magnéticas, alinear y distribuir.** Mover capas solo ofrece bloqueo de eje y ajuste fino. Falta el imán a centro, bordes y otras capas, básico para un diseñador. `selectionQuads` ya da las cajas.
- **IDEA-6 · Paleta del proyecto.** Cada color se elige con el selector del sistema, sin muestras ni valor hexadecimal propio. Guardar 6-8 colores de marca y reutilizarlos en formas, texto, degradados y mesa. Más adelante, extraerlos de una foto.
- **IDEA-7 · Una pieza en varios formatos.** El mismo montaje en 1:1, 9:16 y 16:9, con ajustes de colocación por formato y una exportación conjunta. Es trabajo diario en redes y no consta como función de los competidores en `INVESTIGACION-MERCADO.md`. Primera versión de 6-8 h: duplicar el proyecto con otro formato, recolocar en proporción y poner las exportaciones en cola.
- **IDEA-8 · Versiones con nombre.** El historial de Throwie es la idea de interfaz más concreta de §11.3 de la investigación, y no la he visto en el ROADMAP. Guardar solo el documento, compartiendo los ficheros pesados. Depende de UI-1: ningún fichero debe borrarse mientras una versión lo use.
- **IDEA-9 · Zoom en la línea de tiempo.** Una canción de 4 minutos en unos 1.000 px deja cada píxel en 0,24 s, unos siete fotogramas a 30 fps. Con compases dibujados, zoom y carriles alineados (UI-27) los keyframes se vuelven precisos. La onda visible ya está en el ROADMAP: conviene hacerlo junto.
- **IDEA-10 · Aviso de destellos.** El modo «Golpe» sobre brillo u opacidad puede parpadear más de tres veces por segundo, el límite de WCAG 2.3.1 para la epilepsia fotosensible. Una comprobación al exportar que marque los tramos dudosos sería un argumento sólido para la memoria. Debe presentarse como orientación, no como certificación.

**Ya previstas y que mantendría:** audios de muestra, onda visible, separar efecto, preset y plantilla, presets como archivos, y una carpeta por proyecto. Los audios de muestra ganarían mucho con un proyecto de ejemplo que se abra ya sonando.

## Por comprobar en pantalla

1. UI-1, UI-3 y UI-4: un minuto cada una; convendría dejarlas como e2e.
2. UI-6 y UI-18 en una ventana real de 1440×790.
3. UI-11 a UI-13 con React Profiler, antes de optimizar nada.

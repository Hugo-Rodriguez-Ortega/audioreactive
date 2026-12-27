# 12 · Bugs, pérdida de datos y robustez

Fecha: 2026-12-27. Base: commit `2dd89af`. Solo lectura del código fuente.

## Resumen

| Severidad | Nº | IDs |
|---|---|---|
| Crítica | 2 | BUG-1, BUG-2 |
| Alta | 6 | BUG-3 a BUG-8 |
| Media | 9 | BUG-9 a BUG-17 |
| Baja | 4 | BUG-18 a BUG-21 |

Esfuerzo total estimado: unas 50 h. Los ocho primeros suman 26 h.

La causa que más se repite: la capa de persistencia no comunica sus fallos. `withStore` convierte cualquier error en `null`, y casi nadie comprueba el resultado.

### Cómo se ha comprobado

- **Comprobado**: el fallo se ha reproducido con una sonda de Vitest que afirma el comportamiento correcto y hoy falla.
- **Comprobado (lectura)**: se deduce directamente del código, sin ejecutarlo.
- **Hipótesis**: falta confirmarlo en un navegador.

Las sondas usan los módulos reales del store, un IndexedDB en memoria escrito para la ocasión y dobles del motor, el audio y las fuentes. Hay una prueba de control que pasa: guardar, recargar, importar un `.arproj` válido y autoguardar funcionan en ese entorno. **No se ha probado nada en un navegador real**, así que los tiempos y límites reales de IndexedDB quedan sin medir.

Las sondas están fuera del repo, en `~/.claude/projects/-Users-hugorodriguezortega-Projects-clients-udit/863fc986-1ac0-493d-a0a8-92ecf80275c3/audit-probes/probes.test.ts`. La letra entre paréntesis de cada test es su nombre ahí.

---

## Críticas

### BUG-1 · Borrar una capa y deshacer pierde la imagen o el vídeo al recargar

- **Dónde:** `src/store/useSession.ts:136-142`; llamadas en `src/App.tsx:108` y `src/ui/LayersPanel.tsx:869`.
- **Severidad:** crítica. **Esfuerzo:** 4 h. **Confianza:** comprobado.
- **Qué pasa:** al borrar, `forgetLayerImage` elimina el archivo de IndexedDB en el acto. Deshacer recupera la capa con su URL `blob:`, que sigue viva en memoria, y todo parece correcto. El archivo ya no existe.
- **Reproducción:**
  1. Añadir una foto.
  2. Pulsar Supr y después ⌘Z. La foto vuelve a verse.
  3. Recargar. La capa sigue, pero sin imagen.
- **Alcance:** un `.arproj` exportado después de deshacer tampoco lleva el archivo. Lo mismo ocurre al copiar una capa, borrarla y pegarla.
- **Arreglo:** no borrar archivos al eliminar capas. Limpiar los huérfanos al abrir el proyecto, cuando el historial ya está vacío, comparando las claves `layer:` y `depth:` con los ids del documento. La limpieza debe esperar a tener el documento leído sin errores.
- **Test que hoy falla:** añadir, borrar, `undo()`, guardar y volver a iniciar; `imageUrl` no debe ser `null` (A). Copiar, borrar y pegar; el archivo debe existir (B).

### BUG-2 · Los fallos de escritura se ignoran: con la cuota llena se pierde el trabajo sin aviso

- **Dónde:** `src/store/persist.ts:165-182` (`withStore`), `:282`, `:287-297`; `src/store/useSession.ts:73-82`, `:99`, `:124`.
- **Severidad:** crítica. **Esfuerzo:** 5 h. **Confianza:** comprobado con un fallo simulado de cuota.
- **Qué pasa:**
  - El `catch` devuelve `null`, igual que una clave inexistente. Ninguna escritura llega a fallar para quien la llama.
  - La promesa se resuelve en `req.onsuccess`, no en `tx.oncomplete`. Si la transacción aborta al confirmar, se da por guardada. Tampoco hay `tx.onabort`, y en ese caso la conexión no se cierra.
  - El autoguardado marca `lastSaved = json` antes de escribir. Un fallo no se reintenta hasta el siguiente cambio.
  - `saveActive` actualiza la lista en memoria aunque no se haya escrito nada.
- **Reproducción:** con el almacenamiento casi lleno, añadir un vídeo grande y seguir editando. No aparece ningún aviso. Al recargar faltan el vídeo o los últimos cambios.
- **Agravantes:** importar un `.arproj` sin espacio termina como correcto y sin archivos (D3). Crear o cambiar de proyecto sigue adelante aunque no se haya guardado el actual (R).
- **Arreglo:**
  - Resolver en `tx.oncomplete` y rechazar en `tx.onerror` y `tx.onabort`, cerrando la conexión en todos los casos.
  - Dejar pasar el error y tratarlo en quien llama.
  - Mostrar un aviso fijo de «No se está guardando» con la opción de exportar.
  - Actualizar `lastSaved` solo tras guardar, y reintentar.
  - No cambiar de proyecto si `flush` falla.
- **Test que hoy falla:** `saveFileBlob` debe rechazar con `QuotaExceededError` (D) y con un aborto al confirmar (D2); el autoguardado debe reintentar (L).

---

## Altas

### BUG-3 · Un proyecto que no se puede abrir se sobrescribe con otro contenido

- **Dónde:** `src/store/useProjects.ts:290-292`, `:302-304`, `:390-392`; `src/store/useSession.ts:34-41`; `src/store/useStore.ts:207-208` y `:260-266`.
- **Severidad:** alta. **Esfuerzo:** 3 h. **Confianza:** comprobado.
- **Qué pasa:** `activeId` cambia antes de abrir el documento. Si la apertura lanza un error, el store conserva el contenido anterior y el autoguardado lo escribe sobre el proyecto que falló. Al arrancar, `useSession` captura el error y activa el autoguardado igualmente.
- **Reproducción:** importar un `.arproj` con un efecto cuyo `type` sea `"constructor"`. `EFFECT_MAP` es un objeto normal, así que devuelve una función heredada y `def.params.map` falla. Después, cambiar el color de mesa: el proyecto importado queda con las capas del anterior. Si el fallo ocurre al arrancar, queda vacío.
- **Alcance:** `constructor` es la forma fácil de provocarlo. Cualquier excepción en `openRecord` o `hydrate` tiene el mismo efecto.
- **Arreglo:** autoguardar solo si `loadedId === activeId`. Si falla la apertura, volver al proyecto anterior y avisar. Usar `Object.hasOwn` o un `Map` en `EFFECT_MAP`, `SHAPE_MAP` y `BUNDLED_MAP`.
- **Test que hoy falla:** los tipos `constructor`, `toString` y `__proto__` deben abrir sin error (F); tras una apertura fallida, el documento guardado no debe cambiar (F2, F3).

### BUG-4 · Dos pestañas con el mismo proyecto se pisan

- **Dónde:** `src/store/persist.ts:27`, `:287-297`; no hay `BroadcastChannel`, `navigator.locks` ni control de revisión en `src/`.
- **Severidad:** alta. **Esfuerzo:** 4 h. **Confianza:** comprobado con dos instancias del store sobre la misma base.
- **Reproducción:** abrir la aplicación en dos pestañas. En la A, añadir un texto. En la B, cambiar el color. Al recargar, el texto ha desaparecido.
- **Agravante:** borrar en B una capa que A todavía usa elimina también su archivo.
- **Arreglo:** un bloqueo por proyecto con `navigator.locks`. La segunda pestaña abre en solo lectura y ofrece duplicar o tomar el control. Como red de seguridad, un número de revisión comprobado dentro de la transacción.
- **Test que hoy falla:** dos instancias editan y guardan; la segunda no debe eliminar la capa de la primera (J).

### BUG-5 · Pegar una capa en otro proyecto trae otra foto o ninguna

- **Dónde:** `src/store/useStore.ts:2181-2227`; `src/store/useSession.ts:148-156`; `src/store/useProjects.ts:140`.
- **Severidad:** alta. **Esfuerzo:** 3 h. **Confianza:** comprobado.
- **Qué pasa:** el portapapeles sobrevive al cambio de proyecto, pero no recuerda de cuál viene. `duplicateLayerImage` busca el id antiguo en el proyecto **activo**. Los ids se repiten entre proyectos (`ly1`, `ly2`…), así que puede copiar la foto de otra capa. Además, la URL `blob:` original ya está revocada.
- **Reproducción:** copiar una capa con foto en A, abrir B y pegar. Se guarda la foto de la capa de B que tenga ese mismo id. Si no existe, no se guarda ninguna.
- **Arreglo:** guardar `sourceProjectId` en el portapapeles, copiar desde ese proyecto y crear una URL nueva. Copiar también las fuentes incrustadas. Opción mínima: vaciar el portapapeles de capas al cambiar de proyecto.
- **Test que hoy falla:** pegar `fotoA` en un proyecto que tiene `fotoB` bajo el mismo id; el archivo guardado debe ser `fotoA` (C).

### BUG-6 · Un documento de una versión más nueva se degrada al guardarlo

- **Dónde:** `src/store/migrations.ts:872-896`; `src/store/useProjects.ts:80-95`.
- **Severidad:** alta. **Esfuerzo:** 2 h. **Confianza:** comprobado.
- **Qué pasa:** `migrateDoc` acepta un documento v24 y dice conservarlo, pero `currentDoc` lo reconstruye campo a campo y le pone v23. Se pierden los campos nuevos. Cuando vuelva a abrirse con la versión nueva, la migración 23 → 24 se aplicará otra vez sobre datos ya migrados.
- **Reproducción:** abrir un `.arproj` de una versión posterior en una pestaña con código antiguo y hacer cualquier cambio.
- **Arreglo:** si `version > DOC_VERSION`, abrir en solo lectura o rechazar con un mensaje claro. No autoguardar nunca ese documento.
- **Test que hoy falla:** abrir un v24 con un campo desconocido y guardar; versión y campo deben seguir intactos (H).

### BUG-7 · Los `.arproj` truncados o incompletos se dan por buenos

- **Dónde:** `src/store/projectFile.ts:136-152` (importar) y `:73-83` (exportar).
- **Severidad:** alta. **Esfuerzo:** 2 h. **Confianza:** importación comprobada; exportación comprobada (lectura).
- **Qué pasa:**
  - `file.slice()` recorta sin avisar cuando el archivo es más corto que lo que declara el manifiesto. Se crea un proyecto con archivos parciales o vacíos.
  - Al exportar, un archivo que no se puede leer se omite con `continue`. La interfaz confirma «Guardado». Quien borre después el proyecto local pierde el original.
- **Reproducción:** cortar los últimos 60 bytes de un `.arproj` e importarlo. No hay error.
- **Arreglo:** validar que cada `size` sea un entero no negativo y que la suma coincida con el tamaño del archivo antes de crear nada. Al exportar, fallar si no se puede leer un archivo y comparar con los que el documento necesita.
- **Test que hoy falla:** importar un archivo recortado debe rechazar y no crear proyecto (E).

### BUG-8 · Cerrar o recargar enseguida pierde los últimos cambios

- **Dónde:** `src/store/useSession.ts:16`, `:67-87`.
- **Severidad:** alta. **Esfuerzo:** 3 h. **Confianza:** comprobado (lectura).
- **Qué pasa:** el guardado espera 400 ms sin cambios. No hay espera máxima, así que una edición continua lo aplaza hasta que se detiene. No existe ningún guardado al ocultar o cerrar la página: el único `beforeunload` cubre la exportación de `.arproj`.
- **Reproducción:** mover un control y recargar antes de 400 ms. El cambio no está.
- **Arreglo:** guardar en `visibilitychange` (oculta) y `pagehide`, poner una espera máxima de unos 2 s y activar `beforeunload` solo mientras haya cambios sin confirmar. IndexedDB es asíncrono, así que `pagehide` no garantiza la escritura.
- **Test que hoy falla:** cambiar el documento y emitir `visibilitychange` antes de 400 ms; debe haberse guardado. Falta escribirlo.

---

## Medias

### BUG-9 · Las ediciones hechas mientras se abre un proyecto no se guardan

- **Dónde:** `src/store/useSession.ts:73-78`; `src/store/useProjects.ts:214-227`.
- **Esfuerzo:** 2 h. **Confianza:** comprobado.
- **Escenario:** el documento ya es visible, pero `switching` sigue activo mientras carga el audio (hasta 20 s por intento). Solo se bloquea el panel de proyectos. El temporizador descarta el guardado y `lastSaved` ya lo da por hecho.
- **Reproducción:** abrir un proyecto con audio lento, renombrar una capa durante la carga y no tocar nada más. Al recargar, el nombre es el anterior.
- **Arreglo:** terminar `switching` tras `hydrate` y cargar el audio aparte, o reprogramar el guardado en vez de descartarlo.
- **Test que hoy falla:** editar durante una carga de audio pendiente; el cambio debe quedar guardado (K).

### BUG-10 · Renombrar o borrar compite con el autoguardado

- **Dónde:** `src/store/persist.ts:287-312`.
- **Esfuerzo:** 2 h. **Confianza:** comprobado en el simulador; la frecuencia real es una hipótesis.
- **Escenario:** guardar y renombrar leen en una transacción y escriben en otra. La última escritura elimina el cambio de la otra. Si se borra el proyecto en medio, el guardado lo recrea, ya sin archivos.
- **Reproducción:** lanzar a la vez `saveProjectDoc` y `renameProject`, o `saveProjectDoc` y `deleteProject`.
- **Arreglo:** leer y escribir dentro de una sola transacción `readwrite`. Borrar el proyecto y sus archivos en una transacción sobre ambos almacenes.
- **Test que hoy falla:** tras las dos operaciones deben conservarse nombre y documento (I); un proyecto borrado no debe reaparecer (I2).

### BUG-11 · Importar un SVG o un PSD vacía el historial de deshacer

- **Dónde:** `src/ui/LayersPanel.tsx:115-129` y `:164-203`; `src/store/useStore.ts:329`, `:985-1010`.
- **Esfuerzo:** 3 h. **Confianza:** comprobado con 40 trazados; el PSD, comprobado (lectura).
- **Escenario:** cada trazado genera varias entradas y el máximo es 80. Con 40 trazados se expulsa todo lo anterior. Deshacer hasta el final deja 28 capas y el trabajo previo a la importación ya no se puede deshacer.
- **Reproducción:** añadir un texto, importar un SVG de 40 trazados y pulsar ⌘Z hasta el final.
- **Arreglo:** una acción `insertImported(nodes)` que construya el árbol completo y haga un solo `commit`.
- **Test que hoy falla:** tras importar, un único `undo()` debe volver al estado anterior (variante de N).

### BUG-12 · Campos sin validar en el `.arproj` bloquean la aplicación en cada arranque

- **Dónde:** `src/store/projectFile.ts:132`; `src/store/migrations.ts:110-152`, `:886-895`; `src/store/persist.ts:387-399`; `src/ui/ErrorBoundary.tsx:71-75`.
- **Esfuerzo:** 3 h. **Confianza:** falta de validación comprobada; el bloqueo de la interfaz es una hipótesis.
- **Escenario:** se aceptan `name: {}`, `canvasColor: {}` y un formato de 1.000.000.000 px. React no puede pintar un objeto como texto, y el proyecto queda como activo, así que fallaría de nuevo al recargar. La pantalla de error aconseja abrir otro proyecto desde la lista, pero esa lista no se muestra.
- **Reproducción:** importar un `.arproj` con esos valores.
- **Arreglo:** validar nombre, color, tamaño (`MIN_CANVAS` a `MAX_CANVAS`, par), ids, fusión y valores finitos. Añadir a la pantalla de error «Abrir un proyecto vacío» y «Exportar el proyecto dañado».
- **Test que hoy falla:** tras importar, los tipos y límites deben ser válidos (G).

### BUG-13 · Un fallo de lectura al arrancar parece una base vacía

- **Dónde:** `src/store/persist.ts:179-181`, `:262-266`; `src/store/useProjects.ts:278-291`.
- **Esfuerzo:** 1,5 h (junto con BUG-2). **Confianza:** comprobado.
- **Escenario:** si IndexedDB no abre, `listProjects` devuelve `[]`. Se crea un «Sin título» que tampoco se guarda y se cambia el puntero de proyecto activo. Parece que todo se ha perdido. Los proyectos siguen en disco, pero lo que se haga en esa sesión no se guarda.
- **Reproducción:** hacer fallar `indexedDB.open` durante `init`.
- **Arreglo:** distinguir «vacío» de «error», no tocar `ACTIVE_KEY` y mostrar un aviso con reintento. Tratar también `onblocked` y `onversionchange`.
- **Test que hoy falla:** con `open` fallando, el proyecto activo no debe cambiar (M).

### BUG-14 · La migración antigua borra el original aunque la copia falle

- **Dónde:** `src/store/persist.ts:365-375`.
- **Esfuerzo:** 1 h. **Confianza:** comprobado. Solo afecta a sesiones anteriores a los proyectos, pero la pérdida es definitiva.
- **Escenario:** `saveFileBlob` falla por cuota y devuelve `null`. La línea siguiente borra el archivo original. Lo mismo ocurre con el documento de `localStorage`.
- **Reproducción:** migrar un archivo `layer:ly1` haciendo fallar las escrituras en `files`.
- **Arreglo:** copiar y borrar en una única transacción, y eliminar el documento antiguo solo tras confirmar el nuevo.
- **Test que hoy falla:** si la copia falla, el original debe seguir (Q).

### BUG-15 · PSD, AI y PDF sin límite real de memoria

- **Dónde:** `src/store/psdImport.ts:18-20`; `src/ui/LayersPanel.tsx:155-159`; `src/store/aiImport.ts:64`, `:103-112`.
- **Esfuerzo:** 4 h. **Confianza:** ausencia de límites comprobada (lectura); el cierre de la pestaña es una hipótesis.
- **Escenario:**
  - `MAX_LADO_PSD` se declara y no se usa. El límite de 60 capas se aplica después de que `ag-psd` haya decodificado todas.
  - Un PDF crea un lienzo por capa, sin tope de capas. A 4096 × 4096 son unos 64 MB cada uno: 100 capas suponen unos 6,4 GB.
  - El documento de pdf.js no se libera con `destroy()`.
- **Reproducción:** importar un PDF con 100 capas opcionales o un PSD con capas de 30.000 px de lado.
- **Arreglo:** limitar el tamaño del archivo, leer primero la estructura del PSD con `skipLayerImageData`, calcular los píxeles totales y rechazar antes de decodificar. En PDF, limitar capas, convertir cada lienzo a PNG antes del siguiente y liberar en `finally`.
- **Test que hoy falla:** un PDF simulado con 100 grupos debe respetar el tope; un PSD sobredimensionado debe rechazarse sin decodificar. Falta escribirlos.

### BUG-16 · Los arcos compactos de SVG desaparecen

- **Dónde:** `src/shapes/svgPath.ts:28-34`, `:244-254`.
- **Esfuerzo:** 1,5 h. **Confianza:** comprobado.
- **Escenario:** la especificación permite escribir los indicadores del arco pegados, y es habitual en SVG minificados. `a5 5 0 0110 0` se lee como cinco números en vez de siete, y el arco se descarta sin aviso. Los tramos relativos siguientes salen desplazados.
- **Reproducción:** importar un SVG con `d="M0 0a5 5 0 0110 0"`. No tiene trazados.
- **Arreglo:** leer los argumentos de `A` por posición, tomando los indicadores 4 y 5 como un solo carácter `0` o `1`.
- **Test que hoy falla:** la forma compacta y `a5 5 0 0 1 10 0` deben dar los mismos puntos («compact arc flags»).

### BUG-17 · El audio puede guardarse en otro proyecto

- **Dónde:** `src/App.tsx:157-177`; `src/store/useSession.ts:97-100`; `src/engine/audio.ts:330-403`.
- **Esfuerzo:** 2 h. **Confianza:** comprobado (lectura); la ventana de tiempo real es una hipótesis.
- **Escenario:** `rememberAudio` lee el proyecto activo **después** de esperar la carga. Si se cambia de proyecto entretanto, el audio de A se guarda en B y sustituye al suyo. `loadFile` tampoco cancela la carga anterior, así que dos cargas seguidas pueden terminar cruzadas.
- **Reproducción:** cargar en A un audio que tarde en decodificarse y abrir B antes de que acabe.
- **Arreglo:** fijar el id del proyecto antes del `await`, y usar un número de carga para ignorar resultados antiguos.
- **Test que hoy falla:** retener `loadFile`, cambiar de proyecto y soltarlo; B no debe recibir el audio. Falta escribirlo.

---

## Bajas

### BUG-18 · Un mapa de profundidad antiguo se aplica a otra foto

- **Dónde:** `src/store/useStore.ts:179-188`; `src/store/useSession.ts:122-125`.
- **Esfuerzo:** 1 h (se resuelve con la limpieza de BUG-1). **Confianza:** comprobado que el mapa permanece; el resultado visual es una hipótesis.
- **Reproducción:** añadir una foto, calcular su profundidad, deshacer el añadido y recargar. La siguiente foto reutiliza el id `lyN` y hereda el mapa. Los archivos huérfanos también ocupan espacio y viajan en el `.arproj`.
- **Arreglo:** borrar `depthKey` al guardar una imagen nueva y limpiar huérfanos al abrir.
- **Test que hoy falla:** tras recargar y añadir otra foto, no debe existir un mapa para ella (O).

### BUG-19 · Ids enormes producen capas con id repetido

- **Dónde:** `src/store/useStore.ts:140-143`, `:179-188`.
- **Esfuerzo:** 0,5 h. **Confianza:** comprobado. Solo con un archivo manipulado.
- **Reproducción:** abrir un documento con la capa `ly9007199254740992` y añadir dos textos. Ambos reciben el mismo id.
- **Arreglo:** aceptar solo enteros seguros y reasignar al importar los ids inválidos o repetidos.
- **Test que hoy falla:** los dos ids deben ser distintos (P).

### BUG-20 · Un SVG enorme puede congelar la interfaz

- **Dónde:** `src/shapes/svgImport.ts:156-226`; `src/shapes/svgPath.ts:279-311`; `src/shapes/svgStamp.ts:103-139`.
- **Esfuerzo:** 2 h. **Confianza:** hipótesis; no se ha medido.
- **Escenario:** no se comprueba el tamaño antes de analizar. El tope de subtrazados se mira por elemento, no dentro de cada `d`. `simplificar` es cuadrático en el peor caso y se repite duplicando la tolerancia. En `svgStamp`, los 512 KB se comprueban después de analizar y serializar.
- **Reproducción:** importar un `<path>` con cientos de miles de puntos en zigzag.
- **Arreglo:** limitar el tamaño antes de `DOMParser`, los puntos y subtrazados dentro de `parsePathD`, y la profundidad del recorrido.
- **Test que hoy falla:** un `d` con 100.000 subtrazados debe parar en el tope. Falta escribirlo.

### BUG-21 · Los presets se pierden sin aviso si `localStorage` está lleno

- **Dónde:** `src/store/persist.ts:137-143`, `:125-131`; `src/ui/PresetsBar.tsx:26-29`.
- **Esfuerzo:** 1 h. **Confianza:** comprobado (lectura).
- **Escenario:** el preset aparece en la lista, pero no se ha guardado. En la migración v1 → v2, si falla la escritura, se borra igualmente la clave antigua y se pierden todos. Es fácil llenarlo: un preset puede incluir hasta 16 SVG de 512 KB.
- **Reproducción:** hacer que `setItem` lance `QuotaExceededError` y guardar un preset, o cargar presets v1.
- **Arreglo:** que `savePresets` devuelva si ha funcionado, avisar y borrar v1 solo en ese caso. A medio plazo, llevarlos a IndexedDB.
- **Test que hoy falla:** con `setItem` fallando, la clave v1 debe seguir. Falta escribirlo.

---

## Revisado sin hallazgos

| Riesgo | Resultado |
|---|---|
| XSS mediante SVG | No se ha encontrado una vía. El SVG importado como trazado se convierte en puntos; el de las bolas se limpia y se dibuja como imagen. El único `dangerouslySetInnerHTML` (`src/ui/Icon.tsx:57`) usa trazos propios. |
| Prototype pollution global | No se ha encontrado una vía. Las copias del documento no escriben en `Object.prototype`. El riesgo real es la búsqueda de claves heredadas (BUG-3). |
| Bomba de compresión en `.arproj` | No aplica: el formato no comprime. En PSD y PDF sí hay riesgo de memoria (BUG-15). |
| Claves arbitrarias al importar | `projectFile.ts:141-150` solo acepta prefijos conocidos y siempre dentro del proyecto nuevo. |
| Escritura del `.arproj` en disco | `saveTarget.ts` comprueba el tamaño final. La descarga clásica no puede confirmarlo. |

## Orden recomendado

1. **BUG-2 y BUG-13**: que los fallos de persistencia sean visibles. El resto depende de ello.
2. **BUG-1 y BUG-18**: dejar de borrar al momento y limpiar al abrir.
3. **BUG-3, BUG-6 y BUG-12**: no guardar nunca un documento que no se ha abierto bien.
4. **BUG-7 y BUG-8**: copias fiables y guardado al salir.
5. **BUG-4 y BUG-5**: varias pestañas y portapapeles.

## Pendiente

- Repetir BUG-1, BUG-2, BUG-4 y BUG-12 en un navegador real.
- Medir los límites de BUG-15 y BUG-20 con archivos grandes.
- El código del motor solo se ha mirado donde toca a la persistencia, el audio y los importadores.

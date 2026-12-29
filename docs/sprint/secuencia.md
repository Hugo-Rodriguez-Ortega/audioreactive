# Secuencia (idea-16): diseño y traspaso

**Estado: adaptada al contrato de efectos de grupo en `sprint/grupos-cierre`.** Lo vigente está en `emisor.md`; esto queda como historia de su rama. El motor y el mapa de cortes que se describen aquí ya no existen.

## Enfoque

Las imágenes son las capas hijas del grupo. No hace falta guardar archivos nuevos: el proyecto, el `.arproj`, duplicar y deshacer ya las cubren. Esto descarta la vía de recursos propios del punto 6.4 de `docs/auditoria/14-arquitectura.md`.

- Efecto nuevo `sequence`, con `kind: 'sequence'`, en `src/effects/defs/sequence.ts`. Categoría nueva «Grupo» en `CATEGORIES` (`src/effects/types.ts`) y su icono en `EffectPicker.tsx`.
- Mandos: «Disparo» (numérico, base 0, sensibilidad 100: hereda banda, instrumento, LFO y keyframes) y «Orden» (`optionParam`: en orden o aleatorio).
- «Disparo» debe nacer en modo Golpe y en graves. `defaultParamState` no lo permite hoy: siempre usa `DEFAULT_MODULATION` (20-20000 Hz). Haría falta un campo opcional en `ParamDef` con banda y forma iniciales.
- Hay cambio cuando el valor modulado cruza 0,5 hacia arriba.

## Determinismo

El número de cambios hasta el instante T es historia acumulada, igual que la posición de un vídeo con «Velocidad». Contarlos en vivo rompería el scrub y el export.

1. Sacar de `TimeMaps.computeTimeMap` (`src/engine/timeMaps.ts`) el cálculo de valores por paso, para que sirva a cualquier efecto. Ahí ya están resueltos mezcla, instrumentos, LFO, keyframes y aleatorio.
2. Con esos valores, guardar por grupo la lista ordenada de instantes de cambio. El índice en T es cuántos son `<= T`.
3. `TimeMaps.sync` hoy se salta los grupos y todo lo que no sea vídeo: hay que incluirlos. La clave de caché ya contempla lo necesario.
4. `timeMapsReady()` ya espera a las tablas antes de exportar.
5. Aleatorio: función pura de `seedFromId(fx.id)` y del índice, nunca `Math.random()`.
6. Entrada en directo: no hay canción que analizar. Contar los cruces en vivo.

## Dibujo

En `VisualEngine.animate`, la rama final trata todo `kind` desconocido como filtro: añadir la rama nueva antes. Mostrar solo el hijo activo. No usar `alpha` del hijo, que lo reescribe la opacidad. `surface.visible` lo pone `syncLevel` y `surface.renderable` lo escribe `animate` en cada fotograma.

- Los hijos ocultos no cuentan. Una máscara y la capa que recorta cuentan como una sola imagen.
- `isOutOfSpan` y la selección en el lienzo (`canvasPick.ts`) deberían ignorar los hijos no mostrados.
- Aviso en `EffectsPanel.tsx` si el efecto está en una capa suelta, como el de «Velocidad».

## Decidido por Hugo (nota de voz del 2026-12-28)

Es un efecto de grupo, tipo galería o carrusel. Las fotos del grupo cambian cuando suenan los graves o los agudos, a elegir con un parámetro. Vale con 2 o con 50, y con muchos bajos cambia continuamente. Por eso el cambio en cada golpe es lo normal, y «cada N golpes» sería solo una opción. Elegir graves o agudos debe verse a simple vista, no solo ajustando la banda.

Apartado del selector: mirar antes el que define fx-orbe (`sprint/orbe`, idea-14), para no crear dos.

## Decisiones pendientes para Hugo

1. **Cambio:** corte seco con un mando «Fundido» que nace en 0 (recomendado), solo corte seco, o siempre fundido.
2. **Aleatorio:** barajar y que salgan todas antes de repetir (recomendado), o sortear sin dos iguales seguidas.
3. **Ritmo:** añadir «Cambia cada N golpes» (opcional), o cambiar en todos (lo que describe la nota de voz).

## Pruebas por hacer

- Unitarias: detección de cruces, índice por instante, orden aleatorio estable y sin repeticiones.
- e2e: scrub directo a T igual que reproducir hasta T; fotograma exportado igual al previsualizado; guardar y reabrir.
- `pnpm check`, `pnpm test:e2e 5203` y golden. Textos nuevos en `src/i18n/en.ts`.

## Decisiones tomadas al construir (2026-12-28, Hugo las cerró)

- Corte seco. Sin mando de fundido.
- Aleatorio = barajar: cada ciclo de N cambios es una permutación nueva, así que salen todas antes de repetir.
- Mando «Cambia cada (golpes)», por defecto 1, sin modulación.
- Graves o agudos: dos entradas del selector que comparten código, «Secuencia · graves» (20-150 Hz) y «Secuencia · agudos» (4-20 kHz). La banda se ve en el nombre del efecto. Ambas nacen en modo Golpe (`initialMod`).
- Categoría «Grupo»; el apartado de efectos complejos de `sprint/orbe` se unifica al integrar.
- El cruce se mide sobre la rejilla de 50 pasos/s del mapa de tiempo. Un golpe sube el valor a 1 en su propio paso y cae bajo 0,5 en ~20 ms, así que cada golpe cuenta una vez.

## Progreso

- [x] Módulo puro `src/engine/sequence.ts` (cruces, conteo, orden, unidades con máscara) + tests.
- [x] Tipo `kind: 'sequence'`, categoría «Grupo», `initialMod` en `ParamDef`, efecto en `src/effects/defs/sequence.ts`, icono, textos en `en.ts`.
- [x] Mapa de cortes por grupo en `TimeMaps`: `syncCuts` (grupos), `changesAt`, `ready` espera a los cortes. Cálculo de señales y valores extraído de `computeTimeMap` a `signalsFor` y `valuesAt`, compartidos con los mapas de vídeo.
- [x] Motor (`VisualEngine.hijosVisibles`): solo la unidad activa se dibuja; mapa en reproducción, conteo en vivo con `contarVivo` (atajo: contador sin liberar en efectos borrados); `isHiddenBySequence` en el pick (`PixiCanvas.tsx`); aviso en `EffectsPanel.tsx` para capa suelta.
- [x] e2e `tests/e2e/efecto-secuencia.mjs` (render offline = scrub, cada 2, aleatorio, nacimiento del disparo).
- [x] `pnpm check` en verde (574 tests).
- [x] `pnpm test:e2e 5203`: 68/69. `psd-import` falla en la batería completa y pasa 17/17 aislado (en el base también); tratarlo como inestable, no como de esta rama.
- [ ] Golden `tests/visual/*.mjs 5203`: FALLAN, pero también en el commit base `f2a36ff` cuando se enlazan los modelos ignorados de `public/modelos` (mismo hash `2094fe…`). Fallo previo de entorno. No se ha usado `--update`: el hash guardado no se toca.

## Pendiente o no cubierto

- Guardar y reabrir el proyecto con el efecto: no hay e2e propio; el estado es el de siempre (`params`, `keys`).
- Export de fichero (vídeo o PNG) con el efecto: el e2e compara el render offline con la vista previa, no el archivo.
- Entrada en directo (`contarVivo`): sin test; el conteo por flanco es la única parte sin verificar.
- Dos entradas (graves y agudos) en el selector en vez de un mando de banda: interpretación de «se ve a simple vista». Hugo puede pedir otra forma.
- `sprint/orbe`: la categoría «Grupo» y el apartado del selector se unifican al integrar.

## Cómo probarlo

- `node_modules/.bin/vitest run src/engine/sequence.test.ts src/effects/defs/sequence.test.ts`
- Dev server propio: `NODE_ENV=development VITE_DEFAULT_LANG=es node node_modules/vite/bin/vite.js --port 5203 --strictPort`
- `node tests/e2e/efecto-secuencia.mjs 5203`
- En la app: capas, seleccionar tres y agrupar; en el grupo «Añadir efecto» → Grupo → «Secuencia · graves».

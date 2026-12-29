# Emisor de partículas y «Efecto de grupo» (idea-14 e idea-15)

**Estado: el emisor está en `sprint/emisor` (`40972db`); Secuencia, Clonador y las capas enlazadas, en `sprint/grupos-cierre`, que parte de él con `main` fusionado. Hugo aceptó las tres piezas el 2026-12-29. Nada está en `main`.**

## Cómo probarlo

```
cd ~/Projects/clients/ar-sprint/emisor && NODE_ENV=development VITE_DEFAULT_LANG=es node_modules/.bin/vite --port 5213 --strictPort
```

1. Abrir http://localhost:5213 y cargar una canción con bombo.
2. Añadir dos o más capas (fotos, formas, texto), seleccionarlas todas y agruparlas.
3. Con el grupo seleccionado, en el panel derecho: «Efecto de grupo» → «+ Emisor de partículas».
4. Dar al play. Cada bombo suelta una ráfaga, agranda las partículas y las empuja.
5. Abrir la tarjeta y cambiar «Forma»: Punto, De arriba a abajo, De abajo a arriba, Confeti.
6. En «Reparto», subir una capa y dejar otra a 0.
7. Subir la «Sensibilidad» de «Velocidad» o de «Tamaño» para ver las otras reacciones.
8. Exportar un trozo y compararlo con la vista previa.

9. **Capas de fuera:** con otra capa fuera del grupo, elegirla en «Capas de fuera» → «Enlazar…». Pasa a ser partícula.
10. **Secuencia y Clonador:** en el mismo apartado, «Cambiar por».

El puerto tiene su propio almacén en el navegador: no aparecen los proyectos de otros puertos.

## Cómo funciona

- El contenido del grupo son las partículas, elegidas al azar. Las capas dejan de verse por su cuenta.
- Cada capa conserva lo suyo: tamaño, opacidad, fusión, máscara, efectos y reacción al audio. Una máscara y la capa que recorta salen como una sola pieza. Un grupo dentro del grupo es una pieza, y puede llevar su propio emisor.
- La colocación y la cadena del grupo se aplican al conjunto de partículas.
- Nada se simula. La partícula número N nace cuando la suma de «Partículas por segundo» llega a N, y su posición se calcula desde ahí. Por eso saltar, reproducir y exportar dan lo mismo.

Todos los mandos numéricos reaccionan al audio, al LFO, a keyframes y al aleatorio. Cada uno lo hace de la forma que no provoca saltos:

| Mando | Cómo reacciona |
|---|---|
| Partículas por segundo | Un golpe es una ráfaga. Nace enganchado al bombo (20-150 Hz, modo Golpe) |
| Velocidad, giro | Un golpe empuja a todas las que están en vuelo. Nacen enganchados al bombo |
| Tamaño, opacidad | Toda la nube late a la vez. El tamaño nace enganchado al bombo |
| Duración, dirección, dispersión, origen, gravedad, variación de tamaño | Se fijan al nacer cada partícula |

«Forma» y «Reparto» no se modulan: son elecciones, no recorridos.

No se han añadido más formas. Un chorro o una fuente ya salen con «Dirección» y «Dispersión» sobre Punto y Confeti.

## Secuencia

- Enseña una capa del grupo cada vez y cambia con el golpe. Hay dos entradas: graves y agudos.
- Adaptada al contrato de efecto de grupo. Las capas se dibujan directamente, sin pasar por una textura.
- **Fallo corregido:** en su rama original el disparo no recibía la señal de la canción. Comprobado al ejecutarla: con un bombo real se quedaba siempre en la misma capa. `secuencia-audio.mjs` falla si se quita el arreglo.

## Clonador

- Repite el contenido del grupo en rejilla, radial o línea. Con varias capas, las reparte entre las copias.
- «Retraso por copia» hace que cada una reaccione más tarde que la anterior: en la rejilla, del centro hacia fuera; en radial y línea, por orden.
- El retraso lee el pasado de la canción, no lo simula: saltar y exportar dan lo mismo.
- «Teñir» mezcla cada copia con un degradado. Nace a 0.

## Capas de fuera del grupo (emisor)

- Una capa o un grupo enlazado es una pieza más: tiene su peso en «Reparto» y deja de verse en su sitio mientras el emisor esté encendido.
- Conserva su colocación, efectos y máscara propios, pero no los del grupo en el que esté, si está en otro.
- Oculta, o dentro de un grupo oculto: no se emite. Con el grupo del emisor oculto tampoco se ve, igual que las de dentro.
- Borrada: se ignora, y deshacer la devuelve enlazada. Una capa nueva nunca hereda su id.
- Metida en el grupo: cuenta una vez, como una de dentro.
- Duplicar o pegar solo el grupo: los dos emiten la misma capa. Grupo y capa juntos: la copia emite su copia. Solo la capa: sale una capa normal.
- Prohibido enlazar el propio grupo, uno que lo contenga, un círculo entre emisores, una máscara o una capa que ya use otro efecto de grupo. El panel no los ofrece y el motor los ignora.
- Los presets no guardan enlaces.
- Solo lo tiene el emisor. Código: `src/store/groupLinks.ts`, `src/ui/LinksControl.tsx`, y `syncLinked` y `animateLinked` en el motor.

## Decisiones tomadas al construir

- **Reacción de fábrica (pedido por Hugo el 2026-12-29):** antes solo reaccionaba la cantidad y, con una canción entera, la nube quedaba constante. Ahora también tamaño, velocidad y giro, con 2,5 s de vida. Con una canción real, el tamaño pasa de 14 a 46 % en el golpe. Un emisor ya puesto conserva sus valores: hay que quitarlo y volver a añadirlo.
- Tamaño y opacidad salen de la historia, no del valor en vivo: parado sobre un golpe, la vista no coincidía con el export.

- **Reparto:** se elige al azar con un peso por capa (la nota de voz pedía proporción elegible). Por defecto todas pesan igual. Los pesos se traducen al duplicar el grupo y no viajan en los presets, porque son de unas capas concretas.
- **Segundo 0:** el flujo ya está en marcha, para no empezar con la mesa vacía. Para empezar de cero, un keyframe con 0 en «Partículas por segundo» en el segundo 0.
- **Gravedad** solo afecta al confeti, y así lo dice su nombre. El confeti sale tres veces más rápido que el resto con la misma «Velocidad», para que llegue a subir.
- **Presets y dado:** cambian la cadena y respetan el efecto del grupo, salvo que el preset traiga el suyo. En una capa suelta, el efecto de grupo se descarta.

## Código

- `src/effects/types.ts`: contrato `GroupEffectDef` (`kind: 'group'`) con `events`, `past` y `place`.
- `src/engine/groupHistory.ts`: valores e integrales de los mandos y lista de eventos. En directo se escribe sobre la marcha.
- `src/engine/timeMaps.ts`: `signalsFor` y `valuesAt` extraídos (mismo texto que en Secuencia), `syncHistory` e `historyOf`.
- `src/engine/VisualEngine.ts`: `syncSwarm`, `drawSwarm`, `dropSwarm`.
- `src/effects/defs/emitter.ts`: el emisor.
- `src/ui/EffectsPanel.tsx` (`GroupEffectSection`) y `src/ui/WeightsControl.tsx`.

El contrato cambia respecto a `grupos.md`: `GroupCopy` lleva `scaleX` y `scaleY` (el confeti se voltea), y la «tabla de instantes de disparo» es `ctx.past.events`, con la regla `'integral'` (Emisor) o `'rise'` (cruces de 0,5 hacia arriba, para Secuencia).

## Límites

- Máximo 200 partículas por segundo y 12 s de vida: 2400 a la vez por grupo.
- Una textura del tamaño de la mesa por capa hija, a la escala del export: unos 11 MB cada una a 1080×1920, y cuatro veces más a escala 2. Con 50 fotos son unos 550 MB (calculado, no medido).
- Lo que una capa tenga fuera de la mesa no sale en sus partículas. Por encima de «Tamaño» 100 % se ven borrosas.
- «Multiplicar» en una capa hija sale negro si el grupo lleva estela, porque se mezcla sobre una textura vacía.
- Al analizar la canción por primera vez hay un momento en el que el emisor va con los valores base. El export espera al análisis.
- El recuadro de selección del grupo sigue a las partículas, así que cambia de tamaño al reproducir.

## Medidas

M4 Pro, 1080×1920, GPU real, render offline con lectura de un píxel. Había otros agentes trabajando a la vez, así que son orientativas. Un fotograma a 60 fps dispone de 16,7 ms.

| Capas | Partículas | Tamaño | Total | De ello, JS |
|---|---|---|---|---|
| 3 | sin emisor | – | 2,4 ms | 0,1 ms |
| 3 | 100 | 20 % | 5,4 ms | 0,3 ms |
| 3 | 499 | 20 % | 3,5 ms | 0,6 ms |
| 3 | 999 | 20 % | 5,0 ms | 1,0 ms |
| 3 | 2400 (máximo) | 20 % | 6,0 ms | 1,5 ms |
| 3 | 2400 | 5 % | 4,3 ms | 1,4 ms |
| 20 | sin emisor | – | 3,0 ms | 0,1 ms |
| 20 | 499 | 20 % | 5,8 ms | 0,8 ms |

Recalcular la historia al soltar un mando: 22-37 ms con una canción de 4 minutos y 34-39 ms con 10 minutos (con la señal en silencio, sin contar el primer análisis del sonido).

## Pruebas

- `efecto-emisor.mjs`: panel, scrub = reproducción = export, PNG = vista previa, escala 2, formas, duplicar, deshacer, reabrir y directo.
- `emisor-enlaces.mjs`: enlazar desde el panel, saltar = exportar, ocultar, borrar y deshacer, duplicar, pegar, máscara, emisor dentro de otro, prohibidos, reabrir y desenlazar.
- `efecto-secuencia.mjs`, `secuencia-audio.mjs` (bombo real) y `efecto-clonador.mjs`.
- Unitarias: `groupHistory`, `emitter`, `sequence` (dos), `cloner` y `groupLinks`.
- No probado: enlaces con entrada en directo, ni el rendimiento con muchas capas enlazadas.

Resultado con el código final de `sprint/grupos-cierre` (`6027412`), con otros agentes usando la máquina:

- `pnpm check`: 606 de 606, al quinto intento. En los otros cuatro falló solo `stft.test.ts` (6144 muestras) por el límite de 5 s; en `main` limpio falla igual 1 de 3 veces.
- Batería e2e: 73 de 75. Fallaron `video-clip` y `profundidad-guardada`. Inestables también en `main`, alternando: `video-clip` 3 de 5 en `main` y 1 de 5 aquí; `profundidad-guardada` 1 de 6 en cada uno. En una batería anterior falló `data-safety`: 2 de 5 en `main` y 1 de 5 aquí.
- `golden-shaders`: idéntico.
- `golden-frame`: no es estable. En la última alternancia acertó 2 de 6 en `main` y 0 de 6 aquí; después, 2 de 8 aquí; en la anterior, 4 de 4 en los dos. Solo salen los dos hashes ya vistos en `main` (`511a…`, el guardado, y `2094…`). No se ha regenerado ninguno.

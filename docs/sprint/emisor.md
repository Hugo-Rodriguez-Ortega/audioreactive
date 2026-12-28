# Emisor de partículas y «Efecto de grupo» (idea-14 e idea-15)

**Estado: construido en `sprint/emisor`, sin fusionar.** Falta que Hugo lo pruebe.

## Cómo probarlo

```
cd ~/Projects/clients/ar-sprint/emisor && NODE_ENV=development VITE_DEFAULT_LANG=es node_modules/.bin/vite --port 5213 --strictPort
```

1. Abrir http://localhost:5213 y cargar una canción con bombo.
2. Añadir dos o más capas (fotos, formas, texto), seleccionarlas todas y agruparlas.
3. Con el grupo seleccionado, en el panel derecho: «Efecto de grupo» → «+ Emisor de partículas».
4. Dar al play. Cada bombo suelta una ráfaga.
5. Abrir la tarjeta y cambiar «Forma»: Punto, De arriba a abajo, De abajo a arriba, Confeti.
6. En «Reparto», subir una capa y dejar otra a 0.
7. Subir la «Sensibilidad» de «Velocidad» o de «Tamaño» para ver las otras reacciones.
8. Exportar un trozo y compararlo con la vista previa.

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
| Velocidad, giro | Un golpe empuja a todas las que están en vuelo |
| Tamaño, opacidad | Toda la nube late a la vez |
| Duración, dirección, dispersión, origen, gravedad, variación de tamaño | Se fijan al nacer cada partícula |

«Forma» y «Reparto» no se modulan: son elecciones, no recorridos.

No se han añadido más formas. Un chorro o una fuente ya salen con «Dirección» y «Dispersión» sobre Punto y Confeti.

## Decisiones tomadas al construir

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

- **Capas de fuera del grupo: no hecho.** Solo emite lo que hay dentro.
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

- `tests/e2e/efecto-emisor.mjs`: apartado del panel, scrub = export, reproducción = export, PNG exportado = vista previa, escala 2, las cuatro formas, duplicar con pesos, uno por grupo, deshacer, apagar, guardar y reabrir, entrada en directo.
- Unitarias: `groupHistory.test.ts` y `emitter.test.ts`.
- Aparte, a ojo: máscara, fusión, desenfoque, estela y grupo con emisor dentro de otro.

Resultado con el código final:

- `pnpm check`: 582 tests en verde.
- Batería e2e: 70 de 71. Falló `reloj-central` («solo 11 medidores»: no se abrieron las tarjetas del test). Repetido, falló 1 de 9 veces aquí y 0 de 6 en `main` limpio; parece cuestión de carga, pero no está demostrado.
- En una batería anterior falló `psd-import`. Es inestable también en `main` limpio: alternando 6 veces, falla 3 en `main` y 3 aquí.
- `golden-shaders`: idéntico. `golden-frame`: idéntico unas veces y otras no, igual que `main` (ver abajo). No se ha regenerado ningún golden.

**Dos hallazgos que ya estaban en `main` (no se han tocado):**

- `golden-frame` da dos resultados distintos al azar con la máquina cargada: `511a…` (el guardado) y `2094…`. Alternando 8 veces `main` limpio y esta rama, `main` acertó 1 y esta rama 3, siempre con esos dos mismos hashes. Es lo que vio también el agente de Secuencia.
- Autoguardado (`useSession.ts`): si se cambia algo y se vuelve al estado que se está guardando en ese momento, se queda en disco el intermedio. Al terminar, el guardado pone `lastSaved` a su JSON aunque haya otro pendiente, y el regreso se descarta como «ya guardado». Reproducido encendiendo y apagando el emisor.

## Qué debe adaptar Secuencia

Conviene fusionar primero esta rama y luego `sprint/secuencia`. La prueba en seco da conflicto en `registry.ts`, `effects/types.ts`, `VisualEngine.ts`, `timeMaps.ts` y `en.ts`; `sprint/orbe` y `sprint/rendimiento` entran sin conflicto.

⚠️ **Fallo en Secuencia, visto leyendo el código (sin ejecutarlo):** en su `timeMaps.ts`, `signalsFor` conserva `if (def?.kind !== 'time') continue`. El disparo de Secuencia nunca recibe señal, así que con una canción no cambiaría de capa. Su e2e no lo detecta porque mueve el disparo con keyframes. Aquí ya está corregido (`if (!def) continue`).

1. Quedarse con la versión de esta rama de `timeMaps.ts` y `VisualEngine.ts`. Sobran `syncCuts`, `changesAt`, `computeCuts`, `hijosVisibles` y `contarVivo`.
2. En `sequence.ts` (defs), pasar a `kind: 'group'`, `events: { param: 'trigger', rule: 'rise' }`, `past: []` y un `place` que devuelva una sola copia:
   `const n = childIndex(countAt(past.events, songTime), every, children.length, order === 1, seed)`
   y la copia con `child: n`, `x: children[n].x`, `y: children[n].y`, escala 1, rotación 0 y alfa 1. Si `n` es −1, lista vacía.
3. `countAt` está en `engine/groupHistory.ts`. Del `sequence.ts` del motor solo hacen falta `barajada` y `childIndex`: las máscaras ya se agrupan en el motor.
4. Quitar `SequenceEffectDef`, `isHiddenBySequence` y el aviso de capa suelta: un efecto de grupo no entra en una capa.
5. `initialMod`, la categoría «Grupo» y el icono `film` son idénticos en las dos ramas.
6. Las dos entradas (graves y agudos) aparecerán solas en el apartado, con «Cambiar por».
7. Su e2e mira `surface.renderable`: ahora debe mirar los sprites visibles de `views.get(grupo).swarm`.

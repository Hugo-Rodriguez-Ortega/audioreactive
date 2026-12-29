# Arreglos del control de calidad (2026-12-29)

Rama `sprint/arreglos`, desde `main` en `c09f95e`. Parte del informe de la versión compilada (`7866baf`): cada fallo se reprodujo antes en el código actual.

## Arreglado

| Fallo | Causa | Arreglo | Test (falla antes, pasa después) |
|---|---|---|---|
| **Crítico.** Al exportar un vídeo con un efecto de profundidad, el mapa salía pequeño y centrado | El mapa pasa de 252 px en la vista previa a 518 al exportar. Pixi no rehace la geometría del sprite si la textura no está marcada como `dynamic` | `depth.ts` marca la textura del mapa. La cámara que cambia de resolución tenía el mismo defecto: arreglado en `videoTexture` | `profundidad`, `camara` |
| **Alto.** Al reabrir el lanzador enseguida cambiaba de puerto y los proyectos «desaparecían» | La comprobación del puerto no admitía conexiones recién cerradas (`TIME_WAIT`) | El servidor abre el puerto habitual directamente y nunca pasa al siguiente | `tests/launcher.test.ts` |
| **Alto.** Se abría la web de otro programa | Solo se miraba `127.0.0.1`, y Chrome puede ir a `::1` | Se comprueban las dos direcciones. Si alguien responde, el lanzador lo explica en la Terminal y no abre nada | `tests/launcher.test.ts` |
| **Medio-alto.** Con «Estelas», la capa desaparecía en pausa y al reabrir | La estela solo se compone al reproducir: recién creada en pausa, estaba vacía | Mientras no haya nada acumulado, se dibuja la propia capa | `export-fidelity` |
| **Medio.** Textos en español con la interfaz en inglés | Nombres de mandos, opciones y avisos escritos sin `t()` | Traducidos. El test busca ahora textos fuera de `t()` | `src/i18n/en.test.ts` |
| «240 files numbereds» y «Convert;in rekordbox» | Plural montado a trozos; 14 frases perdían el espacio entre sus dos mitades | Corregidas todas | `src/i18n/en.test.ts` (los espacios); el plural, a mano |
| El aviso de profundidad prometía una descarga de 50 MB | El paquete ya incluye el modelo | Ahora dice que la primera vez tarda más porque hay que cargarlo | Sin test |
| Imagen dañada: capa vacía sin aviso | El error solo iba a la consola | Aviso en el panel de capas, también para vídeos. La capa vacía se sigue creando | `shortcuts-and-drop` |
| El aviso de la cámara seguía al cambiar de proyecto | Era estado del panel, no del proyecto | El panel de capas se rehace al cambiar de proyecto | `shortcuts-and-drop` |
| `servidor.mjs` se caía con una dirección mal escrita (`/%ZZ`) | Error sin capturar | Responde 404 | `tests/launcher.test.ts` |

Hugo decidió el 2026-12-29 que, con el puerto ocupado, el lanzador no abra nada y lo explique en la Terminal.

## Comprobado aparte

- Profundidad con el modelo real y el vídeo de la prueba, secuencia PNG a ×2: el mapa cubre la imagen con «Ver la profundidad», «Niebla» y «Desenfoque por profundidad».
- «Estelas»: captura tras recargar la página en pausa; se ve la capa y el marco está en su sitio.
- Inglés: recorrido por formas, texto, degradado y los efectos de la lista, sin textos en español.
- `ARRANCAR.command` con otro programa en `::1` y con el puerto libre, en un puerto de prueba y con `open` simulado.

- Versión compilada (`empaquetar.sh`, en una carpeta temporal): MP4 con «Ver la profundidad» correcto; al parar y reabrir el servidor enseguida, mismo puerto y mismo proyecto, con la capa visible en pausa.

## Pruebas

- `pnpm check`: 620 unitarios. Con el Mac cargado, dos de `stft.test.ts` superaron los 5 s de límite; sin carga pasan.
- e2e: 75 de 75 a la primera, en tres grupos.
- Golden: los dos idénticos, sin regenerar.

## Sin probar

- `ARRANCAR.command` con doble clic, abriendo Chrome de verdad y en el puerto 5173.
- Una cámara real que gire: el cambio de tamaño se simuló.
- Los proyectos de Hugo solo se han exportado (`bA` y `b25`); no se han comparado los demás con la versión anterior.

## No arreglado

- **`diagnostico.html` en español:** no se reproduce. `main` ya lo tiene en inglés.
- **Avisos de ONNX Runtime y `transformers` en la consola:** son de las librerías y no afectan.

## El export que no siempre se repite igual: sin arreglar

No se ha conseguido reproducir, así que no se ha cambiado nada.

| Prueba | Resultado |
|---|---|
| 14 exports de 4 s (8 de `bA.arproj` y 6 de `b25.arproj`), Mac con carga de 30 a 50. Se compara cada fotograma antes del codificador y cada paquete después | Los 120 fotogramas, idénticos en todos. Paquetes idénticos salvo el primero, que cambia siempre |
| Codificador solo, con la misma configuración (H.264, 2160×2880) y fotogramas fijos: 5 veces en reposo, 8 con otros tres codificadores a la vez y 8 más con pausas de hasta 3 s | Idéntico |

**Lo que indican los vídeos que sí salieron distintos** (pruebas 9, 10, 13, 14, 24, 29 y 38): los paquetes difieren por tramos, y cada tramo acaba en el fotograma 59 o al final del vídeo. El 60 es el fotograma clave, donde el codificador empieza de cero. Un vídeo que llega tarde no tendría por qué respetar esa frontera.

- Apunta al **codificador de vídeo del Mac**, no al dibujo. No está demostrado: haría falta capturar un caso con los fotogramas de entrada guardados.
- La hipótesis de la búsqueda de vídeo que llega tarde pierde fuerza, pero tampoco queda descartada.
- Para quien necesite una repetición exacta, la secuencia PNG no pasa por el codificador.

## Límites

- El lanzador mira el puerto al arrancar. Si otro programa abre después `::1` en el mismo puerto, Chrome puede ir a él.
- Por el código, en pausa y con la estela ya formada, mover un mando sigue sin verse hasta reproducir, como antes.
- El mapa de la vista previa se calcula a menos resolución que el del export, así que la niebla puede variar algo de intensidad. Es así por diseño.

# Orbe XY (idea-13)

Una capa nueva: la figura de un osciloscopio XY envuelta en una esfera. La línea lleva la onda real de la canción, sin enganchar ningún mando.

![Órbita, Anillos y Vectorscopio](orbe.png)

## Decisión de Hugo (2026-12-28)

Las tres figuras propuestas, cambiables desde la propia capa, y poder importar un SVG como base.

## Cómo probarlo

1. En Capas, abre `◇ Forma` y elige **Orbe**.
2. Carga una canción y dale a reproducir: la línea vibra y la esfera gira una vuelta cada 8 compases.
3. Cambia **Figura**: Órbita, Anillos, Vectorscopio (canal izquierdo = X, derecho = Y) o SVG.
4. Con SVG, pulsa **Cargar SVG**. «Repetición X» e «Y» dicen cuántas copias rodean la esfera; con 1 y 1 sale una sola, grande. Sin SVG cargado se dibuja la Órbita.
5. Engancha **Onda del sonido**, **Distorsión** o **Tamaño** a los graves con su Sensibilidad.
6. Para el aspecto de los bocetos, pon color de línea y de fondo distintos y añade Bloom. Con una estela deja rastro como un osciloscopio antiguo.

## Cómo está hecho

- Es una forma más (`kind: 'orb'`), así que hereda modulación, LFO, keyframes, efectos, máscara, guardado y `.arproj` sin migración.
- Geometría pura en `src/shapes/orb.ts`; mandos y dibujo en `src/shapes/index.ts`.
- La onda sale de la canción decodificada en el instante exacto (`audioEngine.waveform`), no del analizador: la vista previa, el scrub y el export leen las mismas muestras.
- El giro automático va en compases y no se modula: una velocidad modulada daría saltos de vueltas enteras con cada golpe. Para girar con la música está el mando «Giro».

## Límites

- Hasta que la canción termina de decodificarse, la figura sale sin onda.
- En directo se usa lo que suena, en mono: el Vectorscopio pierde la diferencia entre canales.
- Con una sola copia de un SVG, la parte de atrás no baja del 70 % de opacidad (Hugo, 2026-12-29), aunque «Opacidad del fondo del orbe» esté más baja.
- Un SVG solo aporta trazados: los textos hay que convertirlos antes a curvas.
- Los textos de ayuda del cargador de SVG son ahora comunes con las Bolas («Sin SVG cargado.»).

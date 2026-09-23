# Registro de uso de IA — TFG

Registro de cada uso de inteligencia artificial en el Trabajo Fin de Grado, para poder redactar al
final el capítulo **12.15 "Declaración de usos de IA"** de la memoria sin reconstruir nada de memoria.

## Por qué existe

La guía docente del TFG del curso 2026-27 (apartado "Uso de Inteligencia Artificial") dice:

- El uso de IA **está permitido siempre que se declare en la memoria, para cada uno de los usos**,
  en el apartado correspondiente.
- **Cada herramienta tiene que estar incluida en las fuentes** (bibliografía, en APA).
- En el apartado de reconocimiento de uso de IA hay que incorporar **el uso, los prompts, la sección
  y la fecha**.
- **Si se detecta uso de IA sin la debida declaración, el trabajo se considera plagio** y queda
  sujeto a las sanciones de una falta grave.

Guía y resúmenes en el repo compartido de clases:
`asignaturas/Trabajo_Fin_de_Grado/material/entregas_y_evaluacion.md` (sección "Uso de inteligencia
artificial") y `Guia_docente_TFG_26-27.pdf`. Referencia para citar IA en APA 7:
https://guides.library.uq.edu.au/referencing/apa7/artificial-intelligence

## Cómo se rellena

- **Una fila por sesión o tarea con IA, el mismo día.** Cubre todo el TFG: el software de este repo y
  también la memoria, el branding y las piezas que se trabajen desde el repo UDIT.
- **Herramienta**: nombre y versión o modelo (por ejemplo, "Claude Code — Claude Opus 5").
- **Finalidad del uso**: qué se le pidió en una frase (implementar, depurar, revisar, redactar,
  investigar…).
- **Sección/Tarea**: la parte del TFG afectada, con el nombre que tendrá en la memoria cuando se sepa
  (por ejemplo, "12.11.5 Presentación del producto — motor de render").
- **Prompt**: el encargo inicial literal y los giros relevantes. En sesiones largas, un resumen fiel
  y la referencia al transcript.
- **Fecha**: AAAA-MM-DD.

Tabla con el formato de la adenda del Departamento de Audiovisual y Creación Gráfica:

| Herramienta | Finalidad del uso | Sección/Tarea | Prompt | Fecha |
|---|---|---|---|---|
| Claude Code — Claude Opus 5 (1M) | Recuperación del contexto de una sesión que se bloqueó; stems: cliente del worker de separación (`stemsClient.ts`) con remuestreo a 44,1 kHz —detectado que `decodeAudioData` entrega a la tasa del equipo y el modelo exige la de entrenamiento—, worker de espectrograma con varias pistas por clave, banco de pruebas en el panel de audio para escuchar cada instrumento por separado, tests unitarios y un test end-to-end (escrito, pendiente de correr); registro de la verificación pendiente en el plan y la memoria | Software — bloque E (punto 11, stems); documentación (`docs/SPIKE-STEMS.md`, `ROADMAP.md`, memoria del proyecto) | «Estaba en un chat de este repositorio […] se ha bugueado y no puedo usar ese chat. No quiero que perdamos nada de contexto», con el último mensaje de esa sesión pegado. Decisiones de Hugo: seguir con el cliente de stems, probar solo escuchando en la app, los cuatro stems de golpe, botón en el panel de audio; después «guárdalo en el plan esta tarea de revisar que funcione». Transcript de la sesión del 2026-09-20/22 | 2026-09-22 |
| Claude Code — Claude Opus 5 (1M) | Estudio de viabilidad y planificación con Hugo de la forma «SVG» del efecto Bolas; implementación: saneado de SVG, rasterizado en la tira de glifos, mando «Color» (Imagen / A elegir), control de importación en el panel, espera del export, tests unitarios y de extremo a extremo | Software — efecto Bolas (idea nueva, fuera del plan); documentación (`ROADMAP.md`, memoria del proyecto) | «La idea es que el efecto bolas pueda ser bolas, caracteres o svg importado […] Investiga la viabilidad y lo añades ya como nuevo feature». Decisiones de Hugo: color a elegir con un mando, uno o varios SVG repartidos, tag `v0.22` antes. Transcript de la sesión del 2026-09-22 | 2026-09-22 |
| Claude Code — Claude Opus 5 (1M) | Entrevista de decisiones e implementación de «Distorsión» en las capas de trazado: ruido de valor determinista sobre la línea muestreada, en los dos ejes, con variante suave y angular, fase enganchable a un LFO y costura sin salto en los trazados cerrados; tests unitarios y end-to-end | Software — trazados (idea nueva, fuera del plan); documentación (`ROADMAP.md`) | «Me gustaría añadir un parámetro en la edición de los trazados, algo parecido a suavizado pero mucho más fuerte, distorsión algo así; la idea es distorsionarlo bastante». Decisiones de Hugo sobre cuatro preguntas: los dos tipos en un mando, la fase a mano (sin tiempo en las formas), distorsionar antes del recorte y tope alto (±100 %). Transcript de la sesión del 2026-09-22/23 | 2026-09-23 |
| Claude Code — Claude Opus 5 (1M) | Análisis de encaje y entrevista de decisiones sobre una capa nueva de degradado (tipos de Photoshop e Illustrator, qué parámetros reaccionan al audio y cómo, área, presets); implementación completa a petición de Hugo en la misma sesión: modelo del documento y migración v22, registro de mandos y degradados de fábrica, shader de los cinco tipos pintado en una textura propia, acciones del store, sección del panel, tests unitarios y end-to-end | Software — idea nueva, fuera del plan; documentación (`ROADMAP.md`) | «Un tipo de capa sea una capa de degradado y que podamos elegir tipo de degradado, elegir colores, que sean audioreactivos todos los parámetros, inspírate en los estilos de degradado de Adobe». Hugo aceptó las seis recomendaciones y después pidió «hazlo ahora, sé que nos saltamos el plan, y déjalo como terminado». Transcript de la sesión del 2026-09-22 | 2026-09-22 |
| Claude Code — Claude Opus 5 (1M) | Arranque de la parte no software del TFG: entrevista por rondas para fijar el orden de trabajo (vocabulario y teoría primero, competencia después, branding al final); inventario del estado real de la memoria académica contra la guía docente (4 apartados de 18 escritos); y redacción del plan académico y de su aparato de investigación — glosario de términos de interfaz con sus fuentes, rejilla fija de diez casillas para analizar interfaces, guion de captura de aplicaciones de escritorio y panorámica de ~30 competidores con el criterio de los tres filtros | Memoria y branding (hub UDIT: `plan_memoria.md`, `investigacion/glosario_interfaz.md`, `investigacion/rejilla_analisis.md`, `investigacion/guion_captura.md`, `investigacion/panoramica_competencia.md`, `investigacion_ui.md`, `trabajos/Memoria_y_Branding/ideas.md`) | «Dime con qué puedo avanzar en la parte de branding, todo lo que no sea software: investigación, competidores, teoría de interfaces de usuario. Lee el plan, la guía docente y los documentos del TFG, y generamos un plan». Después, las respuestas a tres rondas de preguntas. Transcript de la sesión del 2026-09-20 | 2026-09-20 |
| Claude Code — Claude Opus 5 (1M) | Cierre del spike de stems: descarga y medición de los modelos ONNX de MDX-Net Track A en el navegador (tiempos en WASM y WebGPU) y verificación de la licencia de los pesos; corrección de un fallo del editor de trazados (selector de Zustand que bloqueaba la pluma) detectado al correr el test end-to-end; procesado de cuatro notas de Notion e investigación asociada (técnica de tablero «crossmix», librerías de iconos libres y cómo se hace un sistema de iconos variable, fuentes audiovisuales para la investigación de interfaces, comparación Notion/Obsidian) | Software — bloque E (punto 11, stems) y trazados; branding y memoria (hub UDIT: `crossmix.md`, `iconografia.md`, `investigacion_ui.md`, `notion_vs_obsidian.md`) | «Procesa todas las ideas rápidas que te he dejado, ordénalas en el plan, comprende, pregúntame lo que necesites, guárdalas en el plan según prioridad y coste». Antes, en la misma sesión: seguir con trazados y con stems, investigando vías open source. Transcript de la sesión del 2026-09-20 | 2026-09-20 |
| Claude Code — Claude Opus 5 (1M) | Revisión del estado del plan y de las notas de Notion; traducción al inglés de todos los comentarios y JSDoc del código fuente (130 ficheros, ~5.900 líneas), en 24 commits verificados con la suite de tests, el type-check y el linter; medición del alcance de la fase pendiente (identificadores) y registro de la decisión de aparcar la limpieza profunda | Software — bloque C del plan (punto 6, «pasar el código al inglés»); documentación (`ROADMAP.md`, memoria del proyecto) | «Léeme el plan, dime en qué punto estamos, qué hemos hecho últimamente y con qué podemos seguir»; después «qué me recomiendas» y «sigue» sobre el paso del código al inglés. Al final, decisión de Hugo de aparcar la limpieza profunda hasta que el software esté mucho más avanzado. Transcript de la sesión del 2026-09-20 | 2026-09-20 |
| Claude Code — Claude Opus 5 | Trabajo autónomo sobre el plan de software, con tests y commits por funcionalidad: onda senoidal, retardo escalonado en Duplicar, selector de efectos, export a disco, presets 4K, abstracción FrameSink, auditoría de dependencias, tramos de las capas, keyframes, editor visual de LFO, spikes de mapa de profundidad y de stems, vuelta fluida del ping-pong, editar texto en el lienzo, trazados con la pluma, latencia del equipo de salida, mapa de profundidad para fotos y para vídeo (un mapa por fotograma) con cuatro efectos nuevos, carriles de keyframes por mando, y el catálogo (efecto «Repujado» y descarte razonado del desenfoque del fondo) | Software (Fase 3 y bloques A-G del plan); documentación técnica (`docs/AUDITORIA-DEPENDENCIAS.md`, `docs/SPIKE-*.md`) | «Avanza con todo lo que puedas del plan, sin miedo […] Si dudas en algo no pares, lo dejas pendiente pero sigue». Decisiones tomadas sin Hugo anotadas en `ROADMAP.md` para validar. Transcript de la sesión del 2026-09-18/19 | 2026-09-19 |
| Claude Code — Claude Opus 5 | Revisar el estado del plan, integrar en `ROADMAP.md` el plan de software del TFG y las notas de Notion, estimar costes; implementar la selección con clic en el lienzo (modelo Figma), la sensibilidad bipolar y el vídeo de ida y vuelta, con sus tests | Planificación del software; editor — colocar capas en el lienzo | «Dime en qué parte estamos del plan, qué ideas nuevas se pueden implementar ya y cuáles hay que introducir en el plan; siguientes pasos, costes y tiempos». Después: volcar `plan_software.md` al roadmap, correr `notas-tfg`, y que el marco de selección siga a la capa en la que se hace clic (clic en vacío deselecciona, grupos con doble clic). Después: revisar todas las ideas rápidas de Notion, inventario completo de pendientes, sensibilidad en los dos sentidos, bucle de vídeo de ida y vuelta y randomizer por efecto, con sus tests; commits en los dos repos. Transcript de la sesión del 2026-09-18 | 2026-09-18 |

## Pendiente: sesiones anteriores al 2026-09-14

El proyecto se empezó el 2026-07-27 (primer commit) y ya lleva trabajo hecho con Claude Code que
todavía no está en la tabla. Se puede reconstruir a partir de:

- Los transcripts de Claude Code de este Mac, en
  `~/.claude/projects/-Users-hugorodriguezortega-Projects-clients-audioreactive/` (5 sesiones a
  2026-09-14), y los del otro Mac en su propio `~/.claude/projects/`.
- El historial de git (`git log`) para fechar cada bloque de trabajo.

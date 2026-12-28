# Auditoría de audioreactive (2026-12-27)

## Veredicto

La base es buena: tipos estrictos sin errores, lint limpio, 555 tests unitarios en verde y 62 de 63 tests de navegador. Tu amigo tiene razón en tres cosas: hay fallos que pierden trabajo o congelan el lienzo, el render hace mucho trabajo que no hace falta y dos archivos concentran demasiado.

| Área | Nota | En una frase | Detalle |
|---|---|---|---|
| Bugs y datos | 5/10 | Se puede perder trabajo sin aviso | 12-bugs-datos.md |
| Render y GPU | 6/10 | Va bien con pocas capas y no escala | 10-render.md |
| Audio y export | 6/10 | El export puede salir distinto de la preview sin avisar | 11-audio-export.md |
| Interfaz | 6/10 | Teclado, errores y accesibilidad flojos | 15-interfaz-producto.md |
| Arquitectura | 6/10 | Ordenado por dentro, pero con dos gigantes sin tests | 14-arquitectura.md |
| Peso y stack | 7/10 | El stack es correcto; sobran MB y falta CI | 13-peso-stack.md |

Las notas son mi valoración, no una medida.

## Rendimiento medido

Mac M4 Pro, ms por fotograma (60 fps = 16,7 ms; 30 fps = 33 ms). Cada capa: imagen 1080p con Difuminar y RGB split. Datos en `bench-base.json`, se repite con `node scripts/bench.mjs`.

| Capas | 1080p | 1080p con CPU ×4 más lenta | 4K | 4K con CPU ×4 |
|---|---|---|---|---|
| 1 | 3,9 | 8,4 | 17,2 | 29,3 |
| 5 | 9,0 | 15,0 | 48,4 | 76,1 |
| 10 | 15,5 | 27,4 | 96,6 | 138,1 |
| 20 | 41,0 | 76,0 | 185,5 | 255,7 |

- Efectos más caros (una capa, 1080p; sin efectos son 2,4 ms): Glow 21,5 · Bloom 11,2 · Tilt shift 6,8 · Zoom blur 6,5 · God ray 6,3. El resto, entre 3 y 6.
- Difuminar cuesta 4,9 ms, no los 37 ms que dice el ROADMAP.
- Memoria JS estable tras crear y borrar 200 capas (35 → 34 MB). La memoria de GPU no se ha medido.
- Límites de la medida: solo se frena la CPU; la GPU de un MacBook Air es bastante más lenta que la del M4 Pro, así que en un Air irá peor. Los efectos de profundidad se midieron sin mapa.

## Qué está verificado

- **Reproducido en navegador por mí:** BUG-1 (tras borrar, deshacer y recargar, la capa vuelve sin imagen) y REN-1 (cambiar de formato con una máscara deja el lienzo en 0 fotogramas).
- **Reproducido con sondas en Node por los auditores:** BUG-2, BUG-3, ARQ-1, ARQ-2, ARQ-3, AUD-4, AUD-10.
- **Comprobado solo leyendo código:** todo lo demás. Cada arreglo llevará un test que falle antes, y ahí se confirma o se descarta.

## Oleadas propuestas

Tamaño: S pequeño, M medio, L grande.

### Oleada 1: bugs y pérdida de trabajo

| ID | Qué pasa | Gravedad | Tam. |
|---|---|---|---|
| BUG-1 (=UI-1) | Borrar y deshacer pierde la imagen o el vídeo al recargar | Crítica | S |
| REN-1 | Cambiar de formato con máscara congela el lienzo | Crítica | S |
| BUG-2 (=UI-2) | Si falla el guardado, no avisa | Crítica | M |
| REN-9 | Una sola excepción detiene el lienzo para siempre | Alta | S |
| REN-8 | El recorte se queda con la máscara anterior | Alta | S |
| BUG-3 | Un proyecto que no abre se sobrescribe | Alta | S |
| BUG-4 a BUG-9 | Dos pestañas, pegar entre proyectos, versiones nuevas, `.arproj` truncados, cierre rápido | Alta/media | M |
| ARQ-1, 2, 3 | Velocidad de vídeo y audio en formas, textos y degradados se descuadran | Alta | S |
| AUD-1, 6 | Se analiza la canción equivocada al cambiarla | Alta | S |
| AUD-2, 3, 5 | Export colgado, fotogramas equivocados o sin efectos, sin aviso | Alta | M |
| AUD-4, ARQ-5 | El export no parte de cero: dos exports pueden salir distintos | Alta | M |
| UI-3, 4, 5 | ⌘Z y Espacio mueren tras un deslizador; no se puede teclear el tamaño; soltar un archivo | Alta | S |

#### Estado de la oleada 1 (2026-12-27): hecha en la rama `auditoria`, sin fusionar

- Arreglado todo lo de la tabla, en cuatro commits (`1626fdd`, `b15b44d`, `b255245`, `552bb92`). BUG-5 en su forma mínima: al cambiar de proyecto se vacía el portapapeles con capas de archivo, en vez de copiar el archivo.
- Comprobación: 555 tests unitarios y 65 de 66 pruebas de navegador (falla `bolas-svg`, que ya fallaba). Los dos golden pasan.
- Sin test propio: AUD-1, AUD-2, AUD-4, AUD-5, AUD-6 y el límite de espera de los saltos de vídeo.
- Dos tests cambian su expectativa: `golpes` (la rampa ya no depende de estado heredado) y `profundidad-guardada` (el mapa de una capa borrada se elimina al reabrir).
- Quedan: BUG-9 (cambios mientras se abre un proyecto), BUG-10, los BUG medios restantes y que la segunda pestaña pueda tomar el control.
- Rendimiento: sin regresión medible. Fila de 10 capas a 1080p con CPU ×4, antes y después alternados: mediana 28,4 y 29,7 ms, rangos solapados (21 a 35 ms en ambos). La medida tiene un ruido de ±20 %.

### Oleada 2: rendimiento

| ID | Qué se hace | Gravedad | Tam. |
|---|---|---|---|
| REN-4, REN-14 | No pagar efectos en valor neutro ni capas invisibles | Alta | S |
| REN-2 | Que la calidad «Baja» abarate de verdad | Alta | M |
| REN-3 | No redibujar si nada cambia | Alta | M |
| REN-7 | Caché de capas estáticas | Alta | L |
| REN-6 | Fusionar ajustes de color seguidos | Alta | L |
| REN-11 | Abaratar Glow (21,5 ms medidos) | Media | M |
| AUD-7 | Memoria en canciones largas | Alta | M |
| UI-11, 12, 13 | Menos repintados de React y menos serialización | Media | M |

#### Estado de la oleada 2 (2026-12-27): primera parte hecha, sin fusionar

Medido con `node scripts/bench-waste.mjs` (10 capas a 1080p, M4 Pro), antes y después:

| Caso | Antes | Después |
|---|---|---|
| Difuminar a fuerza 0 | 24,2 ms | 8,3 ms |
| Capas con opacidad 0 | 29,1 ms | 7,4 ms |
| Dibujos por segundo en pausa | 43 | 10 |

- Hecho: REN-4, REN-14, REN-13 (solo los vídeos con el ojo apagado), REN-3 (en reposo baja a 10 fps en vez de dejar de dibujar) y UI-13.
- Descartado con datos: REN-2 (la calidad «Baja» sí abarata los filtros: 29,5 frente a 9,1 ms) y UI-12 (reproducir cuesta 13 ms de script por segundo, con el motor incluido).
- Pendiente: REN-6, REN-7, AUD-7 y UI-11 (13 ms de script por cambio al arrastrar, en modo desarrollo). REN-11 (Glow) cambia el aspecto y necesita el visto bueno de Hugo.
- Se corrige `trail-order`: su pixelado nunca se aplicaba.

- Segunda parte: REN-11 resuelto como efecto aparte, «Resplandor rápido» (12,7 frente a 4,4 ms, una capa a 1080p; halo más suave, sin el filo del original).
- Descartada la fusión de color (REN-6): ahorra unos 0,5 ms por capa y solo con los tres ajustes seguidos.
- Aplazada la caché de capas quietas (REN-7): exige reorganizar el árbol de vistas y los fotogramas de referencia no detectarían una imagen sin actualizar.

### Oleada 3: peso, licencia y arranque

| ID | Qué se hace | Ganancia | Tam. |
|---|---|---|---|
| PES-1 | **Decidir si el repo debe ser público** (hoy lo es, con `.claude/memory` dentro) | Privacidad | S |
| PES-2 | Meter licencia, código y avisos de terceros en el zip | Cumplir GPL | S |
| PES-3 | Modelos de stems en fp16 (falta escucharlos) | −59 MB | M |
| PES-5 | Un solo ONNX Runtime | −21,6 MB | M |
| PES-4, 16 | CI y lanzador de tests que no pare al primer fallo | Fiabilidad | S |

#### Estado de la oleada 3 (2026-12-27): hecha en parte

- Hecho: PES-2 (el paquete lleva `LICENSE.txt`, `NOTICE.txt` y `SOURCE.txt`), PES-4 (CI en `.github/workflows/check.yml`, sin estrenar), PES-16 (`pnpm test:e2e` ya no para en el primer fallo), PES-5 (un solo ONNX Runtime, 21,9 MB menos) y Vite actualizado a 8.4 por un aviso crítico.
- Comprobado: el paquete se genera, arranca y abre sin errores; el modelo de profundidad funciona con el runtime único.
- Pendiente: PES-3 (modelos en fp16, hay que escucharlos), PES-7 (script para bajar modelos) y PES-8 (puerto del lanzador; cambiarlo ocultaría los proyectos ya guardados, decide Hugo). PES-1: el repositorio sigue público por decisión de Hugo.

### Oleada 4: estructura

`VisualEngine.ts` en 9 pasos, `useStore.ts` por dominios, `App.css` y `EffectsPanel.tsx` en piezas (ARQ-8 a 20). Antes, un registro de tipos de capa (ARQ-12), que además abarata el emisor de partículas y Secuencia.

#### Estado de la oleada 4 (2026-12-27): hecha en parte

- Hecho: `App.css` dividido en `src/styles/` (el CSS compilado es idéntico byte a byte); de `useStore.ts` salen `nodeFactory`, `preferences` y `modSource`, y del motor `mediaElements`.
- `EffectsPanel.tsx` pasa de 1.813 a 442 líneas, con las secciones de capa y los mandos en archivos propios.
- Del motor salen además `timeMaps` y `signals` (3.775 a 3.286 líneas). `useStore.ts` pasa de 2.331 a 958, con los tipos en `appState.ts` y las acciones de mandos en `controlActions.ts`.
- Comprobado con un proyecto creado en la versión anterior (foto, forma, texto, 12 efectos y audio): abre igual y el vídeo exportado difiere 0,06 sobre 255 de media, con el mismo audio.
- Pendiente: cámaras, vídeo, eco y vista dentro de `VisualEngine.ts`. Solo mejora el mantenimiento.

### Oleada 5: inglés

Identificadores, archivos y tests en inglés, y diccionario `en`/`es` para unos 1.000 textos (ARQ-22 primero: los tests buscan texto en español).

#### Estado de la oleada 5 (2026-12-27): interfaz hecha

- Hecho: interfaz en inglés por defecto con selector a español (`src/i18n/`). Un test comprueba que cada texto tenga su traducción con los mismos huecos.
- Traducidos también el lanzador, las instrucciones del paquete (`README.txt`) y la página de diagnóstico.
- Pendiente: identificadores, nombres de archivo, tests y documentos internos en inglés. Conviene que alguien revise el inglés en pantalla.

## Además

- AUD-8 y AUD-13 hechos: durante el export por fotogramas un diálogo modal bloquea la edición (grabar en directo no se bloquea).
- BUG-9 y BUG-10 hechos: guardar, renombrar y borrar ya no se pisan, y lo editado mientras se abre un proyecto se guarda (`tests/e2e/guardado-concurrente.mjs`).
- AUD-7 en parte: el análisis no retiene canciones anteriores, exportar la canción entera no la duplica y medir la sonoridad no crea dos copias temporales. Siguen las pistas separadas en memoria.
- `duplicar-retardo` y `bolas-svg` fallaban por los propios tests, ya corregidos. Última batería: 67 de 67 y los dos golden idénticos.

## Comprobación con proyectos reales (2026-12-28)

- 46 proyectos `.arproj`, 4 s de vídeo en la versión anterior y en la fusionada: 33 idénticos y 9 con una diferencia media de 1 sobre 255 como mucho.
- En el proyecto con más diferencia que se repitió, la versión anterior contra sí misma ya da 1,4 a 1,5; la nueva contra sí misma da 0.
- Fallo anterior a la auditoría, corregido: exportar antes de que se midiera el volumen de la canción daba otro vídeo (`tests/e2e/export-loudness.mjs`).
- `P3_unificado` y `P3_unificado_oscuro`, dos exports por versión: la anterior contra sí misma da 0,53 y 0,78; la nueva contra sí misma, 0; entre versiones, 1,05 y 1,32. A simple vista son iguales. El 3,8 de la primera pasada no se repite.
- `directo1` y `directo2` solo tienen capas de cámara: el export por fotogramas está desactivado a propósito y sin cámaras no queda nada que comparar.
- Corregido: la primera separación de stems en desarrollo recargaba la página (Vite optimizaba `onnxruntime-web` al vuelo). Era el fallo intermitente de `stems-modulacion`.
- Batería desde caché vacía: 557 unitarios, 68 de 68 de navegador y los dos golden idénticos.

## Limitaciones y escalabilidad

- 4K en tiempo real no es viable hoy a partir de 2 o 3 capas con efectos; el export sí puede.
- Los proyectos viven en el navegador (IndexedDB): un perfil o puerto distinto los «esconde» (PES-8).
- Añadir un tipo de capa toca unos 10 archivos (ARQ-12).
- Tauri y WebGPU no compensan antes de la entrega.

## Ideas (no se implementan sin tu OK)

Una pieza en varios formatos · bloquear y aislar capas · marca de «escucha al sonido» en cada mando · guías y alinear · bucle perfecto por compases y GIF · zoom en la línea de tiempo · paleta del proyecto · panel de atajos · versiones con nombre · aviso de destellos. Detalle en 15-interfaz-producto.md.

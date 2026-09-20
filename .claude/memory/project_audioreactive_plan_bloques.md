---
name: project_audioreactive_plan_bloques
description: El plan de software del TFG por bloques A-G (2026-09-18) — qué hay, qué está hecho, cuánto cuesta, qué no cabe y las decisiones de Hugo que lo fijan.
metadata:
  type: project
---

El **18 de septiembre de 2026** se volcó el plan de software del TFG (`plan_software.md` del hub UDIT) en **«Por dónde seguir»** de `ROADMAP.md`, con costes medidos contra el código. El detalle vive allí; esto es lo que no hay que perder de vista entre sesiones.

**Bloques (estado a 2026-09-19, tras la noche autónoma):**

- **A · barato y visible**: ~~sample pack~~ (aparcado), ✅ ping-pong (con ✅ vuelta fluida en la vista previa: copia al revés del tramo), ✅ selector de efectos con 7 categorías e iconos Feather. Bloque cerrado.
- **B · modulación**: ✅ retardo escalonado en Duplicar (anillo propio de la ENTRADA del filtro, no el del Echo), ✅ randomizer, ✅ sensibilidad bipolar, ✅ onda senoidal. Bloque cerrado.
- **C · deuda**: ✅ auditoría de dependencias (`docs/AUDITORIA-DEPENDENCIAS.md`) y ✅ los ~5.900 comentarios traducidos. **APARCADO el 2026-09-20 por Hugo**: los ~250 identificadores, `rescateAudio.ts`, `estadoSalida` y las variables de los e2e esperan a que el software esté mucho más avanzado, y el bloque deja de ser requisito de la Entrega 1. La huella de IA se limpia justo antes de publicar, con el uso ya declarado en `USO-IA.md`.
- **D · Fase 3**: ✅ tramos de las capas (cortes secos), ✅ keyframes v1 (base animada, rombo, auto-key, curvas, arrastre en la línea de tiempo), ✅ editor visual de LFO («Dibujada a mano»), ✅ trazados con la pluma (recorte audio-reactivo, sin tiradores), ✅ editar texto en el lienzo (cuadro flotante; falta el cursor sobre los glifos). ✅ carriles por mando. Bloque D cerrado salvo detalles (copiar keyframes entre capas, tiradores de Bézier, el cursor sobre los glifos del texto).
- **E · spikes**: ✅ los dos resueltos (`docs/SPIKE-DEPTH-MAP.md`, `docs/SPIKE-STEMS.md`). **Depth map implementado entero** el 2026-09-19 con Depth Anything V2 Small (Apache-2.0). **Stems con MDX-Net Track A** (pesos CC BY 4.0), no Spleeter ni Demucs: el paso 2 está commiteado el 2026-09-20 (`stft.ts`, `stemModels.ts`, `stems.worker.ts`) y queda el paso 3, 4-6 h. Hugo sigue sin juzgar la calidad de la profundidad con su material.
- **F · escritorio y export**: ✅ presets 4K (el tamaño a mano ya lo admitía; H.264 4K funciona porque mediabunny elige el nivel), ✅ export offline a disco según se codifica, ✅ abstracción `FrameSink`. Quedan Tauri, export del directo (13b, «más adelante»), carpeta por proyecto, i18n y empaquetado.
- **G · rendimiento**: fusión y caché de filtros, golpe por flujo espectral en vivo, por hacer.

**Todo suma ~230-370 h y NO cabe**: hasta el 2027-04-26 hay ~370 h de TFG en total a 12 h/semana, y parte va a memoria y branding. Entran A-D; E se resuelve hecho o descartado; de F, FrameSink + Tauri, 4K y export a disco. Lo demás de F, a «post-TFG» en la memoria.

**Decisiones de Hugo del 2026-09-18:**

- Los **keyframes animan cualquier parámetro**, no solo la sensibilidad → entran como `{ kind: 'keyframes' }` en la unión `Modulation`.
- **Sensibilidad bipolar** (−600…+600 %, cero en el centro), no un botón «Invertir». «Fuerza» se queda como está: bajarla con el golpe ya se hace con sensibilidad negativa.
- **Randomizer** = un bloque por efecto (cada cuánto, cuánto, saltar/deslizar); cada mando sortea lo suyo sobre su modulación. Hecho el 2026-09-18.
- **Export del directo**: opción «grabar la toma y renderizar después» (13b), **para más adelante**.
- **Seleccionar con clic en el lienzo** al estilo Figma (ver [[project_audioreactive_lienzo_directo]]).
- Sample pack aparcado: no le aporta.
- **Decisiones que tomé sin Hugo el 2026-09-19 (pendientes de validar):** los keyframes animan el VALOR BASE (la modulación se suma encima), no son una fuente de `mod`; los tramos van en segundos con imán al pulso por defecto (⌥ libre) y solo se ve el de la capa seleccionada; las siete categorías de efectos; el retardo de Duplicar va por columnas o filas, con tope de 5 pasos.

**Why:** Hugo pidió guardar en memoria el plan por bloques; los costes y lo que no cabe son lo que hace falta para decidir el siguiente paso sin reabrir el análisis.

**How to apply:** al retomar, entrar por «Por dónde seguir» de `ROADMAP.md`. Al cerrar un punto, marcarlo en `ROADMAP.md` **y** en `plan_software.md` (ver [[project_audioreactive_reparto_repos]]), y corregir aquí las horas si cambian mucho. Lo siguiente: spikes del Bloque E (depth map, stems) o Bloque G; los trazados y editar texto en el lienzo son las partidas grandes que quedan del D.

Relacionado: [[project_audioreactive_roadmap]], [[project_audioreactive_tfg_decisiones]].

---
name: project_audioreactive_plan_bloques
description: El plan de software del TFG por bloques A-G (2026-09-18) — qué hay, qué está hecho, cuánto cuesta, qué no cabe y las decisiones de Hugo que lo fijan.
metadata:
  type: project
---

El **18 de septiembre de 2026** se volcó el plan de software del TFG (`plan_software.md` del hub UDIT) en **«Por dónde seguir»** de `ROADMAP.md`, con costes medidos contra el código. El detalle vive allí; esto es lo que no hay que perder de vista entre sesiones.

**Bloques (horas a 2026-09-18):**

- **A · barato y visible** (11-16 h): ~~sample pack~~ (aparcado por Hugo), ✅ ping-pong de vídeo, organizar efectos + iconos (Feather). 2b: vuelta fluida en la vista previa (6-10 h, solo si molesta).
- **B · modulación** (13-22 h): retardo escalonado en Duplicar (reusar el anillo del Echo), ✅ randomizer por efecto, ✅ sensibilidad en los dos sentidos, distorsión por onda senoidal.
- **C · deuda** (16-28 h): código al inglés (una pasada, nunca a medias), huella de IA + auditoría de dependencias (limpiar ≠ ocultar: el uso se declara en `docs/USO-IA.md`).
- **D · Fase 3** (72-120 h): duración de capas y cortes secos, keyframes + timeline + editor de LFO, trazados, editar texto en el lienzo.
- **E · spikes** (31-43 h): depth map (reabierto el 2026-09-15), stems. «Descartado por escrito» también es un resultado válido.
- **F · escritorio y export** (73-114 h): FrameSink + Tauri, 4K, export offline a disco, export del directo (13b), carpeta por proyecto, i18n, empaquetado open source.
- **G · rendimiento** (16-26 h): fusión y caché de filtros, golpe por flujo espectral en vivo + latencia.

**Todo suma ~230-370 h y NO cabe**: hasta el 2027-04-26 hay ~370 h de TFG en total a 12 h/semana, y parte va a memoria y branding. Entran A-D; E se resuelve hecho o descartado; de F, FrameSink + Tauri, 4K y export a disco. Lo demás de F, a «post-TFG» en la memoria.

**Decisiones de Hugo del 2026-09-18:**

- Los **keyframes animan cualquier parámetro**, no solo la sensibilidad → entran como `{ kind: 'keyframes' }` en la unión `Modulation`.
- **Sensibilidad bipolar** (−600…+600 %, cero en el centro), no un botón «Invertir». «Fuerza» se queda como está: bajarla con el golpe ya se hace con sensibilidad negativa.
- **Randomizer** = un bloque por efecto (cada cuánto, cuánto, saltar/deslizar); cada mando sortea lo suyo sobre su modulación. Hecho el 2026-09-18.
- **Export del directo**: opción «grabar la toma y renderizar después» (13b), **para más adelante**.
- **Seleccionar con clic en el lienzo** al estilo Figma (ver [[project_audioreactive_lienzo_directo]]).
- Sample pack aparcado: no le aporta.

**Why:** Hugo pidió guardar en memoria el plan por bloques; los costes y lo que no cabe son lo que hace falta para decidir el siguiente paso sin reabrir el análisis.

**How to apply:** al retomar, entrar por «Por dónde seguir» de `ROADMAP.md`. Al cerrar un punto, marcarlo en `ROADMAP.md` **y** en `plan_software.md` (ver [[project_audioreactive_reparto_repos]]), y corregir aquí las horas si cambian mucho. Lo siguiente del Bloque B es el retardo escalonado en Duplicar.

Relacionado: [[project_audioreactive_roadmap]], [[project_audioreactive_tfg_decisiones]].

---
name: project_audioreactive_reparto_repos
description: Reparto fijado por Hugo el 2026-09-18 — en audioreactive se trabaja el código; en el hub UDIT, el plan, la memoria y el branding. Los dos planes van a la par.
metadata:
  type: project
---

El **18 de septiembre de 2026** Hugo fijó cómo se reparte el TFG entre los dos repositorios:

- **`audioreactive`** (este repo, sesión `tfg`): código y software. Aquí vive `ROADMAP.md`.
- **Hub UDIT** (`~/Projects/clients/udit/`, `01_Asignaturas/Trabajo_Fin_de_Grado/`): el plan, la
  memoria escrita y el branding. El plan de software lo decide
  `plan_software.md`; el calendario, la página de Notion **PLAN TFG**.

**Los dos planes tienen que ir a la par.** `plan_software.md` decide qué se hace y en qué orden;
`ROADMAP.md` («Por dónde seguir») lo lleva al código con costes reales.

**Why:** Hugo quiere separar la parte académica de la técnica sin que los dos documentos se
contradigan. El primer volcado (2026-09-18) ya encontró dos puntos del plan que el código
desmentía: el LFO suavizado ya existía y el export ya preguntaba códecs.

**How to apply:**

- Si al mirar el código cambia una estimación o sale que algo ya estaba hecho, corrígelo en
  **los dos** ficheros, no solo en `ROADMAP.md`.
- Al cerrar un bloque, márcalo también en `plan_software.md`.
- Con `notas-tfg`, procesa desde aquí solo la rama **Software** de Notion. Competidores e Inspo
  (rama Branding) se trabajan desde la sesión de UDIT.

Relacionado: [[project_audioreactive_roadmap]], [[project_audioreactive_tfg_decisiones]].

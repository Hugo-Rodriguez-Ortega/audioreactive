---
name: project-audioreactive-uso-ia
description: Cada sesión que use IA para el TFG se apunta en docs/USO-IA.md; sin declarar, la guía lo considera plagio
metadata:
  type: project
---

Desde el 2026-09-14 existe `docs/USO-IA.md`, el registro de uso de inteligencia artificial del TFG.
Al terminar cualquier sesión de trabajo en este repo (y cualquier sesión de la memoria o el branding
en UDIT), se añade una fila con herramienta, finalidad, sección o tarea, prompt y fecha.

**Why:** la guía docente del TFG 2026-27 permite usar IA solo si se declara cada uso en la memoria
(capítulo 12.15, "Declaración de usos de IA"), con los prompts, la sección y la fecha, y con cada
herramienta en la bibliografía. Si se detecta IA sin declarar, el trabajo se considera plagio y falta
grave. Todo este proyecto se desarrolla con Claude Code, así que sin el registro no se podría redactar
esa declaración en abril. Hugo decidió montarlo el 2026-09-14.

**How to apply:** al cerrar una sesión, proponer la fila para `docs/USO-IA.md` antes del commit. Las
sesiones anteriores al 2026-09-14 siguen sin registrar: se reconstruyen desde los transcripts de
`~/.claude/projects/` de los dos Macs (ver [[project_audioreactive_dos_ordenadores]]) y el git log.
Calendario y normativa del TFG en `docs/ENTREGAS-TFG.md`; decisiones de cómo se lleva el TFG en
[[project_audioreactive_tfg_decisiones]].

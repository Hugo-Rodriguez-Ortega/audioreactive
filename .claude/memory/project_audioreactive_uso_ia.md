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

**La fuente de los prompts, asegurada el 2026-09-26.** Claude Code borraba los transcripts viejos:
en este Mac ya no queda nada anterior al 2026-09-06. Desde ese día `cleanupPeriodDays` vale 36500
en `~/.claude/settings.json` (copia del anterior en `settings.json.bak-2026-09-26`), y
`node scripts/uso-ia-copia.mjs` copia los transcripts de audioreactive y UDIT a
`~/Documents/TFG/uso-ia-transcripts/` (fuera de Git) y regenera `docs/uso-ia/sesiones.md`, un
índice con los prompts literales de cada sesión. Correrlo de vez en cuando; en el otro Mac, igual.
El registro retroactivo (fila X1 del Plan TFG) es una tarea **continua** por decisión de Hugo: se
rellena poco a poco y no se marca hecha antes de la Entrega 1 (2027-01-18). El hook de
SessionStart que lo haría solo se propuso y el clasificador lo bloqueó; lo decide Hugo.

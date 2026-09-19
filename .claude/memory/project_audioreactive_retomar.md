---
name: project_audioreactive_retomar
description: Qué espera a Hugo tras la sesión autónoma del 2026-09-19 (en el código no queda nada a medias).
metadata:
  type: project
---

**Estado al cortar (2026-09-19, cambio de cuenta por tokens):** todo commiteado en `main` de audioreactive; último tag `v0.17`. Suite verde (416 tests, e2e completa contra el 5173 de Hugo, golden sin cambios). UDIT `plan_software.md` sincronizado hasta la latencia del equipo (falta anotar ahí: profundidad para fotos y carriles).

**Carriles por mando: TERMINADOS** el 2026-09-19 (panel «Animación» encima del transporte: arrastrar mueve, ⌘ duplica, clic lleva la cabeza; e2e `keyframes-carriles.mjs`). No queda nada a medias en el código.

**Pendiente de Hugo (no hacer sin él):** stems (preguntar al hermano de Álvaro, probar con sus temas), profundidad en vídeo (ver calidad con sus fotos), código al inglés, Tauri, validar las decisiones tomadas sin él (anotadas en `ROADMAP.md` y en [[project_audioreactive_plan_bloques]]).

**Why:** la sesión se cortó a mitad de una funcionalidad; sin esto se perdería qué estaba hecho del store y qué falta de la interfaz.

**How to apply:** al retomar, leer esta ficha, `git log --oneline -25` y «Por dónde seguir» de `ROADMAP.md`. Antes de tocar stems, profundidad en vídeo, el paso del código al inglés o Tauri, preguntar a Hugo.

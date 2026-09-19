---
name: project_audioreactive_retomar
description: Dónde quedó el trabajo autónomo del 2026-09-19 y cómo retomarlo (carriles de keyframes a medias).
metadata:
  type: project
---

**Estado al cortar (2026-09-19, cambio de cuenta por tokens):** todo commiteado en `main` de audioreactive; último tag `v0.17`. Suite verde (416 tests, e2e completa contra el 5173 de Hugo, golden sin cambios). UDIT `plan_software.md` sincronizado hasta la latencia del equipo (falta anotar ahí: profundidad para fotos y carriles).

**A medias — carriles por mando (punto 9 del plan):** en el store ya están `patchTarget` (interno), `moveParamKey(target, from, to, copy?, coalesceKey?)`, `copyNodeKeys` y `copyKeyTime` en `store/keyframes.ts`. Falta:
1. Componente `ui/KeyframeLanes.tsx` encima de `<Timeline />` en `App.tsx`: una fila por mando animado de la capa seleccionada (etiqueta + pista con rombos), arrastrar rombo = `moveParamKey` pegado al pulso (⌥ libre, ⌘ duplica), clic = llevar la cabeza.
2. En `Timeline.tsx`, ⌘ al arrastrar un rombo → `copyNodeKeys` en vez de `moveNodeKeys`.
3. Tests unitarios de `copyKeyTime` y un e2e `keyframes-carriles.mjs`; registrar en `package.json`; ROADMAP fila 9 y memoria.

**Pendiente de Hugo (no hacer sin él):** stems (preguntar al hermano de Álvaro, probar con sus temas), profundidad en vídeo (ver calidad con sus fotos), código al inglés, Tauri, validar las decisiones tomadas sin él (anotadas en `ROADMAP.md` y en [[project_audioreactive_plan_bloques]]).

**Why:** la sesión se cortó a mitad de una funcionalidad; sin esto se perdería qué estaba hecho del store y qué falta de la interfaz.

**How to apply:** al retomar, leer esta ficha, `git log --oneline -20` y «Por dónde seguir» de `ROADMAP.md`; terminar los carriles y después preguntar a Hugo antes de lo pendiente suyo.

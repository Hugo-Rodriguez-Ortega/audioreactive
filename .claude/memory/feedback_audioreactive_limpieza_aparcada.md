---
name: feedback_audioreactive_limpieza_aparcada
description: La limpieza profunda (inglés, optimizar, i18n) dejó de estar aparcada el 2026-12-27; va por oleadas en la rama auditoria y Hugo elige cada una.
metadata:
  type: feedback
---

El 2026-09-20 Hugo aparcó la limpieza profunda. El **2026-12-27 la desaparcó** al pedir una auditoría
completa: «todo lo que consideres, enfoquémonos en inglés». La interfaz irá en inglés por defecto con
español elegible, sin librería nueva.

**Why:** un amigo desarrollador le dijo que el código era muy mejorable en rendimiento, peso y bugs.

**How to apply:** el trabajo vive en la rama `auditoria` (worktree `../audioreactive-auditoria`) y el
plan por oleadas en `docs/auditoria/INFORME.md`. La oleada 1 (bugs) quedó hecha el 2026-12-27. No
empezar otra sin que Hugo la elija ni fusionar en `main` sin su OK. Para controlar el gasto, no lanzar
subagentes sin preguntarle. Ver [[project_audioreactive_roadmap]].

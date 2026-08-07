---
name: feedback_audioreactive_versionado_tags
description: Convención de versionado del proyecto — un tag anotado antes de cada cambio grande de interfaz, para poder consultar versiones antiguas más adelante.
metadata:
  type: feedback
---

Antes de cada cambio grande (rediseño de interfaz, refactor del motor), congelar el estado con un **commit + tag anotado**. La numeración es `v0.0N` correlativa: la primera versión piloto es `v0.01` (commit `b1835a7`, 7 de agosto de 2026) y la siguiente será `v0.02`.

Hugo pidió que **se le recuerde proactivamente** crear la versión siguiente cuando se cierre un bloque grande de trabajo — no espera acordarse él.

**Why:** Hugo quiere poder volver a ver cómo era una versión anterior de la interfaz y sacar conclusiones, no solo recuperar código roto. Un `git log` de 80 hashes no sirve para eso; una lista de tags con nombre, sí. Sin snapshot previo al rediseño no hay nada a lo que volver.

**How to apply:**

- Congelar: `git tag -a v0.0N -m "..."` y `git push --tags`. El mensaje del tag dice qué entró en esa versión, para poder elegirla de un vistazo dentro de meses.
- Consultar: `git show <tag>:ruta/archivo` (un archivo), `git switch -c rescate-<tag> <tag>` (la versión entera, sin tocar `main`), `git diff <tag> main -- src/ui` (qué cambió).
- Experimentos gordos en rama propia (`git switch -c <nombre>`), nunca directo sobre `main`.
- Remoto: `origin` = https://github.com/Hugo-Rodriguez-Ortega/audioreactive (**privado**). El commit local protege de errores; solo el push protege de perder el disco.
- Los proyectos del visualizador viven en IndexedDB y **no** entran en git: exportar `.arproj` a mano antes de tocar el motor o el store.
- Escanear secretos y binarios >1MB antes de cada push nuevo (ver la memoria global `reference_git_strategy`).

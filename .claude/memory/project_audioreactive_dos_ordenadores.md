---
name: project-audioreactive-dos-ordenadores
description: Audio Reactive se trabaja alternando dos Macs; cómo se traspasó el contexto y qué protocolo sigue el trabajo entre ambos.
metadata:
  type: project
---

Desde el 22 de agosto de 2026 Hugo trabaja Audio Reactive **alternándose entre dos ordenadores**,
ambos con Claude Code. El traspaso inicial se hizo con un paquete
`~/Desktop/audioreactive-traspaso-2026-08-22.zip` (23 MB) que lleva el repo con su `.git`, las
transcripciones de las 16 sesiones previas, el `~/.claude/CLAUDE.md` global, las 35 skills, los
hooks y los 9 tests de `~/Claude/playwright-lab/`, más un `INSTALAR.command` no destructivo que
recrea el enlace `~/.claude/projects/<slug>/memory → <repo>/.claude/memory` y reescribe las rutas
absolutas de los `.jsonl` al `$HOME` del ordenador destino.

Protocolo acordado a partir de ahí:

- El remoto privado de GitHub es la fuente de la verdad: `git pull` al empezar en cualquiera de
  los dos Macs, `pnpm check` + commit + `git push` al terminar (ver [[feedback-audioreactive-versionado-tags]]).
- **La memoria viaja dentro del repo** — `.claude/memory/` está versionado —, así que una ficha
  nueva solo llega al otro ordenador si se commitea como el código.
- Las transcripciones **no** se sincronizan: cada Mac acumula su propio historial desde la instalación.
- Fuera del paquete quedan `node_modules` (se reinstala con `pnpm install`), `dist/` y
  `~/.claude/settings.json` (sus hooks y permisos son de la máquina de origen).

**Por qué:** el contexto de este proyecto no está solo en el código — vive en `.claude/memory/`,
en el `ROADMAP.md` y en reglas de trabajo que no se deducen del repo.

**Cómo aplicarlo:** antes de tocar nada en una sesión, comprobar que el repo está al día; y al
escribir memoria nueva, recordar a Hugo que hay que commitearla para que el otro ordenador la vea.

# Audio Reactive

Visualizador audio-reactivo en el navegador (editor offline primero). Repo propio, aparte del hub
UDIT — ver `.claude/memory/MEMORY.md` para el índice completo de memoria del proyecto.

## Al empezar cualquier sesión

1. Lee `.claude/memory/MEMORY.md` y las fichas que indexa.
2. **Corre la skill `plan-tfg`, siempre**, antes que nada más: lee el plan del TFG en el Hub del TFG
   (MCP `tfg-hub`), enseña qué toca del software y compara con el estado real del código. Si Hugo
   pregunta algo puntual y no quiere el repaso, lo dice y se salta.
3. Corre la skill `notas-tfg` — recopila las notas sueltas que Hugo va dejando en Notion (ideas,
   competidores, problemas) y las integra en `ROADMAP.md` / `docs/` / memoria.
4. El detalle técnico del trabajo está en **«Por dónde seguir»** de `ROADMAP.md`, pero **el orden
   y las fechas ya no viven ahí**: viven en el Hub del TFG, que es el plan único del
   TFG entero (software, memoria, investigación y branding). El ROADMAP guarda el *cómo* y el *por
   qué*; el Hub guarda el *qué*, el *cuándo* y el *estado*.

## El plan del TFG

El plan es uno solo y vive en el Hub del TFG desde el 2026-11-01: https://tfg-hub.dropshipping-hub.workers.dev (MCP `tfg-hub`). La base Notion `Plan TFG` queda como archivo.

- **El Hub manda el orden**; el repo manda el estado, porque el código no miente.
- Desde este repo solo se marcan las tareas con `repo` = `audioreactive` o `ambos`. Las de `UDIT`
  (memoria, investigación, branding) las lleva la sesión del hub UDIT.
- Al cerrar una sesión en la que se haya avanzado, se sube el estado al Hub.

## Reglas innegociables

- **El dev server lo arranca Hugo.** No lo levantes ni lo reinicies por tu cuenta.
- **Tag anotado antes de cada cambio grande de interfaz.** La última versión está en `git tag`.

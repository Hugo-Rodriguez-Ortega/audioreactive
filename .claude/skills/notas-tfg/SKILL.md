---
name: notas-tfg
description: Recopila las notas sueltas de Hugo sobre el TFG (ideas, competidores, problemas) desde su página de Notion, las integra en ROADMAP.md / docs / memoria, y marca lo ya procesado. Úsala al abrir este proyecto.
---

# Notas TFG (Notion)

Hugo apunta desde el móvil, sin fricción, ideas y hallazgos sobre Audio Reactive en una página de
Notion colgada de la fila "Trabajo Fin de Grado" (base Asignaturas, workspace UDIT). Esta skill la
lee y se asegura de que nada se pierde ni se reprocesa dos veces.

1. **Localiza la página**: `notion-search`/`notion-fetch` sobre la fila "Trabajo Fin de Grado" de
   la base Asignaturas (`notion_url` en `01_Asignaturas/Trabajo_Fin_de_Grado/info.md` del hub
   UDIT). Cuelga de ahí la página "TFG", con dos ramas:
   - `Sofware` → `Features`, `Interfaz`, `Problemas`
   - `Branding` → `Competidores` (`Directos`, `Indirectos`), `Inspo`

2. **Uniformiza el formato**: cada línea de esas seis páginas hoja debe ser un to-do de Notion
   (`- [ ]` / `- [x]`). Si alguna es un bullet simple sin checkbox (normal en Problemas,
   Competidores, Inspo), conviértela a `- [ ]` con `notion-update-page`
   (`command: update_content`) la primera vez que la toques, para poder trackearla igual que el
   resto.

3. **Procesa cada `- [ ]` sin marcar**: decide dónde encaja el contenido de esa línea, comprueba
   primero si ya está reflejado (evita duplicar lo que ya se integró en sesiones anteriores) y, si
   es genuinamente nuevo, intégralo:
   - Feature/bug de producto → sección de backlog de `ROADMAP.md`, o una ficha nueva/existente en
     `.claude/memory/project_audioreactive_*` si es una decisión con contexto que se perdería en
     una lista (sigue el patrón de `project_audioreactive_encargos_pendientes.md`).
   - Competidor nuevo (Directos/Indirectos) → añádelo a la tabla correspondiente de
     `docs/INVESTIGACION-MERCADO.md` (Bloque 1 o el bloque de fichas si merece detalle).
   - Problema/insight de usuario, o enlace de Inspo → nota breve en
     `.claude/memory/project_audioreactive_posicionamiento.md` si toca una decisión de producto, o
     como referencia suelta en `docs/` si es solo inspiración visual sin decisión asociada.

4. **Marca como procesado**: en cuanto una línea quede integrada, cámbiala a `- [x]` en Notion con
   `notion-update-page` (`command: update_content`, `content_updates` con el `old_str`/`new_str`
   de esa línea exacta, `[ ]`→`[x]`). No la borres ni la resumas — Hugo puede querer volver a leer
   el original.

5. **Resumen**: cierra con 2-3 líneas a Hugo — qué se integró y en qué archivo, y si algo se dejó
   sin tocar por ambiguo (pídele que lo aclare en vez de adivinar, sobre todo en "Blop" o cualquier
   referencia visual que dependa de algo que solo él tiene en la cabeza).

No hagas commit/push solo por esto — se agrupa con el resto de cambios de la sesión, salvo que
Hugo pida sincronizar ya. Si la página no tiene nada nuevo sin marcar, dilo en una línea y sigue.

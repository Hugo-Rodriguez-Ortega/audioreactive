---
name: project_audioreactive_lienzo_directo
description: Mover, escalar y girar capas directamente en el lienzo (2026-08-12) — qué decidió Hugo y qué invariantes lo sostienen.
metadata:
  node_type: memory
  type: project
---

El **12 de agosto de 2026** Hugo pidió poder colocar las capas **sobre el lienzo** en vez de solo con los deslizadores de «Colocación». Se entregó en dos fases: primero arrastrar, después el marco con asas. El código vive en `src/engine/canvasDrag.ts`, `src/engine/PixiCanvas.tsx` y `src/ui/SelectionFrame.tsx`; los canales que se escriben son los de siempre (`transform.x/y/scale/stretchX/stretchY/rotation`).

**Why:** las decisiones no se deducen del código. Hugo eligió que se arrastre desde **cualquier punto** del lienzo y que siempre se mueva **lo seleccionado en el panel**, no lo que hay bajo el cursor — o sea, **el clic en el lienzo no selecciona**. También que se muevan **todas** las capas seleccionadas, que las asas de esquina escalen y las de lado estiren, y que el marco siga **lo que se ve** (el valor ya modulado), no el valor base.

**How to apply:**

- Todo gesto escribe la **BASE** del canal, nunca el valor pintado: una capa cuya X cuelga del audio se recoloca sin perder su reacción.
- Un gesto = **una entrada del historial**. El arrastre usa una clave de coalescencia única por gesto (`tr:drag:N`); con una clave fija, dos arrastres seguidos se funden y deshacer devuelve los dos.
- El delta se convierte **dos veces**: de pantalla a mesa (dividir por `viewScale()`, o con zoom se mueve el doble) y de mesa al espacio del grupo padre (deshacer rotación y escala **ya moduladas**, del grupo más externo al más interno). Vive en `VisualEngine.dragDelta` / `nudgeDelta`.
- El marco es **DOM/SVG encima del canvas, jamás dentro de PixiJS**. Dentro habría que excluirlo a mano de cada export, de las estelas, de las máscaras y de los recortes; olvidarlo en un sitio lo grabaría en un vídeo.
- Dos cosas que ya costaron y no hay que volver a romper: la **clave de React de cada asa es su sitio**, nunca sus coordenadas (si depende de la posición, mover el asa la recrea y se pierde la captura del puntero), y **`stopPropagation` en el asa no basta** — React engancha en la raíz, por encima del hueco del lienzo, así que el listener nativo del arrastre ignora explícitamente lo que venga de `.selection-frame`.
- Se verifica con `audioreactive-drag.js` y `audioreactive-handles.js` (ver [[project_audioreactive_tests_playwright]]).

**Moverse por la VISTA (2026-09-12).** Hugo eligió desplazar con Espacio + arrastrar, dos dedos y botón central; un toque de Espacio = reproducir/pausar; zoom hacia el cursor (pellizco y ⌘ + rueda) con ⌘+ ⌘− ⌘0 ⌘1; píldora de % junto a la calidad. Invariantes que no se ven en el código:

- La vista (zoom y desplazamiento) es **estado del motor, no del store**: no se guarda ni entra en el historial. Cuentas puras en `engine/viewport.ts`.
- El desplazamiento es un **`translate` de CSS**; por eso el marco y las asas, que miden con `getBoundingClientRect`, lo siguen solos. Si algún día se cambia a otra técnica (mover el stage de Pixi, scroll), el marco dejaría de cuadrar.
- El gesto de desplazar **tiene prioridad** sobre mover la selección y hace `stopPropagation`: sin eso, un asa bajo el cursor escalaría la capa a la vez.
- Espacio solo cuenta como toque (play/pausa) si se suelta **antes de 500 ms y sin clic**; se suelta solo en `blur` para no quedarse en modo mano.
- Se verifica con `tests/e2e/lienzo-vista.mjs` (gestos reales de Playwright, no llamadas al motor).

Relacionado: [[project_audioreactive_fuentes]], [[project_audioreactive_roadmap]], [[project_audioreactive_stack]].

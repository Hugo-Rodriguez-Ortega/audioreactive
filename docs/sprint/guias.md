# Composition aids (`sprint/guias`)

Audit ideas IDEA-1 (lock and solo) and IDEA-5 (snap guides, align, distribute), plus margin and grid.
Placement of the controls approved by Hugo on 2026-12-29. Waiting for him to try it before merging.

## What it does

- **Lock** (layer row): cannot be picked, dragged, nudged or edited on the canvas; clicks go through. A locked group locks its contents. The panel controls still work.
- **Solo** (layer row): view only. Exports, stills and recordings include every layer, and a notice says so. Not saved, not in undo. While it is on, the project thumbnail is not refreshed.
- **Snap**: centre and edges of the stage and of the other visible layers, and the margin and grid when shown. 6 screen px. Holding ⌘ releases it; ⇧ keeps the locked axis.
- **Margin and grid**: stage pixels; columns, rows and one gutter for both.
- **Align**: one layer to the stage (to the margin if the grid is shown), several among themselves. **Distribute**: equal gaps, three or more.

Everything is off by default. `guides` and `locked` are saved with the project and undone like any edit (document version 24).

## Where it lives

`store/guides.ts`, `store/lockSolo.ts`, `engine/snap.ts`, `engine/canvasDrag.ts`, `ui/CompositionBar.tsx`, `ui/GuidesOverlay.tsx`. The guides are SVG over the canvas, so the engine never draws them.

## Limits

- Snapping only applies to moving, not to the scale or rotate handles, nor to keyboard nudges.
- Boxes are the layer's upright bounding box, transparent areas included, as measured when the drag starts.
- A locked layer selected in the panel shows no frame on the canvas.

## Tests

`src/engine/snap.test.ts`, `src/store/lockSolo.test.ts`, `tests/e2e/ayudas-composicion.mjs`.

## Merging

`DOC_VERSION` goes from 23 to 24: if another branch also bumps it, keep one number per step in `MIGRATIONS`.

## Try it

```sh
cd ~/Projects/clients/ar-sprint/guias && pnpm install && NODE_ENV=development VITE_DEFAULT_LANG=es pnpm dev --port 5229 --strictPort
```

---
name: project_audioreactive_stack
description: Qué es Audio Reactive, su stack (React 19 + Vite 8 + PixiJS 8 + zustand + mediabunny), cómo se arranca y cómo se organiza src/.
metadata:
  type: project
---

**Audio Reactive** — proyecto propio: visualizador audio-reactivo en el navegador que exporta
imágenes y vídeo (los outputs que van a `~/Downloads` siguen el patrón
`audioreactive-<W>x<H>[-<fps>fps].{png,jpg,mp4,webm}`: 1080x1080, 1080x1350, 1080x1920, 2000x2000).

Vive en `~/Projects/clients/audioreactive/`. Atajo de terminal: **`audio`** (o `op` → `audio`).

## Stack

| Pieza | Qué aporta |
|---|---|
| React 19 + TypeScript | UI de controles |
| Vite 8 | dev server / build |
| PixiJS 8 + `pixi-filters` | render WebGL de los efectos |
| `zustand` | estado global |
| `mediabunny` | encoding/export de vídeo |
| `oxlint` | linter (config en `.oxlintrc.json`) |

Gestor de paquetes: **pnpm** (`pnpm-lock.yaml`).

## Comandos

```bash
pnpm dev      # dev server
pnpm build    # tsc -b && vite build
pnpm lint     # oxlint
pnpm preview  # servir el build
```

## Estructura de `src/`

`engine/` (loop de render Pixi) · `effects/` (los efectos audio-reactivos) ·
`store/` (zustand) · `ui/` (controles React) · `assets/` · `main.tsx` / `App.tsx`.

## Notas de setup (2026-07-27)

- Hasta esta fecha **no era un repo git** y **no estaba registrado en el launcher `op`**: ambas
  cosas quedaron resueltas. Ver [[feedback_proyecto_nuevo_registrar_en_launcher]] (global).
- Existía una carpeta fantasma `~/Projects/audioreactive/` con solo caché `.vite/` — borrada.
  El proyecto real siempre estuvo en `clients/`.

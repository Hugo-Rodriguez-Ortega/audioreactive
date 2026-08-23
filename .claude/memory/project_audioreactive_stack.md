---
name: project_audioreactive_stack
description: "Qué es Audio Reactive, su stack (React 19 + Vite 8 + PixiJS 8 + zustand + mediabunny), cómo se arranca y cómo se organiza src/."
metadata: 
  node_type: memory
  type: project
  originSessionId: 88b9d0d0-6023-45f6-abc2-dccc41d811e7
  modified: 2026-07-27T15:13:17.585Z
---

**Audio Reactive** — proyecto propio: visualizador audio-reactivo en el navegador que exporta
imágenes y vídeo (los outputs que van a `~/Downloads` siguen el patrón
`audioreactive-<W>x<H>[-<fps>fps].{png,jpg,mp4,webm}`: 1080x1080, 1080x1350, 1080x1920, 2000x2000).

Vive en `~/Desktop/UDIT/01_Asignaturas/Trabajo_Fin_de_Grado/audioreactive/` (repo Git propio,
aparte del repo UDIT). Atajo de terminal: **`tfg`**.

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
`store/` (zustand: `useStore` documento+historial, `useProjects` proyectos,
`persist` IndexedDB, `projectFile` formato `.arproj`, `useSession` restaurar/
autoguardar) · `ui/` (controles React, incl. `ProjectsPanel`) · `assets/` ·
`main.tsx` / `App.tsx`.

Desde 2026-07-27 hay **proyectos**: todo vive en IndexedDB (almacén `projects` +
`files` con claves `p:<proyecto>:…`), miniaturas por `toDataURL` (OJO: `toBlob`
se colgaba en Chromium), export/import a fichero `.arproj` (contenedor propio:
`ARPROJ1` + uint32 len + manifiesto JSON + blobs concatenados). En dev,
`window.__store` y `window.__projects` exponen los stores (tests/consola).

Ver [[project_audioreactive_tests_playwright]] para la suite de verificación.

## Notas de setup (2026-07-27)

- Hasta esta fecha **no era un repo git** y **no estaba registrado en el launcher `op`**: ambas
  cosas quedaron resueltas. Ver [[feedback_proyecto_nuevo_registrar_en_launcher]] (global).
- Existía una carpeta fantasma `~/Projects/audioreactive/` con solo caché `.vite/` — borrada.
  El proyecto real siempre estuvo en `clients/`.

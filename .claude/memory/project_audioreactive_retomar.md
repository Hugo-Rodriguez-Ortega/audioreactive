---
name: project_audioreactive_retomar
description: Dónde se dejó Audio Reactive el 2026-09-19 y qué espera a Hugo (nada a medias en el código).
metadata:
  type: project
---

**Estado al cerrar (2026-09-20, tag `v0.21`):** todo commiteado en `main`, árbol limpio, pero **89 commits sin subir al remoto** — todo el TFG vive en un solo disco hasta que se haga push. El plan ya no se sincroniza con `plan_software.md`: vive en la base `Plan TFG` de Notion (https://app.notion.com/p/3dfbf372e0c38196bfc4fada527c78f6), que lee la skill `plan-tfg`. Suite verde de punta a punta: 464 tests unitarios, toda la e2e (`pnpm test:e2e` contra el 5173 de Hugo), los 9 scripts del laboratorio y los dos fotogramas de referencia.

**Lo hecho en la sesión, por orden:** profundidad para fotos y **para vídeo** (un mapa por fotograma), ajustes del mapa por capa, efectos «Luz de relieve» y «Ver la profundidad», el mapa guardado en el proyecto, «Repujado», y después las **ocho notas de «Ideas rápidas» del 2026-09-19**, todas leídas, colocadas y marcadas como procesadas en Notion: importar **SVG** como trazados, retardo de **Duplicar copia a copia**, **desplazamiento de tiempo** con mapa generado, **«Pegar a la imagen»** en profundidad, e importar **.psd** (capas, grupos, opacidad, fusión, máscaras) y **.ai** (por la copia PDF de Illustrator, rasterizado, con una capa por cada capa de PDF si las trae).

**Dos dependencias nuevas, las dos a demanda y anotadas en `docs/AUDITORIA-DEPENDENCIAS.md`:** `ag-psd` (MIT) y `pdfjs-dist` (Apache-2.0). `vite.config.ts` las pide por adelantado (`optimizeDeps.include`, junto a transformers) porque si no Vite recarga la página a mitad de la primera importación.

**Límite conocido del PSD, ya explicado a Hugo:** los estilos de capa, las capas de ajuste y las capas recortadas viven en el PSD como parámetros, no como píxeles; no se pueden importar sin reimplementar Photoshop. Se avisa con el nombre de las capas afectadas y con qué hacer (rasterizar el estilo, combinar el ajuste). Las máscaras SÍ se aplican.

**Pendiente de Hugo (no hacer sin él):** probar PSD y `.ai` suyos de verdad (ahí saldrán los casos raros), **juzgar la calidad de la profundidad** con sus fotos y vídeos, los **stems** (preguntar al hermano de Álvaro), **elegir la licencia** (GPL-3.0 vs AGPL-3.0, las tres opciones están en el punto 14 del plan de UDIT), pasar el **código al inglés** y **Tauri**. Y validar las decisiones que se tomaron sin él, anotadas en `ROADMAP.md`.

**Suelto en el código, sin interfaz:** `setParamKeys` en el store (pegar keyframes en un mando), preparado para copiar y pegar keyframes entre capas.

**Why:** la sesión va muy por delante de lo que Hugo ha visto en pantalla; sin esto se repetiría trabajo ya descartado, se le pediría dos veces lo mismo o se volvería a intentar algo que se midió y no compensa.

**How to apply:** al retomar, leer esta ficha, `git log --oneline -25` y «Por dónde seguir» de `ROADMAP.md` (ahí está la tabla de las notas del 2026-09-19 con lo que costó cada una). Antes de tocar stems, el paso al inglés o Tauri, preguntar. Ver [[project_audioreactive_profundidad]] y [[project_audioreactive_encargos_pendientes]].

---
name: project_audioreactive_retomar
description: Qué espera a Hugo tras la sesión autónoma del 2026-09-19 (en el código no queda nada a medias).
metadata:
  type: project
---

**Estado al cortar (2026-09-19):** todo commiteado en `main` de audioreactive. Suite verde (420 tests unitarios, e2e completa contra el 5173 de Hugo, los dos fotogramas de referencia sin cambios). UDIT `plan_software.md` sincronizado, incluida la profundidad en vídeo.

**Último de la sesión (tag `v0.20`):** importar **PSD** con sus capas separadas (`ag-psd`, MIT) y **.ai** por la copia PDF que guarda Illustrator (`pdfjs-dist`, Apache-2.0), las dos a demanda y anotadas en la auditoría. Con eso, las cinco ideas de software del 2026-09-19 están cerradas. `vite.config.ts` pide por adelantado las tres librerías pesadas (`optimizeDeps.include`): sin eso, Vite recarga la página a mitad de la primera importación.

**Antes, tag `v0.19`:** las ocho notas de «Ideas rápidas» del 2026-09-19, leídas y colocadas, y cuatro de las cinco de software ya implementadas: **importar SVG** como capas de trazado, **retardo de Duplicar copia a copia** (orden de lectura, lo eligió él), **desplazamiento de tiempo** con mapa generado y **«Pegar a la imagen»** para afinar el mapa de profundidad. Falta **importar .psd** (8-14 h, con `ag-psd`, MIT — añade dependencia, así que conviene empezarlo con él enterado); el `.ai` queda descartado por escrito. La licencia (GPL-3.0 vs AGPL-3.0) la decide él cuando toque.

**Antes, tag `v0.18`:** la tanda de profundidad completa — ajustes del mapa por capa, efectos «Luz de relieve» y «Ver la profundidad», y el mapa guardado en el proyecto (se abre sin recalcular y sin conexión). Detalle e invariantes en [[project_audioreactive_profundidad]].

**Antes, la misma sesión:** profundidad **también en vídeo** (un mapa por fotograma: 252 px y asíncrono en la vista previa, 518 px esperando a cada uno al exportar, ~140 ms por fotograma medidos con el modelo de verdad) y el efecto «Repujado». **«Cristal esmerilado» descartado a propósito**: difuminar lo que hay detrás de una capa exige arrancar PixiJS con `useBackBuffer`, que cambia el 74 % de los píxeles del fotograma de referencia — el motivo está en el ROADMAP, no volver a intentarlo sin decidir antes si se rehace el color del render.

**Pendiente de Hugo (no hacer sin él):** stems (preguntar al hermano de Álvaro, probar con sus temas), **juzgar la CALIDAD de la profundidad con sus fotos y vídeos** (el coste ya está medido; lo que falta es si el modelo Small acierta con pelo, cielos y reflejos), código al inglés, Tauri, y validar las decisiones tomadas sin él (anotadas en `ROADMAP.md` y en [[project_audioreactive_plan_bloques]]).

**Why:** la sesión va por delante de lo que Hugo ha visto; sin esto se repetiría trabajo ya descartado o se le pediría dos veces lo mismo.

**How to apply:** al retomar, leer esta ficha, `git log --oneline -25` y «Por dónde seguir» de `ROADMAP.md`. Antes de tocar stems, el paso del código al inglés o Tauri, preguntar a Hugo.

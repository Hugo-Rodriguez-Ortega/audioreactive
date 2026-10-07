# Memoria — Audio Reactive

> Índice de la memoria **local** de este proyecto (visualizador audio-reactivo).
> Vive físicamente en `.claude/memory/` y se carga vía symlink desde el slug del harness.
> Una línea por memoria; el contenido va en cada fichero `.md`, nunca aquí.
>
> Lo cross-proyecto (gotchas de Shopify/Liquid/Figma, metodología) va a la memoria **global**:
> `~/.claude/projects/-Users-hugorodriguezortega/memory/`.

## Proyecto

- [Qué es y cómo se arranca](project_audioreactive_stack.md) — stack, comandos, estructura de `src/`; proyectos en IndexedDB y `.arproj`.
- [Suite de tests Playwright](project_audioreactive_tests_playwright.md) — 9 scripts en `~/Claude/playwright-lab/`, correrlos tras tocar motor/store.
- [Prioridades y calendario](project_audioreactive_prioridades.md) — calidad y local ahora; open source, a meses vista.
- [Roadmap y por dónde seguir](project_audioreactive_roadmap.md) — el plan vive en `ROADMAP.md`; se entra por «Por dónde seguir» (bloques A-G del TFG).
- [Lo que Hugo tiene pendiente de comprobar](project_audioreactive_debe_hugo.md) — e2e, profundidad con su material, PSD/.ai suyos, tres decisiones que validar, el reel de UI y los apuntes del crossmix.
- [Qué espera a Hugo](project_audioreactive_retomar.md) — tras la sesión autónoma del 2026-09-19: stems, profundidad en vídeo, inglés, Tauri y las decisiones a validar.
- [Plan de software por bloques](project_audioreactive_plan_bloques.md) — bloques A-G con horas, qué está hecho, qué no cabe (~230-370 h vs ~370 h) y las decisiones del 2026-09-18.
- [Reparto entre los dos repos](project_audioreactive_reparto_repos.md) — código aquí; plan, memoria y branding en UDIT; los dos planes a la par.
- [Orden hacia la Idea del 2-nov](project_audioreactive_orden_idea.md) — barrido → seis directos (fichas de marca + funcionalidad) → huecos → concepto y branding exploratorio; la investigación de interfaz (bases de UI → análisis de los seis) va después de la Idea.
- [Clasificación de competidores](project_audioreactive_competencia_clasificacion.md) — el veredicto de Hugo del 2026-10-07: directos, en pausa, indirectos con ideas, archivo, fuera y referencias de interfaz; dónde vive cada cosa.
- [Plan académico: memoria y branding](project_audioreactive_plan_memoria.md) — `plan_memoria.md` en el hub UDIT: bloques H-N, los 18 apartados, y el orden teoría → competencia → branding.
- [Cómo se resuelven las fuentes](project_audioreactive_fuentes.md) — cinco libres de fábrica + las del sistema, embebidas en el proyecto; invariantes que fallan en silencio (incluido el trozo `latin-ext` sin A–Z).
- [Colocar capas en el lienzo](project_audioreactive_lienzo_directo.md) — arrastrar la selección, el marco con asas y moverse por la vista (Espacio, zoom al cursor); qué eligió Hugo y qué no se puede romper.
- [Entradas en directo y ⏺ Grabar](project_audioreactive_directo.md) — pestaña, sistema y micro como fuente; grabar en tiempo real; invariantes del grafo y del reloj; capa de cámara compartida por un pool.
- [Importar SVG, PSD y AI](project_audioreactive_importar_ficheros.md) — cómo entra cada formato, los topes y qué no se puede importar de un PSD (y por qué).
- [Profundidad (depth map)](project_audioreactive_profundidad.md) — mapa en fotos y vídeo, ajustes por capa, seis efectos; invariantes del determinismo y lo que no hay que reintentar.
- [Stems](project_audioreactive_stems.md) — terminado el 2026-09-26: MDX-Net Track A, un mando escucha un instrumento, caché en disco; la voz necesita `fftN` (6144).
- [Iconografía](project_audioreactive_iconografia.md) — la interfaz usa emoji; no añadir más, y el estudio vive en el hub UDIT.
- [Encargos pendientes de Hugo](project_audioreactive_encargos_pendientes.md) — Bolas con carácter (ya desbloqueada), editor visual de LFO y el «Blop» sin aclarar.
- [Cómo se lleva el TFG](project_audioreactive_tfg_decisiones.md) — excelencia, 12 h/semana, de momento solo software; checkpoints y tutorías en la base Entregas de Notion.
- [Posicionamiento y decisiones de producto](project_audioreactive_posicionamiento.md) — para quién es, editor antes que directo, copyleft, +80 h/mes.
- [El paquete que se le da a terceros](project_audioreactive_paquete_distribuible.md) — `bash scripts/empaquetar.sh`, offline, Mac; verificar el build con Chrome sin red (el build falla donde el dev no).
- [Trabajo en dos ordenadores](project_audioreactive_dos_ordenadores.md) — el traspaso de agosto de 2026 y el protocolo de ida y vuelta entre los dos Macs.
- [Rescate de un .arproj vacío](project_audioreactive_rescate_arproj.md) — los proyectos viven en IndexedDB por perfil de Chrome (Hugo: Profile 10) y origen; receta para sacarlos sin tocar el perfil.

## Cómo trabajar

- [La limpieza profunda está aparcada](feedback_audioreactive_limpieza_aparcada.md) — traducir, optimizar e i18n esperan a que el software esté muy avanzado; no proponerlo.
- [El dev server lo arranca Hugo](feedback_audioreactive_dev_server.md) — no levantarlo ni rearrancarlo por iniciativa propia; pedir ⌘⇧R antes de que pruebe algo recién hecho.
- [Versionado por tags](feedback_audioreactive_versionado_tags.md) — tag anotado antes de cada cambio grande; `v0.01` es la primera versión piloto. Remoto privado en GitHub.
- [Registro de uso de IA del TFG](project_audioreactive_uso_ia.md) — cada sesión con IA, una fila en `docs/USO-IA.md`; sin declarar, la guía lo trata como plagio. Falta rellenar lo anterior al 2026-09-14.

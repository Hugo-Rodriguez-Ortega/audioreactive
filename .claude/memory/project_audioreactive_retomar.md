---
name: project_audioreactive_retomar
description: Dónde se quedó la sesión autónoma del 2026-09-26/27 y por dónde seguir — stems y copiar animación hechos, 13b sin empezar por dos decisiones de Hugo, 6 commits sin push.
metadata:
  type: project
---

**Parada pedida por Hugo el 2026-09-27** («para justo donde estás y guarda el contexto»). El árbol
queda limpio y todo está commiteado; **nada subido al remoto** (6 commits por delante de
`origin/main`, de `f25b2e6` a `54b1c2a`). Pedirle permiso para el push al volver.

**Hecho en la sesión (y marcado en Notion, Plan TFG):**
- Stems TERMINADOS: la voz daba NaN (ventana 6144 contra una FFT radix-2 → `fftN`), el paso 3 (un
  mando escucha un instrumento, v23) y la caché en disco. Ver [[project_audioreactive_stems]].
- Copiar y pegar animación, por mando (reescalado al rango) y por capa (`pasteKeys`).
- effect.app analizado (`docs/INVESTIGACION-MERCADO.md` §10.9) y fila «Revisión de Hugo» en Notion.
- Sample pack retrasado a S22 con las dos vías (crear el audio o conseguirlo con licencia).
- X1 (registro de IA) en curso, sin cerrar: transcripts a salvo. Ver [[project-audioreactive-uso-ia]].
- Tag `v0.24` antes del cambio de documento a v23.

**Por dónde seguir: 13b, exportar lo tocado en directo con calidad de export (12-20 h).** No se
llegó a empezar a propósito, porque antes hay que preguntar a Hugo dos cosas:
1. ¿Se graban también los MANDOS que mueve durante el directo (como keyframes), o solo lo que
   entra (el audio y la cámara)?
2. ¿La toma se convierte en un proyecto NUEVO o sustituye el audio del actual?
Contexto técnico: la grabación es `exporter.startRealtimeRecording`, y el directo está en
[[project_audioreactive_directo]].

**Pendiente de verificar al volver:** `duplicar-retardo.mjs` falla a veces con toda la batería
en marcha y pasa solo (parece de tiempos). `bolas-svg.mjs` falla desde su propio commit: es una
decisión de Hugo, la n.º 13 de [[project_audioreactive_debe_hugo]], donde están también el resto
de decisiones a validar (8-13).

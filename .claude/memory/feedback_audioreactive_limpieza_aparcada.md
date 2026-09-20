---
name: feedback_audioreactive_limpieza_aparcada
description: Hugo aparcó la limpieza profunda (traducir, optimizar, i18n) hasta que el software esté muy avanzado; no proponerla como siguiente paso.
metadata:
  type: feedback
---

El 2026-09-20, después de que se tradujeran al inglés todos los comentarios de `src/`, Hugo paró el
resto del bloque C del plan: los identificadores, la limpieza de código, la huella de IA y la i18n
se **aparcan hasta que el software esté mucho más avanzado**, y entonces se hará UNA limpieza
profunda, detallada aparte, con todo lo que se quiera traducir y optimizar de una vez.

Lo ya hecho se queda: los comentarios en inglés no estorban y no hay que deshacerlos.

**Why:** haciéndolo ahora habría que traducir y limpiar cada funcionalidad nueva según se escribe,
en cada sesión. El coste real no es el de la tarea, es el impuesto permanente que deja sobre todo
lo que venga detrás. Es la misma lógica por la que la huella de IA ya estaba aplazada a «justo
antes de abrir el repo».

**How to apply:** no ofrecer «pasar el código al inglés», i18n, renombrados masivos ni limpiezas
de estilo como siguiente paso; al planificar, tratar el bloque C como cerrado hasta que Hugo
levante el aparcamiento. Si al tocar un fichero aparece un identificador en español, se deja como
está: no se renombra por el camino. Escribir el código nuevo en el idioma en que esté el fichero
que se toca. Ver [[project_audioreactive_roadmap]] y [[project_audioreactive_plan_bloques]].

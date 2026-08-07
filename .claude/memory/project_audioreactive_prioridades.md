---
name: project_audioreactive_prioridades
description: "Prioridades y calendario de Audio Reactive — lanzamiento a meses vista, a medio plazo solo importa calidad y que funcione en local; nada de empaquetado open source todavía."
metadata: 
  node_type: memory
  type: project
  originSessionId: 6ef3d135-0658-43d9-aeab-cf11b7266414
  modified: 2026-07-27T14:30:42.162Z
---

Fijado el **2026-07-27**. Hugo quiere que Audio Reactive acabe siendo **open source,
descargable para trabajar en local**, con muchos más efectos, animaciones y capas.

Pero **el lanzamiento queda a meses vista**. A medio plazo lo único que le importa es:

1. La **calidad** de la aplicación (defectos, procesado, calidad del exportado).
2. Que le **funcione bien en local**.
3. Ir **mejorándola poco a poco**.

**Cómo aplicar esto:** priorizar lo que se nota trabajando en local y lo que evita
defectos. **Aplazar** todo el empaquetado open source — README, LICENSE, CONTRIBUTING, CI,
i18n activo, docs de contribución — porque durante meses no aporta nada. Los **tests sí
son urgentes**, pero como red para refactorizar, no como preparación open source.

No proponer añadir efectos nuevos ni pulir paneles hasta cerrar el refactor del núcleo:
hoy cada efecto cuesta ~4 archivos y habría que reescribirlo entero. Ver
[[project_audioreactive_roadmap]].

Hugo pide criterio, no que le den la razón: si una idea suya no es la mejor opción,
decírselo con el motivo concreto.

---
name: project_audioreactive_iconografia
description: La interfaz usa emoji y no iconos; la regla desde el 2026-09-20 es no añadir más, y el estudio de librerías y sistema propio vive en el hub UDIT.
metadata:
  type: project
---

La interfaz no tiene sistema de iconos: usa **emoji y caracteres sueltos** (`✎ Trazado`,
`⏺ Grabar`, `⌫`, `⌥`, `⬡ SVG`, `⧉ PSD`, `◭ AI`). Funciona, pero los dibuja el sistema operativo:
no se pueden teñir, ni ajustar de grosor, ni se ven igual en dos Macs, y desentonarán con
cualquier identidad que salga del branding.

**Regla desde el 2026-09-20: no añadir emoji nuevos a la interfaz.** No es una prohibición
estética — es que el día que se sustituyan hay que tocarlos todos, y cada uno nuevo alarga esa
lista. Si hace falta marcar un botón, mejor texto.

**Why:** Hugo preguntó por librerías de iconos libres y por cómo se hace un sistema propio. La
investigación (nueve librerías con licencia, por qué Feather está muerto y Lucide es su sucesora,
y las dos vías de «iconos variables») vive en el hub UDIT, `01_Asignaturas/Trabajo_Fin_de_Grado/
iconografia.md`, porque es trabajo de branding y no de código.

**How to apply:** sustituir los emoji es **3-5 h** y es un cambio de interfaz de verdad → tag
anotado antes ([[feedback_audioreactive_versionado_tags]]). No hacerlo hasta que el branding tenga
el estilo decidido, o se hace dos veces. La vía recomendada es **SVG con el trazo sin expandir**
(`stroke-width` y `currentColor` desde fuera), no una fuente variable: se dibuja cada icono una
vez y el grosor incluso podría modularse con el audio.

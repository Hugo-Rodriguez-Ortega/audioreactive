---
name: project_audioreactive_fuentes
description: Cómo se decidió y se montó el sistema de fuentes del visualizador (2026-08-10) y qué invariantes no se pueden romper.
metadata: 
  node_type: memory
  type: project
  originSessionId: 1ad74bb6-1839-4aee-8735-15bdc1e74ac2
  modified: 2026-08-10T21:53:44.896Z
---

El **10 de agosto de 2026** Hugo decidió cómo se resuelven las fuentes, que era lo que bloqueaba las capas de texto y las Bolas con carácter desde el 2026-07-29: **cinco fuentes libres de fábrica** que vienen con la aplicación, **las instaladas en la máquina** se cogen automáticamente, y **todo lo que venga de fuera se embebe en el proyecto**. El código vive en `src/fonts/` y `src/text/`; el detalle completo está en `ROADMAP.md`, en «Fuentes y capas de TEXTO».

**Why:** la decisión no era técnica sino de producto — hasta dónde llega la portabilidad de un proyecto y quién carga con las licencias. Hugo eligió el extremo portátil: que un `.arproj` se vea igual en cualquier ordenador, aun sabiendo que eso mete la fuente dentro del fichero. Esa preferencia no se deduce mirando el código.

**How to apply:**

- Cuando toques fuentes, respeta cuatro invariantes o el fallo será **silencioso** (texto con otra letra, sin ningún error): el `family` registrado es `ar-<id>` y nunca el nombre real; una fuente de fuera se declara con rango de peso `1 1000`; se embebe **al elegirla**, no al guardar; y la **generación de fuentes** tiene que seguir entrando en la firma del rasterizado.
- El motor **no carga fuentes** a propósito: dibuja con lo que hay en `document.fonts`. La carga vive en una sola suscripción al store (`src/fonts/project.ts`). No la muevas a `VisualEngine` — lo ataría a IndexedDB y los tests visuales dejarían de poder montar escenas sin proyecto.
- Al pedir permiso de fuentes locales, hazlo **desde un clic** y dentro del selector. Un permiso al arrancar se deniega, y denegado no se vuelve a preguntar.
- Si Hugo pide más fuentes de fábrica: van en `src/assets/fonts/` con su licencia al lado, se instalan vía `@fontsource*` (que son las que dejan el `.woff2` con su OFL) y se declaran en `BUNDLED_FONTS`. Las cinco actuales pesan 332 KB en total.
- **Los `.woff2` de `@fontsource` vienen partidos por bloque Unicode y el trozo `latin-ext` NO trae la A–Z** (empieza en U+0100). El 2026-08-11 se descubrió que las cinco de fábrica eran ese trozo: cargaban sin error, `document.fonts.check()` las daba por buenas y ninguna se usaba nunca — todo el texto salía con la letra por defecto del sistema, y como el repuesto es una grotesca parecida, parecía que «solo funcionaba Inter». Cada familia lleva ahora sus DOS trozos (`-latin` y `-latin-ext`) registrados como dos caras con el mismo nombre y distinto `unicodeRange`. Lo vigila `tests/fonts-bundled.test.ts`, que compara byte a byte con `node_modules/@fontsource*`.
- **PixiJS cachea el ascenso y el descenso por cadena de familias y no los tira nunca.** Si la medida se toma antes de que la fuente esté disponible, el texto se dibuja con la letra buena pero centrado con las medidas del repuesto — un par de píxeles, invisible salvo comparando el proyecto recién abierto con el que llevaba un rato. `VisualEngine` vacía `CanvasTextMetrics.clearMetrics()` cuando cambia la generación de fuentes; no quitarlo.

- **Un EFECTO también puede tener fuente** (las Bolas con carácter, 2026-09-12): es un mando `fontParam` (`control: 'font'`) guardado como `TextParam` con el id, sin migración. Una capa de texto la guarda fuera de `params` (`TextState.fontId`); un efecto no tiene ese hueco. El `FontPicker` es el mismo para los dos y recibe `onChoose`. **`withEffectFonts` corre en `commit` y en `hydrate`** y da de alta en `doc.fonts` las fuentes de fábrica a las que apunte un mando de fuente: si se quita de `commit`, un efecto añadido, pegado o sacado de un preset apuntará a Inter sin cargarla, y la letra de repuesto cambia de un ordenador a otro.

Relacionado: [[project_audioreactive_encargos_pendientes]], [[project_audioreactive_roadmap]], [[project_audioreactive_stack]].

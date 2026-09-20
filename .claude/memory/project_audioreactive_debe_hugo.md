---
name: project_audioreactive_debe_hugo
description: Lo que Hugo tiene pendiente de comprobar desde el 2026-09-20; la pasada e2e y los apuntes del crossmix ya están hechos.
metadata:
  type: project
---

Lista que Hugo pidió que se le recordara al volver (2026-09-20, después de comer):

1. ~~Correr `pnpm test:e2e`~~ ✅ **2026-09-20**: los 53 scripts pasados contra su servidor de
   desarrollo en el 5173 (los scripts aceptan el puerto como argumento). 582 comprobaciones, todo
   en verde tras dos arreglos que destapó la pasada: el selector de Zustand que bloqueaba la
   pluma y un selector de fichero desactualizado en `profundidad-guardada.mjs`. La lección es que
   **la pasada e2e hay que hacerla**, porque lo que rompió la pluma no lo veía ningún test
   unitario.
2. **Juzgar la calidad de la profundidad** con sus fotos y sus vídeos. Con «Ver la profundidad»
   para calibrar «Fondo» y «Primer plano» sin adivinar, y «Pegar a la imagen» en pelo, ramas o una
   silueta contra el cielo.
3. **Probar un PSD y un `.ai` suyos de verdad** — ahí saldrán los casos raros.
4. **Validar tres decisiones tomadas sin él**: los tramos de capa en segundos (no en compases) y el
   imán al pulso por defecto; la agrupación de los ~54 efectos en siete categorías; y si quiere
   carriles por capa en la línea de tiempo (hoy solo se ve el de la capa seleccionada).
5. **Mirar el reel de animaciones de UI** de Notion (Ideas rápidas, 2026-09-18): desde Claude Code
   no se puede abrir.
6. ~~Pasar los apuntes de la clase de Dirección de Arte sobre el «crossmix»~~ ✅ **2026-09-20**:
   los dos PDF de Renato Seixas. Queda una cosa: **decidir dónde se guardan**. Hoy están en
   `~/Downloads/` y uno pesa 91 MB, por encima del límite que el hub se puso para Git; lo suyo
   sería `02_Clases_compartidas/asignaturas/Direccion_de_Arte/material/`, pero ese es el repo
   compartido con los compañeros. Contexto ya reescrito con la fuente real en el hub UDIT,
   `trabajos/Memoria_y_Branding/crossmix.md`.

**Why:** son las cuatro cosas que ningún test puede contestar —calidad percibida, material real
suyo, criterio de producto— más la pasada e2e, que necesita su dev server porque él es quien lo
arranca. Sin esto, el trabajo autónomo se acumula sobre decisiones y material sin verificar.

**How to apply:** recordárselo al empezar la siguiente sesión, tachando lo que ya haya hecho. Ver
[[feedback_audioreactive_dev_server]] y [[project_audioreactive_retomar]].

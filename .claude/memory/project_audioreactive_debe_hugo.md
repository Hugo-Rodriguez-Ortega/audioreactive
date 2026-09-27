---
name: project_audioreactive_debe_hugo
description: Lo que Hugo tiene pendiente de comprobar o decidir — profundidad, PSD/.ai propios, decisiones tomadas sin él (las del 2026-09-20 y las de la sesión autónoma del 2026-09-26/27).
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
5. ~~Mirar el reel de animaciones de UI de Notion~~ — **Hugo lo dejó sin procesar a propósito**
   (2026-09-20). No volver a proponerlo.
6. ~~Pasar los apuntes del «crossmix»~~ ✅ **2026-09-20**: los dos PDF de Renato Seixas, y
   decidido que se guardan **en local, no en GitHub**. Van a
   `udit/01_Asignaturas/Direccion_de_Arte/material_local/`, que ya está en el `.gitignore` del
   hub (`01_Asignaturas/*/material_local/`). El grande ya estaba ahí;
   **falta copiar `DA_mapa_Crossmix.pdf`**, que desde la sesión no se puede leer `~/Downloads`.
   Contexto reescrito con la fuente real en `trabajos/Memoria_y_Branding/crossmix.md`.

7. ~~Verificar los stems~~ ✅ **2026-09-26**: Hugo los escuchó y los dio por buenos; el e2e sacó
   que la voz daba NaN (arreglado) y el paso 3 está hecho.

**Decisiones de la sesión autónoma del 2026-09-26/27, a validar** (tomadas sin él mientras veía
una peli; ninguna es difícil de deshacer):

8. **Stems:** cambiar de la mezcla a un instrumento en «Lo mueve» CONSERVA la banda y la
   respuesta. La tabla de cada stem va a 60 filas/s y la usan igual la vista previa y el export.
   La separación se lanza sola la primera vez que suena o se exporta un proyecto con un mando en un
   instrumento. Caché en disco de las 4 últimas canciones (~64 MB cada una a 3 min).
9. **Stems, pendiente de decidir:** dónde servir los modelos (113 MB) cuando se distribuya:
   Hugging Face suyo o dentro del paquete.
10. **Copiar y pegar animación:** si el mando destino es distinto, la curva se REESCALA de un
    rango al otro (se copia la forma, no los números). Entre capas se empareja por tipo de mando;
    lo que no tiene equivalente se avisa y se deja fuera.
11. **Sample pack** retrasado a S22 (2027-02-14), justo antes de la prueba con diseñadores y de la
    demo v2. Si prefiere otra semana, se cambia en Notion.
12. **Registro de IA (X1):** fila en curso con fecha límite el 17-01-2027. Está propuesto un hook
    de inicio de sesión que haga la copia de transcripts sola, pero el clasificador de permisos lo
    bloqueó: decide él si lo quiere (añadirlo a `.claude/settings.json` del repo).
13. **`bolas-svg.mjs` falla** en dos comprobaciones de color **desde el commit que lo creó**
    (`76924b3`, verificado): las bolas salen del color correcto, pero más apagado de lo que pide el
    umbral (+60). Queda decidir si el umbral estaba mal calibrado o si las bolas deberían salir
    más vivas.

**Why:** son las cuatro cosas que ningún test puede contestar —calidad percibida, material real
suyo, criterio de producto— más la pasada e2e, que necesita su dev server porque él es quien lo
arranca. Sin esto, el trabajo autónomo se acumula sobre decisiones y material sin verificar.

**How to apply:** recordárselo al empezar la siguiente sesión, tachando lo que ya haya hecho. Ver
[[feedback_audioreactive_dev_server]] y [[project_audioreactive_retomar]].

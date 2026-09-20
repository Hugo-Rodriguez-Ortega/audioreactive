---
name: plan-tfg
description: Lee el plan del TFG en Notion y enseña qué toca del software, qué está bloqueado y qué depende de la memoria, comparándolo con el estado real del código y del git. Ámbito audioreactive. Úsala al abrir la sesión y al cerrarla, antes que notas-tfg.
---

# Plan del TFG — lado software

El plan del TFG vive **entero en Notion**, en la base `Plan TFG`, con el software y la memoria
juntos. Esta skill es la mitad del software. La otra mitad la lleva la skill hermana del repo
UDIT, que toca memoria, investigación y branding.

- Portada: https://app.notion.com/p/3dfbf372e0c38196bfc4fada527c78f6
- Base: https://app.notion.com/p/772323efa3fe45e2b7c906b89b8ef761
- Data source: `collection://ac684755-cc1f-4a65-95a1-4916875d4838`

**Notion manda el orden; el repo manda el estado.** El qué, el cuándo y la prioridad salen de la
base. Pero «hecho o no hecho» se decide mirando el código, los tests y el `git log`: ahí no se
puede mentir. Cuando no coincidan, gana el repo y se corrige Notion.

## Al abrir la sesión

1. **Lee la base.** Consulta la data source filtrando `Estado != 'Hecho'` y `Repo` en
   (`audioreactive`, `ambos`). Quédate con lo que tenga fecha próxima, lo `Bloqueado` y lo
   `En curso`.

2. **Compáralo con el código** antes de decir nada:
   - `git log` desde la última fecha que registre la base, y `git describe --tags`.
   - Si una fila dice pendiente, busca en `src/` si ya existe. Esto ya pasó una vez: los stems
     estaban a medias en el árbol y ningún documento lo decía.
   - Comprueba también si hay trabajo **sin commitear** o **sin subir al remoto**. El repo ha
     llegado a acumular 89 commits locales sin push: eso es todo el TFG en un solo disco.

3. **Enseña un resumen corto**:
   - **Lo que toca**: las filas de software con fecha próxima, con sus horas.
   - **Lo que espera a Hugo**: las `Bloqueado` — juzgar la profundidad, probar sus PSD, validar
     decisiones tomadas sin él. Son baratas para él y desbloquean trabajo.
   - **Divergencias**: lo que la base no refleja. Ofrece corregirlo, no lo corrijas callando.
   - **Lo que está esperando a la memoria**: algunas filas de software dependen de documentos del
     repo UDIT (los iconos esperan a la identidad visual). Si es el caso, dilo y no lo empieces.

4. Después de esto, corre `notas-tfg` si hay notas nuevas de Notion que procesar.

## Al cerrar la sesión

Actualiza el `Estado` de las filas tocadas, **solo las de `Repo` = `audioreactive` o `ambos`**.
Las de `UDIT` no se tocan desde aquí.

Al marcar `Hecho`, pon en `Detalle` qué se hizo, con qué fecha y con qué commit o tag, y en `Doc`
el documento o el fichero de código donde vive. Eso es lo que dentro de meses permitirá escribir
el apartado de proceso de la memoria sin reconstruirlo de memoria.

Si al terminar el ROADMAP.md se ha quedado desfasado respecto a lo que dice Notion, corrígelo:
el ROADMAP guarda el *cómo* y el *por qué*, y eso también tiene que estar al día.

## Reglas

- **No crear filas con fecha sin que Hugo lo confirme**; sin fecha, al backlog.
- **No marcar `Hecho` sin verlo en el código.** Un documento que lo afirme no basta.
- El ROADMAP y los `docs/` no dejan de existir: siguen siendo el detalle técnico. Lo que ya no
  hacen es fijar el orden ni el calendario, que solo viven en Notion.
- Las fechas oficiales del TFG salen de `docs/ENTREGAS-TFG.md`, que es copia del repo compartido
  de clases. Si cambian, se cambian allí primero.

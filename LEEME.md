# Traspaso de Audio Reactive al segundo ordenador

Paquete generado el 22 de agosto de 2026 desde el Mac principal, con el repositorio en el
commit `3ae634e` y el tag `v0.06`. Trae el proyecto **y** el contexto con el que Claude Code
trabaja en él, para poder seguir desarrollando en el otro ordenador sin volver a explicar nada.

## Instalación

1. Descomprime el `.zip` (doble clic).
2. Abre la Terminal, entra en la carpeta descomprimida y ejecuta:

   ```
   bash INSTALAR.command
   ```

   Por defecto instala el proyecto en `~/Projects/clients/audioreactive`. Si lo quieres en otro
   sitio, pásalo como argumento: `bash INSTALAR.command ~/donde/sea/audioreactive`.

   *(El doble clic sobre `INSTALAR.command` también funciona, pero macOS suele bloquear los
   ejecutables que vienen dentro de un zip; si sale el aviso de seguridad, usa la orden de arriba.)*

El instalador **no sobrescribe nada**. Si el proyecto ya existe en el destino, se detiene y te
dice que actualices con `git pull` en vez de reinstalar. Si ya tenías `~/.claude/CLAUDE.md` o
alguna skill, deja lo tuyo intacto y avisa.

Después de instalar, quedan tres pasos manuales:

```
cd ~/Projects/clients/audioreactive
pnpm install        # necesita Node >= 22 y pnpm (aquí corre Node 24.18 y pnpm 11.17)
pnpm check          # tsc + oxlint + los 65 tests de Vitest
```

Y para trabajar: `claude` dentro de la carpeta del proyecto. Pégale el texto de
`ARRANQUE-CLAUDE.md` en el primer mensaje.

## Qué lleva el paquete

| Carpeta | Qué es |
|---|---|
| `proyecto/audioreactive/` | El repositorio completo, con `.git` (historial, tags y el remoto de GitHub ya configurado), el `ROADMAP.md` y la memoria del proyecto en `.claude/memory/`. |
| `contexto-claude/transcripciones/` | Las 16 sesiones de Claude Code sobre este proyecto. El instalador las coloca donde Claude las busca, así que allí podrás abrirlas con `claude --resume`. |
| `contexto-claude/CLAUDE.md` | Las reglas globales de trabajo: modo caveman, grilling al arrancar cada tarea, diagnose cuando algo falla. |
| `contexto-claude/skills/` | Las 35 skills globales. Ninguna es específica de Audio Reactive; las útiles aquí son `playwright` y `diagnose`, el resto son de Lejan, Shopify y Figma. |
| `contexto-claude/hooks/` | Los hooks globales, como referencia. **No se activan solos**: para que corran hay que añadirlos a mano a `~/.claude/settings.json` de ese ordenador. |
| `contexto-claude/playwright-lab/` | Los 9 tests de interfaz (`audioreactive-*.js`) que viven fuera del repo. Se ejecutan con `pnpm dev --port 5199 --strictPort` en el proyecto y, desde `~/Claude/playwright-lab`, `node audioreactive-<test>.js 5199`. |

## Qué NO lleva, y por qué

- **`node_modules/`** (217 MB): es un árbol de pnpm lleno de symlinks internos, no sobrevive a
  un zip. Se reconstruye idéntico con `pnpm install` desde `pnpm-lock.yaml`.
- **`dist/`**: se regenera con `pnpm build`.
- **`~/.claude/settings.json`**: sus rutas de hooks y sus 104 reglas de permisos son de este Mac.
  Copiarlo dejaría hooks rotos. Configura ese ordenador a su gusto.
- **Las capturas `audioreactive-*.png` de la raíz** y los PNG que generan los tests: se rehacen solos.

## Acceso al repositorio (importante en el ordenador nuevo)

El repositorio es **privado** y pertenece a la cuenta de GitHub `Hugo-Rodriguez-Ortega`:

    https://github.com/Hugo-Rodriguez-Ortega/audioreactive

El `origin` ya viene configurado dentro del `.git` que trae el paquete, así que no hay que añadir
nada. Pero para que `git pull` y `git push` funcionen hay que autenticarse en ese ordenador **con
esa cuenta**, no con otra:

    gh auth login          # y elegir la cuenta Hugo-Rodriguez-Ortega

Si tienes varias cuentas de GitHub en el mismo Mac, `git` usa la que esté activa en `gh`. Con la
cuenta equivocada, GitHub responde `Repository not found` (así protege los repos privados: no
dice "no tienes permiso", dice que no existe). Para ver cuál está activa y cambiarla:

    gh auth status
    gh auth switch --hostname github.com --user Hugo-Rodriguez-Ortega

## Cómo trabajar en los dos ordenadores

El repositorio remoto (`github.com/Hugo-Rodriguez-Ortega/audioreactive`, privado) es la fuente de
la verdad. A partir de aquí, en cualquiera de los dos Macs:

1. **Al empezar:** `git pull`.
2. **Al terminar:** `pnpm check`, commit, `git push`. Y si fue un cambio grande de interfaz, tag
   anotado antes de empezarlo, como siempre.
3. **La memoria viaja sola**, porque `.claude/memory/` está versionado dentro del repo. Si Claude
   escribe una ficha nueva, hay que commitearla igual que el código — si no, el otro ordenador no
   la verá.
4. **Las transcripciones no se sincronizan.** Este paquete lleva el historial hasta hoy; a partir
   de la instalación, cada Mac acumula el suyo.

Regla de oro: no dejes trabajo sin pushear en un ordenador y te pongas en el otro, porque el
mismo fichero editado en los dos sitios es un conflicto asegurado.

## Si la memoria no carga en el otro ordenador

Claude Code guarda cada proyecto en `~/.claude/projects/<slug>/`, donde el `<slug>` se deriva de
la ruta del proyecto. El instalador calcula ese nombre y crea dentro un enlace `memory` que apunta
a `.claude/memory/` del repo. Si tras la primera sesión ves que Claude no menciona la memoria:

```
ls ~/.claude/projects/
```

Si aparece una carpeta distinta de la que creó el instalador, crea el enlace también ahí:

```
ln -s ~/Projects/clients/audioreactive/.claude/memory ~/.claude/projects/<la-carpeta-nueva>/memory
```

## Dos apuntes sobre el estado del proyecto

- El **paquete distribuible** para terceros (`~/Desktop/audioreactive/` + su zip, con `app/`,
  `.servidor/`, `ARRANCAR.command` y `LEEME.txt`) **ya no está en el Escritorio de este Mac**.
  La ficha de memoria explica cómo regenerarlo desde `dist/`, pero los ficheros de `.servidor/`
  habría que rehacerlos si no hay copia en otro sitio.
- El punto de entrada del trabajo sigue siendo la **Fase 0-mínima** del `ROADMAP.md`.

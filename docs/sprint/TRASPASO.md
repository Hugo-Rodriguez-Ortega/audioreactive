# Traspaso del sprint de software (2026-12-28 → 2027-01-03)

Para continuar en otra sesión o cuenta: leer este archivo y seguir por «Siguiente».

## Reglas del sprint (decididas por Hugo)

- Agentes en paralelo, una rama `sprint/<tema>` por worktree en `~/Projects/clients/ar-sprint/`.
- Arreglos y rendimiento que pasen la batería completa entran solos en `main`.
- Las funciones nuevas esperan a que Hugo las pruebe.
- El push se pregunta. Las dudas se le mandan como notificación de Tower (`mcp__tower__preguntar`).
- No hacer `git commit -a`: `main` tiene cambios de Hugo sin commit.
- Punto de vuelta atrás: tag `pre-sprint-opus`.

## Estado

| Rama | Commit | Estado |
|---|---|---|
| `main` | `355796f` | Incluye los 15 bugs. Batería desde caché fría: 558 unitarios, 70/70 e2e, dos golden idénticos. Sin push |
| `sprint/secuencia` | `ab690d0` | Efecto «Secuencia» construido. Falta que Hugo lo pruebe |
| `sprint/orbe` | `6221d9c` | Orbe XY construido. Falta que Hugo lo pruebe |
| `sprint/grupos` | `8783036` | Solo diseño: apartado de efectos complejos (orden: Emisor, Secuencia, Clonador) |
| `sprint/particulas` | `4f54ced` | Solo diseño del emisor |
| `sprint/escritorio` | `d1228c4` | Informe: recomienda Electron. Decide Hugo |
| `sprint/rendimiento` | `dc1ff20` | Solo línea base; `scripts/bench-memory.mjs` sin commit |

`secuencia` y `orbe` se fusionan sin conflicto con `main` (cada una por separado).

## Siguiente

1. **Relanzar rendimiento** (Hugo dijo que sí). Mirar primero la memoria: el heap pasa de 119 a 728 MB tras crear y borrar 100 capas (sin verificar).
2. **Construir el emisor de partículas** junto con su apartado del panel. Leer `docs/sprint/particulas.md` y `docs/sprint/grupos.md` de sus ramas. Partir de `main`.
3. Poner `sprint/secuencia` al día con `main` y repetir sus golden: su agente dijo que fallaban también en la base, pero la batería de `main` los dio idénticos.
4. Segunda tanda: las 10 ideas de uso de la auditoría (idea-17 del Hub).

## Decisiones del emisor (Hugo, 2026-12-28)

- Todos los parámetros que tenga sentido deben poder reaccionar al audio: número de partículas, propiedades de cada una y movimiento.
- El contenido del grupo (o lo enlazado) son las partículas, elegidas al azar. Los originales no se dibujan aparte.
- Formas: punto, arriba a abajo, abajo a arriba y confeti con gravedad. Se puede añadir alguna más si se considera imprescindible.

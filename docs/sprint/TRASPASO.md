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
| `main` | `sprint/bugs` | Incluye los 15 bugs, rendimiento y el arreglo del autoguardado. 557 unitarios, 70/70 e2e, dos golden idénticos. Sin push |
| `sprint/emisor` | `40972db` | Emisor y apartado «Efecto de grupo» construidos. 582 unitarios, 70/71 e2e (`reloj-central`, intermitente). Falta que Hugo lo pruebe |
| `sprint/secuencia` | `ab690d0` | Efecto «Secuencia» construido. Por el código, su disparo no recibe el audio: adaptarlo al contrato del emisor antes de que Hugo lo pruebe |
| `sprint/orbe` | `6221d9c` | Orbe XY construido. Falta que Hugo lo pruebe |
| `sprint/grupos` | `8783036` | Solo diseño: apartado de efectos complejos (orden: Emisor, Secuencia, Clonador) |
| `sprint/particulas` | `4f54ced` | Solo diseño del emisor |
| `sprint/escritorio` | `d1228c4` | Informe: recomienda Electron. Decide Hugo |
| `sprint/rendimiento` | `50a8485` | Fusionada en `main`. No había fuga de memoria: era retención del historial de deshacer |

`secuencia` y `orbe` se fusionan sin conflicto con `main` (cada una por separado).

## Siguiente

1. Hugo prueba el emisor (pasos en `docs/sprint/emisor.md` de su rama). Con su visto bueno, fusionarlo.
2. Adaptar `sprint/secuencia` al emisor con la receta de ese mismo documento y repetir su batería.
3. Hecho: autoguardado arreglado. `reloj-central` fallaba con la máquina cargada; el test ya espera a que se abran las tarjetas.
4. Segunda tanda: las 10 ideas de uso de la auditoría (idea-17 del Hub).
5. Decide Hugo (REN-5): «Brillo» más rápido en capas pequeñas, con diferencias al exportar a ×2 y ×3. Ver `docs/sprint/rendimiento.md`.

Al lanzar pruebas desde Tower, arrancar vite con `NODE_ENV=development`: Tower exporta `production` y los e2e no encuentran `window.__store`.

## Decisiones del emisor (Hugo, 2026-12-28)

- Todos los parámetros que tenga sentido deben poder reaccionar al audio: número de partículas, propiedades de cada una y movimiento.
- El contenido del grupo (o lo enlazado) son las partículas, elegidas al azar. Los originales no se dibujan aparte.
- Formas: punto, arriba a abajo, abajo a arriba y confeti con gravedad. Se puede añadir alguna más si se considera imprescindible.

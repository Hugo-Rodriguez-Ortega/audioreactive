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
| `main` | `sprint/grupos-cierre` | Bugs, rendimiento, autoguardado y los tres efectos de grupo (Emisor con capas de fuera, Secuencia y Clonador), aceptados por Hugo el 2026-12-29. 606 unitarios; e2e 73/75 y los dos restantes pasan 3 de 3 al repetirlos; golden idénticos. Sin push |
| `sprint/emisor` | `40972db` | Fusionada en `main` a través de `sprint/grupos-cierre` |
| `sprint/secuencia` | `ab690d0` | Fusionada en `main` a través de `sprint/grupos-cierre` |
| `sprint/orbe` | `6221d9c` | Orbe XY construido. Falta que Hugo lo acepte. Da conflicto con `main` en `VisualEngine.ts` |
| `sprint/grupos` | `8783036` | Solo diseño: apartado de efectos complejos (orden: Emisor, Secuencia, Clonador) |
| `sprint/particulas` | `4f54ced` | Solo diseño del emisor |
| `sprint/escritorio` | `d1228c4` | Informe: recomienda Electron. Decide Hugo |
| `sprint/rendimiento` | `50a8485` | Fusionada en `main`. No había fuga de memoria: era retención del historial de deshacer |

`secuencia` y `orbe` se fusionan sin conflicto con `main` (cada una por separado).

## Siguiente

1. Agente «pruebas» (`sprint/pruebas`): versión compilada, `.arproj` de Hugo, canción larga y vídeos del emisor y el orbe.
2. Con el visto bueno de Hugo al orbe, resolver el conflicto y fusionarlo.
3. App de Mac con Electron (`docs/sprint/escritorio.md` de `sprint/escritorio`): es lo que Hugo quiere después.
4. Segunda tanda: las 10 ideas de uso de la auditoría (idea-17 del Hub).
5. Decide Hugo (REN-5): «Brillo» más rápido en capas pequeñas, con diferencias al exportar a ×2 y ×3. Ver `docs/sprint/rendimiento.md`.

Al lanzar pruebas desde Tower, arrancar vite con `NODE_ENV=development`: Tower exporta `production` y los e2e no encuentran `window.__store`.

## Decisiones del emisor (Hugo, 2026-12-28)

- Todos los parámetros que tenga sentido deben poder reaccionar al audio: número de partículas, propiedades de cada una y movimiento.
- El contenido del grupo (o lo enlazado) son las partículas, elegidas al azar. Los originales no se dibujan aparte.
- Formas: punto, arriba a abajo, abajo a arriba y confeti con gravedad. Se puede añadir alguna más si se considera imprescindible.

Los golden «inestables» eran una carrera de la prueba (esperaba a `activeId` y no a `loadedId`); corregido el 2026-12-29. El render es determinista.

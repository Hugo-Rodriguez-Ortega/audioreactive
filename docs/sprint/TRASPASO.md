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
| `main` | `sprint/orbe` | Bugs, rendimiento, autoguardado, Emisor, Secuencia, Clonador y Orbe XY, aceptados por Hugo el 2026-12-29. 612 unitarios; e2e 74/76 con carga y los dos restantes (`video-clip`, `profundidad-guardada`) pasan 3 de 3 al repetirlos; golden idénticos. Sin push |
| `sprint/emisor` | `40972db` | Fusionada en `main` a través de `sprint/grupos-cierre` |
| `sprint/secuencia` | `ab690d0` | Fusionada en `main` a través de `sprint/grupos-cierre` |
| `sprint/orbe` | `48a7b48` | Fusionada en `main` |
| `sprint/grupos` | `8783036` | Solo diseño: apartado de efectos complejos (orden: Emisor, Secuencia, Clonador) |
| `sprint/particulas` | `4f54ced` | Solo diseño del emisor |
| `sprint/escritorio` | `d1228c4` | Informe: recomienda Electron. Decide Hugo |
| `sprint/arreglos` | en curso | Fallos de la versión compilada (`docs/sprint/pruebas.md`): profundidad sobre vídeo, lanzador, Trails y menores. Entran en `main` si pasan la batería |
| `sprint/app-mac` | en curso | App de Mac con Electron: ventana y empaquetado. Espera la aceptación de Hugo |
| `sprint/rendimiento` | `50a8485` | Fusionada en `main`. No había fuga de memoria: era retención del historial de deshacer |


## Siguiente

1. Cerrar `sprint/arreglos` y fusionarla.
2. App de Mac: enseñar la fase 1 a Hugo. Medir Electron contra Chrome con el Mac en reposo antes de seguir con ProRes.
3. Medir los stems de una canción de 10 minutos con el Mac en reposo. Orbe: con un SVG de una copia y giro automático, la figura casi desaparece al pasar por detrás.
4. Segunda tanda: las 10 ideas de uso de la auditoría (idea-17 del Hub).
5. Decide Hugo (REN-5): «Brillo» más rápido en capas pequeñas, con diferencias al exportar a ×2 y ×3. Ver `docs/sprint/rendimiento.md`.

Al lanzar pruebas desde Tower, arrancar vite con `NODE_ENV=development`: Tower exporta `production` y los e2e no encuentran `window.__store`.

## Decisiones del emisor (Hugo, 2026-12-28)

- Todos los parámetros que tenga sentido deben poder reaccionar al audio: número de partículas, propiedades de cada una y movimiento.
- El contenido del grupo (o lo enlazado) son las partículas, elegidas al azar. Los originales no se dibujan aparte.
- Formas: punto, arriba a abajo, abajo a arriba y confeti con gravedad. Se puede añadir alguna más si se considera imprescindible.

Hugo usa el Mac mientras trabajan los agentes: ninguna prueba puede abrir ventanas ni diálogos en pantalla.

Los golden «inestables» eran una carrera de la prueba (esperaba a `activeId` y no a `loadedId`); corregido el 2026-12-29. El render es determinista.

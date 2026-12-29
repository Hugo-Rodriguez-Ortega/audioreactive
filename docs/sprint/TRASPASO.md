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
| `main` | `55129b2` | Bugs, rendimiento, autoguardado, efectos de grupo, Orbe XY y arreglos de la versión compilada. 626 unitarios, 76/76 e2e y golden idénticos. Subido a GitHub el 2026-12-29, con la app de Mac |
| `sprint/emisor` | `40972db` | Fusionada en `main` a través de `sprint/grupos-cierre` |
| `sprint/secuencia` | `ab690d0` | Fusionada en `main` a través de `sprint/grupos-cierre` |
| `sprint/orbe` | `48a7b48` | Fusionada en `main` |
| `sprint/grupos` | `8783036` | Solo diseño: apartado de efectos complejos (orden: Emisor, Secuencia, Clonador) |
| `sprint/particulas` | `4f54ced` | Solo diseño del emisor |
| `sprint/escritorio` | `d1228c4` | Informe: recomienda Electron. Decide Hugo |
| `sprint/arreglos` | `55129b2` | Fusionada en `main`. Queda sin arreglar el export que a veces no se repite igual (`docs/sprint/arreglos.md`) |
| `sprint/app-mac` | `d1c347f` | Fusionada en `main`. Fase 1 aceptada por Hugo el 2026-12-29. Faltan icono, firma y fase 2 (ProRes) |
| `sprint/rendimiento` | `50a8485` | Fusionada en `main`. No había fuga de memoria: era retención del historial de deshacer |


## Segunda tanda (decidida por Hugo el 2026-12-29)

- Guías, imán, margen, retícula, candado y «solo esta»: aceptadas y fusionadas en `main` (`dba837d`; `pnpm check` 640, e2e 77/77, dos golden idénticos). El documento pasa a la versión 24.
- Remates fusionados en `main` (`4d52e6b`): «Superponer» y mezclas en capas con máscara, orbe de una copia, medida de stems de 10 minutos (ver `remates.md`).
- Esperan la aceptación de Hugo: ProRes (`sprint/prores`, `2ed6df5`), texto sobre trazado (`sprint/texto-trazado`, `f25c92d`), «Escucha al sonido» (`sprint/escucha`, `9ce4299`) y versiones con nombre (`sprint/versiones`, `0669980`).
- Varios formatos: diseñado y acordado (`../ar-sprint/formatos-plan.md`); se construye cuando lo anterior esté en `main`.
- Los controles de texto (suavizado, trazo recto, centrado) y el texto y la flecha nuevos de «Escucha» aún no los ha visto.
- Descartado por ahora: bucle por compases y GIF.

## Siguiente

1. App de Mac, fase 2 (ProRes), cuando Hugo diga. Sin probar: permisos de micrófono, cámara y sonido del Mac. H.264 medido frente a Chrome `headless`: repetir con Chrome visible si la decisión depende de ello.
2. Hugo prueba el doble clic en `ARRANCAR.command` con el próximo paquete.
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

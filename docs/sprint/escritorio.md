# App de escritorio: decisión, medidas y plan

Fecha: 2026-12-28 · rama `sprint/escritorio` · spike en `scripts/spike-escritorio/`

## Recomendación

**Electron para la app de Mac, y mantener la web y el paquete actual como están.**

La app arranca y exporta en Electron sin tocar `src/`: conserva las carpetas, las fuentes del sistema y los hilos de los stems. En el spike ya sale un ProRes 4444 desde el mismo bucle del export.

Tauri es viable y pesa mucho menos. El motivo para no elegirlo no es WebCodecs ni WebGL, que en este Mac van bien. Es que obliga a rehacer cuatro piezas (diálogos, carpeta, fuentes y aislamiento), a añadir Rust al proyecto y a depender de la versión de WebKit de cada Mac.

**Cambiaría la decisión** que el tamaño de la descarga fuera un requisito. Esto corrige el ROADMAP (fila 12), que daba Tauri por hecho; no lo he editado, a la espera de que Hugo decida.

## Qué se ha probado

- **WKWebView real**, el motor que usa Tauri en Mac, con un arnés en Swift (`wkprobe.swift`). No es Playwright WebKit (no está instalado) ni una app de Tauri.
- **Electron 45.8.2** (Chromium 156), instalado en una carpeta temporal. No es dependencia del repo.
- La misma compilación, la misma escena y el mismo script (`exportar.js`) en los dos.
- Mac con Apple Silicon y macOS 26.5.1. **Rust no está instalado y no se ha instalado**, así que no hay spike de Tauri.

## Qué se rompe en WKWebView

| Pieza | WKWebView | Electron | Consecuencia en Tauri |
|---|---|---|---|
| WebCodecs (H.264, H.265, VP9, AV1, AAC, Opus) | ✅ exportan los cuatro códecs | ✅ | Bien en Safari 26. `AudioEncoder` no existe antes de esa versión |
| WebGL2 (16384 px, 16 samplers, flotantes) | ✅ | ✅ | Nada |
| WebGPU | ✅ hay adaptador | ✅ | Llegó con Safari 26. El modelo de profundidad no se ha probado |
| `SharedArrayBuffer` con protocolo propio (`app://`) | ❌ aun con COOP y COEP | ✅ | Los stems caen a un hilo |
| `SharedArrayBuffer` con `http://localhost` | ✅ | no probado | Habría que servir la app desde un puerto local |
| Workers de ONNX (stems) | ✅ con y sin hilos | ✅ | Funciona; cambia la velocidad |
| `showSaveFilePicker`, `showDirectoryPicker` | ❌ | ✅ existen | Diálogos nativos nuevos, o no hay secuencia PNG ni escritura a disco |
| `queryLocalFonts` | ❌ | ✅ existe | Leer las fuentes del sistema en Rust |
| `getDisplayMedia`, cámara y micro | ✅ solo con las claves de uso en `Info.plist` | ✅ existe | Captura sin probar: exige aceptar el permiso a mano |
| ProRes o vídeo con alfa desde WebCodecs | ❌ | ❌ | Codificador nativo en los dos casos |
| Cuota de IndexedDB | 19 GB | 75 GB | Suficiente, menor que en Chromium |

«Existe» quiere decir que la API está presente; los diálogos no se han abierto. La cabecera COOP/COEP sí se puede configurar en Tauri desde la 2.1, y su documentación la relaciona con `SharedArrayBuffer`. En la prueba con un protocolo propio de WKWebView no bastó. Falta confirmarlo en Tauri de verdad.

## Medidas

Escena de 1920 × 1080, 4 s a 30 fps, elipse con desenfoque y Bolas. Fotogramas por segundo de export (más es mejor); stems de 8 s de audio.

| Prueba | WKWebView | Electron, pasada 1 | Electron, pasada 2 |
|---|---:|---:|---:|
| H.264 | 196 | 182 | 43 |
| H.265 | 182 | 81 | 45 |
| VP9 | 137 | 50 | 36 |
| AV1 | 117 | 37 | 24 |
| ProRes 4444 pasando PNG | 34 | 24 | 19 |
| ProRes 4444 pasando RGBA | 86 | 15 (por `fetch`) | 26 (por IPC) |
| Stems con hilos | 14,4 s y 17,6 s | 38 s | 42,6 s |
| Stems sin hilos (`app://`) | 39,3 s | — | — |

⚠️ **No sirven para afirmar cuánto más lento es Electron.** Las pasadas no se hicieron con el Mac en reposo y H.264 varió de 182 a 43 entre una y otra. Sí apuntan en contra de la recomendación: Electron salió por detrás en todas las pruebas. Hay que repetirlas con el Mac libre antes de cerrar la decisión (fase 0).

- Los cuatro `.mov` son ProRes 4444 de 120 fotogramas con canal alfa en el formato. En WebKit, el fotograma comparado por la vía PNG y por la RGBA es idéntico.
- **La transparencia no está validada**: no se comprobó una escena con fondo transparente. `readPixels` devuelve alfa premultiplicado y ProRes suele esperarlo recto, así que la vía RGBA puede necesitar conversión.
- En la segunda pasada, Electron tardó unos 18 minutos en cerrarse después de terminar. No sé la causa.

## Las tres opciones

| | Web y paquete actual | Electron | Tauri |
|---|---|---|---|
| Cambios en la app | Ninguno | Ventana, protocolo y destino ProRes | Lo mismo, más diálogos, carpeta, fuentes y aislamiento |
| Lenguaje nuevo | No | No (Node) | Rust |
| Motor | El Chrome del usuario | Chromium fijado por nosotros | El WebKit de cada Mac |
| ProRes | No desde el navegador | Sí, probado con ffmpeg | Sí, con ffmpeg; sin probar en Tauri |
| Tamaño del contenedor | 0 | 254 MB; 128 MB en zip | Pequeño; sin medir |
| Dónde viven los proyectos | Perfil de Chrome y puerto | Carpeta propia de la app | Carpeta propia de la app |
| Mantenimiento | El de ahora | Seguir las versiones de Chromium | Probar en varias versiones de macOS |

A cualquiera se le suman unos 190 MB de modelos y 26 MB de la app. Una PWA instalable daría icono y ventana, pero no ProRes ni carpetas sin volver a pedir permiso.

## Firma en Mac

- Para distribuir sin avisos hacen falta el Apple Developer Program (99 $ al año), firma Developer ID y notarización. Vale igual para Electron y para Tauri.
- Sin notarizar, el usuario tiene que ir a Ajustes → Privacidad y seguridad → «Abrir igualmente». Para el tribunal o unos pocos testers es asumible.
- En este Mac no hay ninguna identidad de firma instalada.

## Migrar los proyectos

La app de escritorio **no puede leer** el IndexedDB de Chrome: es otro origen y otro perfil. El camino seguro es el `.arproj`, que ya existe:

1. En la web, un botón «Exportar todos» que escriba un `.arproj` por proyecto en una carpeta.
2. En la app, importar varios `.arproj` a la vez.
3. Los presets van aparte, en `localStorage`: hay que incluirlos. La caché de stems se recalcula.
4. No borrar nada en Chrome. El usuario comprueba y decide.

El origen de la app (`app://localhost`) debe quedar fijo desde la primera versión: cambiarlo dejaría los proyectos inaccesibles.

## Plan por fases

| Fase | Qué | Hecho cuando |
|---|---|---|
| 0 · Confirmar | Repetir las medidas con el Mac en reposo, con un tema y un proyecto reales; mirar el cierre lento | Electron exporta H.264 a un ritmo aceptable para Hugo y cierra bien |
| 1 · Ventana | Electron en el repo, protocolo `app://`, permisos en `Info.plist`, navegación externa bloqueada, empaquetado | La app abre sin terminal, sin red y conserva un proyecto al reiniciar |
| 2 · ProRes | Un tercer `FrameSink` que mande fotogramas y audio al codificador nativo; cancelar borra el fichero a medias | Un ProRes 4444 con transparencia y sonido se abre bien en After Effects o Resolve |
| 3 · Migración | «Exportar todos», importación múltiple y presets | Los proyectos de Hugo se abren iguales en la app |
| 4 · Carpeta por proyecto | Proyectos como ficheros (fila 13c del ROADMAP) | Guardar y abrir sin IndexedDB |
| 5 · Distribuir | Firma y notarización si Hugo paga la cuenta; si no, zip con instrucciones | Se instala en un Mac que no es el suyo |

Para el TFG bastan las fases 0 a 3. Windows queda fuera: no se ha probado nada allí.

Pendiente en la fase 2: el spike usa el ffmpeg de Homebrew, que no se puede dar por instalado. Hay que incluir uno propio y sus licencias en el `NOTICE`, o usar AVFoundation. El puente del spike acepta argumentos de ffmpeg desde la página: **no se debe reutilizar en producción**; allí la página solo debe elegir un formato de una lista cerrada.

## Repetir el spike

```bash
NODE_ENV=development node node_modules/vite/bin/vite.js build --mode development --outDir /tmp/ar-esc/dist
swiftc -O scripts/spike-escritorio/wkprobe.swift -o /tmp/ar-esc/wkprobe
/tmp/ar-esc/wkprobe /tmp/ar-esc/dist scripts/spike-escritorio/exportar.js
mkdir -p /tmp/ar-electron && cd /tmp/ar-electron && npm init -y && npm i electron@45
npx electron <repo>/scripts/spike-escritorio/electron.cjs /tmp/ar-esc/dist <repo>/scripts/spike-escritorio/exportar.js /tmp/ar-esc/out
```

`capacidades.js` da la tabla de APIs. `wkprobe` usa un almacén temporal: la cuota de 19 GB y la cámara se midieron con una variante de almacén persistente e `Info.plist` incrustado.

## Fuentes (consultadas el 2026-12-28)

- Tauri: [versiones del webview](https://v2.tauri.app/reference/webview-versions/) · [cabeceras HTTP](https://v2.tauri.app/security/http-headers/) · [plugin localhost](https://v2.tauri.app/plugin/localhost/), que avisa de «considerable security risks» · [firma en macOS](https://v2.tauri.app/distribute/sign/macos/)
- Electron: [protocol](https://www.electronjs.org/docs/latest/api/protocol) · [desktopCapturer](https://www.electronjs.org/docs/latest/api/desktop-capturer), con audio del sistema en macOS 14.2 o posterior · [firma](https://www.electronjs.org/docs/latest/tutorial/code-signing) · [versiones](https://releases.electronjs.org/)
- WebKit: [Safari 26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) · [cuotas de almacenamiento](https://webkit.org/blog/14403/updates-to-storage-policy/)
- Apple: [abrir apps sin notarizar](https://support.apple.com/en-us/102445)

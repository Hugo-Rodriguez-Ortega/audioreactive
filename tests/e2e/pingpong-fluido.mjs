/**
 * La vuelta del ping-pong, fluida en la vista previa (2026-09-19, punto 2b).
 *
 * Con un MP4 H.264 de verdad (hecho aquí con mediabunny: 4 s, un color que
 * cambia con el tiempo) en ida y vuelta, reproduciendo:
 *
 *  - se fabrica la copia al revés del tramo en segundo plano;
 *  - en la VUELTA se enseña esa copia, reproduciéndose (no el original parado
 *    a golpe de búsquedas), y con el fotograma que toca;
 *  - en pausa, y al exportar, vuelve a mandar el ORIGINAL.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/pingpong-fluido.mjs 5199
 */

import { chromium } from 'playwright'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

const fallos = []
const check = (nombre, condicion, detalle = '') => {
  if (condicion) console.log(`  ok    ${nombre}`)
  else {
    console.error(`  FAIL  ${nombre}${detalle ? ` — ${detalle}` : ''}`)
    fallos.push(nombre)
  }
}

function escribirWav(ruta, segundos) {
  const RATE = 22050
  const n = RATE * segundos
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVE', 8)
  b.write('fmt ', 12)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
const erroresConsola = []
// El test importa mediabunny por su cuenta (para fabricar el vídeo) desde otra
// ruta que la app, y mediabunny avisa de que se ha cargado dos veces: es cosa
// del test, no de la aplicación.
pagina.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('Mediabunny was loaded twice')) erroresConsola.push(m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const dir = mkdtempSync(join(tmpdir(), 'pingpong-'))
  escribirWav(join(dir, 'silencio.wav'), 20)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'silencio.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 19, null, { timeout: 15000 })

  // --- Un MP4 de 4 s cuyo ROJO sube con el tiempo (0 → 255) ---------------------
  const id = await pagina.evaluate(async () => {
    const mb = await import('/node_modules/.vite/deps/mediabunny.js')
    const W = 640, H = 360, FPS = 30, SEG = 4
    const c = new OffscreenCanvas(W, H)
    const g = c.getContext('2d')
    const out = new mb.Output({ format: new mb.Mp4OutputFormat(), target: new mb.BufferTarget() })
    const src = new mb.CanvasSource(c, { codec: 'avc', bitrate: 4e6, keyFrameInterval: 2 })
    out.addVideoTrack(src, { frameRate: FPS })
    await out.start()
    for (let i = 0; i < FPS * SEG; i++) {
      g.fillStyle = `rgb(${Math.round((i / (FPS * SEG - 1)) * 255)},40,40)`
      g.fillRect(0, 0, W, H)
      await src.add(i / FPS, 1 / FPS)
    }
    await out.finalize()
    const url = URL.createObjectURL(new Blob([out.target.buffer], { type: 'video/mp4' }))
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    st.setState({ format: { id: 't', label: 't', width: 640, height: 360 }, canvasColor: '#000000', loopEnabled: false })
    const capa = s().addLayer(url, 'rojo.mp4', 'video')
    for (let i = 0; i < 60 && !(window.__engine?.videoDuration(capa) > 0); i++) await new Promise((r) => setTimeout(r, 100))
    s().setPingPong(capa, true)
    return capa
  })

  // --- Se fabrica la copia al revés ---------------------------------------------
  await pagina.getByRole('button', { name: 'Reproducir' }).click()
  const lista = await pagina
    .waitForFunction((id) => window.__engine.views.get(id)?.reverso?.listo === true, id, { timeout: 30000 })
    .then(() => true)
    .catch(() => false)
  check('la copia al revés se prepara sola', lista)

  // --- En la vuelta se enseña la copia, reproduciéndose ---------------------------
  // Ciclo de 8 s: la vuelta ocupa de 4 a 8 (y de 12 a 16…).
  await pagina.waitForFunction(() => {
    const t = window.__engine.currentSongTime % 8
    return t > 5 && t < 7
  }, null, { timeout: 20000 })
  await pagina.waitForTimeout(300)
  const vuelta = await pagina.evaluate((id) => {
    const v = window.__engine.views.get(id)
    const g = document.createElement('canvas')
    g.width = g.height = 1
    const gx = g.getContext('2d')
    gx.drawImage(window.__engine.app.canvas, 0, 0, 1, 1)
    const rojo = gx.getImageData(0, 0, 1, 1).data[0]
    return {
      usaCopia: v.sprite.texture === v.reverso.texture,
      copiaSonando: !v.reverso.video.paused,
      originalParado: v.video.paused,
      tiempo: window.__engine.currentSongTime % 8,
      rojo,
    }
  }, id)
  check('en la vuelta se ve la copia al revés', vuelta.usaCopia, JSON.stringify(vuelta))
  check('y se está reproduciendo (no a golpe de búsquedas)', vuelta.copiaSonando && vuelta.originalParado)
  // En la vuelta, en el instante t (de 4 a 8) toca el fotograma 8 − t del original.
  const esperado = ((8 - vuelta.tiempo) / 4) * 255
  check('con el fotograma que toca', Math.abs(vuelta.rojo - esperado) < 45, `rojo ${vuelta.rojo}, esperado ~${esperado.toFixed(0)}`)

  // --- En pausa, el original ---------------------------------------------------------
  await pagina.getByRole('button', { name: 'Pausar' }).click()
  await pagina.waitForTimeout(300)
  const pausa = await pagina.evaluate((id) => {
    const v = window.__engine.views.get(id)
    return v.sprite.texture === v.texturaVideo
  }, id)
  check('en pausa manda el original (fotograma exacto)', pausa)

  // --- Al exportar, el original ---------------------------------------------------------
  const exp = await pagina.evaluate(async (id) => {
    const e = window.__engine
    e.beginOffline(1, 6)
    try {
      await e.seekVideos(6)
      const v = e.views.get(id)
      return v.sprite.texture === v.texturaVideo
    } finally {
      e.endOffline()
    }
  }, id)
  check('al exportar manda el original', exp)

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

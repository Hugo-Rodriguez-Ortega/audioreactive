/**
 * Entrada de audio en directo: micrófono / interfaz y pestaña o pantalla.
 *
 * Todo por la interfaz (el panel Audio), con los dispositivos falsos de Chromium:
 * un micrófono que pita y una captura de pantalla con audio que se acepta sola.
 * Lo que se vigila son los fallos que dan una pantalla plausible:
 *
 *  - que la entrada esté «activa» pero el analizador no reciba nada;
 *  - que suene por los altavoces (realimentación con un micro de verdad);
 *  - que el tiempo de canción no avance y los LFOs se queden quietos;
 *  - que siga habiendo play, scrub, Detectar o export offline sin pista;
 *  - que un corte (desenchufar, «Dejar de compartir») pase desapercibido;
 *  - que al recargar se abra sola, o que al volver al fichero algo quede roto.
 *
 * La captura REAL de una pestaña de YouTube o del audio del sistema no se puede
 * automatizar: se comprueba a mano.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/directo-audio.mjs 5199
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
  const RATE = 44100
  const n = Math.round(RATE * segundos)
  const b = Buffer.alloc(44 + n * 4)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 4, 4)
  b.write('WAVE', 8)
  b.write('fmt ', 12)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(2, 22)
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 4, 28)
  b.writeUInt16LE(4, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 12000)
    b.writeInt16LE(v, 44 + i * 4)
    b.writeInt16LE(v, 44 + i * 4 + 2)
  }
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch({
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--auto-select-desktop-capture-source=Entire screen',
    '--auto-accept-this-tab-capture',
  ],
})
const contexto = await navegador.newContext({ viewport: { width: 1500, height: 950 } })
const pagina = await contexto.newPage()
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

const boton = (nombre) => pagina.getByRole('button', { name: nombre, exact: true })
const selectorFuente = () => pagina.locator('select').filter({ has: pagina.locator('option[value="device"]') })
const estado = () =>
  pagina.evaluate(() => {
    const a = window.__audio
    const s = window.__store.getState()
    return {
      activo: a.liveActive,
      info: a.liveInfo,
      salida: a.estadoSalida,
      latencia: a.visualLatency,
      status: s.live.status,
      error: s.live.error,
      fuente: s.audioSource,
      playing: s.isPlaying,
    }
  })
const energiaMaxima = () =>
  pagina.evaluate(async () => {
    let max = 0
    for (let i = 0; i < 40; i++) {
      window.__audio.beginFrame()
      max = Math.max(max, window.__audio.getEnergy(20, 20000))
      await new Promise((r) => setTimeout(r, 50))
    }
    return max
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, { timeout: 15000 })

  // --- 1· Micrófono / interfaz ------------------------------------------
  await boton('En directo').click()
  await selectorFuente().selectOption('device')
  await boton('● Activar').click()
  await pagina.waitForFunction(() => window.__audio.liveActive, null, { timeout: 10000 })
  const mic = await estado()
  check('el micrófono se activa', mic.activo && mic.status === 'on' && mic.info?.kind === 'device', JSON.stringify(mic))
  check('nunca por los altavoces (monitor a 0)', mic.salida.monitor === 0 && mic.salida.fuente === 'live')
  check('sin latencia visual que restar', mic.latencia === 0)
  check('el analizador recibe la entrada', (await energiaMaxima()) > 0)

  const t0 = await pagina.evaluate(() => window.__engine.currentSongTime)
  await pagina.waitForTimeout(900)
  const t1 = await pagina.evaluate(() => window.__engine.currentSongTime)
  check('el tiempo de canción avanza en directo (LFOs y vídeos se mueven)', t1 - t0 > 0.5, `${t0} → ${t1}`)

  // El micrófono falso de Chromium pita a intervalos: una sola lectura puede caer
  // en el silencio entre pitidos. Se toma el máximo durante un segundo y medio.
  const anchoMedidor = await pagina.locator('.live-meter-fill').evaluate(async (el) => {
    let max = 0
    for (let i = 0; i < 30; i++) {
      max = Math.max(max, parseFloat(el.style.width) || 0)
      await new Promise((r) => setTimeout(r, 50))
    }
    return max
  })
  check('el medidor de nivel se mueve', anchoMedidor > 0, String(anchoMedidor))
  check('la barra dice EN DIRECTO', (await pagina.locator('.live-strip.on').textContent())?.includes('EN DIRECTO'))

  check('no hay play', await pagina.locator('button[aria-label="Reproducir"]').isDisabled())
  await pagina.evaluate(() => document.activeElement?.blur?.())
  await pagina.keyboard.press('Space')
  await pagina.waitForTimeout(200)
  check('Espacio no reproduce nada', (await estado()).playing === false)
  check('Detectar BPM desactivado', await boton('⌁ Detectar').isDisabled())
  check('Grabar disponible', !(await pagina.getByRole('button', { name: 'Grabar' }).isDisabled()))
  const exportarVideo = pagina.getByRole('button', { name: '⏺ Exportar vídeo' })
  if (await exportarVideo.count()) check('el export offline de vídeo se desactiva', await exportarVideo.isDisabled())

  await pagina.locator('input[type=range][min="-24"]').fill('6')
  check('la sensibilidad llega al motor', (await pagina.evaluate(() => window.__audio.liveTrimDb)) === 6)

  await boton('■ Parar').click()
  const parado = await estado()
  check('Parar desconecta y devuelve los altavoces', !parado.activo && parado.salida.monitor === 1 && parado.status === 'idle')

  // --- 2· Un corte (desenchufar) se cuenta -------------------------------
  await boton('● Activar').click()
  await pagina.waitForFunction(() => window.__audio.liveActive, null, { timeout: 10000 })
  await pagina.evaluate(() => {
    window.__audio.liveStream.getAudioTracks()[0].dispatchEvent(new Event('ended'))
  })
  await pagina.waitForTimeout(200)
  const cortado = await estado()
  check('un corte desconecta y lo explica', !cortado.activo && cortado.status === 'error' && /desconectado/.test(cortado.error ?? ''), JSON.stringify(cortado))
  check('la barra dice que se cortó', (await pagina.locator('.live-strip').textContent())?.includes('cortado'))

  // --- 3· Pestaña o pantalla ---------------------------------------------
  await selectorFuente().selectOption('display')
  await boton('● Activar').click()
  await pagina.waitForFunction(() => window.__audio.liveActive, null, { timeout: 10000 })
  const pantalla = await estado()
  check('la captura de pantalla con audio se activa', pantalla.activo && pantalla.info?.kind === 'display', JSON.stringify(pantalla))
  check('sin pista de vídeo capturando', await pagina.evaluate(() => window.__audio.liveStream.getVideoTracks().length === 0))
  check('y el audio llega', (await energiaMaxima()) > 0)
  await boton('■ Parar').click()

  // Recargar: sigue en «En directo» con la pestaña elegida, pero NO se abre sola.
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, { timeout: 15000 })
  await pagina.waitForTimeout(500)
  const recargado = await estado()
  check('al recargar recuerda la fuente y no se activa sola', recargado.fuente === 'live' && !recargado.activo && recargado.status === 'idle', JSON.stringify(recargado))

  // Compartir sin marcar el audio: se explica qué hacer.
  await pagina.evaluate(() => {
    navigator.mediaDevices.getDisplayMedia = async () => document.createElement('canvas').captureStream()
  })
  await boton('● Activar').click()
  await pagina.waitForFunction(() => window.__store.getState().live.status === 'error', null, { timeout: 5000 })
  check('compartir sin audio dice que hay que marcarlo', /Compartir también el audio/.test((await estado()).error ?? ''))

  // --- 4· Vuelta al fichero ----------------------------------------------
  await boton('Fichero').click()
  const dir = mkdtempSync(join(tmpdir(), 'directo-'))
  const wav = join(dir, 'tono.wav')
  escribirWav(wav, 3)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', wav)
  await pagina.waitForFunction(() => window.__store.getState().duration > 0, null, { timeout: 10000 })
  await pagina.locator('button[aria-label="Reproducir"]').click()
  await pagina.waitForFunction(() => window.__store.getState().isPlaying, null, { timeout: 5000 })
  const fichero = await estado()
  check('con fichero vuelve el play y los altavoces', fichero.playing && fichero.salida.monitor === 1 && fichero.salida.fuente === 'file')
  check('y la latencia visual de siempre', fichero.latencia > 0.04)
  await pagina.locator('button[aria-label="Pausar"]').click()

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

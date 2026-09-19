/**
 * Cuándo aparece cada capa en la canción (2026-09-19, punto 8 del plan).
 *
 * Se mide la IMAGEN que sale por el camino del export en instantes concretos,
 * y se usan los gestos de verdad del panel y de la línea de tiempo. Los fallos
 * que se buscan:
 *
 *  - una capa que se sigue viendo fuera de su tramo (o no se ve dentro);
 *  - un grupo recortado cuyos hijos siguen pintándose;
 *  - «⇤ Cabeza» que no toma la posición de la cabeza de reproducción;
 *  - un borde arrastrado en la línea de tiempo que no se pega al pulso (o que
 *    se pega con ⌥, que es justo para soltarlo libre);
 *  - un clic en el lienzo que coge una capa que ahora no se ve.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/tramos.mjs 5199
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
const cerca = (a, b, tol = 0.02) => Math.abs(a - b) <= tol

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
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 6000), 44 + i * 2)
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1600, height: 1000 } })
const erroresConsola = []
pagina.on('console', (m) => m.type() === 'error' && erroresConsola.push(m.text()))

/** Rojo medio del centro del fotograma que exportaría en `t`. */
const rojoEn = (t) =>
  pagina.evaluate(async (t) => {
    const engine = window.__engine
    window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
    engine.beginOffline(1, t)
    try {
      engine.renderFrame(1 / 30, t)
      const g = document.createElement('canvas')
      g.width = g.height = 1
      const gx = g.getContext('2d')
      gx.drawImage(engine.app.canvas, 0, 0, 1, 1)
      return gx.getImageData(0, 0, 1, 1).data[0]
    } finally {
      engine.endOffline()
      window.__audio.setFrozenSpectrum(null)
    }
  }, t)

const tramo = () => pagina.evaluate(() => window.__store.getState().layers[0].span)

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  const dir = mkdtempSync(join(tmpdir(), 'tramos-'))
  const wav = join(dir, 'tono.wav')
  escribirWav(wav, 6)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', wav)
  await pagina.waitForFunction(() => window.__store.getState().duration > 5, null, { timeout: 15000 })

  const id = await pagina.evaluate(async () => {
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    st.setState({
      format: { id: 't', label: 't', width: 160, height: 160 },
      canvasColor: '#000000',
      tempo: { bpm: 120, offset: 0, beatsPerBar: 4, detected: false },
    })
    const l = document.createElement('canvas')
    l.width = l.height = 160
    const c = l.getContext('2d')
    c.fillStyle = '#ff0000'
    c.fillRect(0, 0, 160, 160)
    const capa = s().addLayer(l.toDataURL('image/png'), 'roja.png', 'image')
    s().selectLayer(capa)
    await new Promise((r) => setTimeout(r, 600))
    return capa
  })

  check('sin tramo, la capa está siempre', (await rojoEn(1)) > 200 && (await rojoEn(5)) > 200)

  // --- Tramo de 2 a 4 s ---------------------------------------------------------
  await pagina.evaluate((id) => window.__store.getState().setNodeSpan(id, { start: 2, end: 4 }), id)
  const antes = await rojoEn(1)
  const dentro = await rojoEn(3)
  const despues = await rojoEn(5)
  check('antes de su tramo no se ve', antes < 20, String(antes))
  check('dentro de su tramo se ve', dentro > 200, String(dentro))
  check('después de su tramo no se ve', despues < 20, String(despues))

  // --- Un grupo recortado corta a sus hijos --------------------------------------
  await pagina.evaluate((id) => {
    const s = window.__store.getState()
    s.setNodeSpan(id, null)
    s.selectLayers([id], id)
    s.groupSelected()
    const g = window.__store.getState().selectedLayerId
    window.__store.getState().setNodeSpan(g, { start: 0, end: 1 })
  }, id)
  check('un grupo fuera de su tramo oculta lo que lleva dentro', (await rojoEn(3)) < 20 && (await rojoEn(0.5)) > 200)
  await pagina.evaluate(() => window.__store.getState().undo())
  await pagina.evaluate(() => window.__store.getState().undo())
  await pagina.evaluate(() => window.__store.getState().undo())
  await pagina.waitForTimeout(200)

  // --- El panel: encender desde la cabeza y «⇤ Cabeza» ---------------------------
  await pagina.evaluate((id) => {
    window.__store.getState().setNodeSpan(id, null)
    window.__store.getState().selectLayer(id)
    window.__audio.seek(1.5)
  }, id)
  await pagina.waitForTimeout(200)
  await pagina.locator('label.check-row', { hasText: 'Solo en un tramo' }).locator('input').check()
  let t = await tramo()
  check('encender el tramo lo empieza en la cabeza y lo lleva al final', t && cerca(t.start, 1.5, 0.1) && t.end > 5.9, JSON.stringify(t))

  await pagina.evaluate(() => window.__audio.seek(0.8))
  await pagina.waitForTimeout(150)
  await pagina.getByRole('button', { name: '⇤ Cabeza' }).click()
  t = await tramo()
  check('«⇤ Cabeza» pone el inicio en la cabeza', cerca(t.start, 0.8, 0.1), JSON.stringify(t))

  // --- La línea de tiempo: arrastrar el final, al pulso y libre -------------------
  const pista = await pagina.locator('.track').boundingBox()
  const x = (seg) => pista.x + (seg / 6) * pista.width
  const yBorde = pista.y + pista.height - 4
  const tFin = t.end
  await pagina.mouse.move(x(tFin) - 2, yBorde)
  await pagina.mouse.down()
  await pagina.mouse.move(x(3.37), yBorde, { steps: 4 })
  await pagina.mouse.up()
  t = await tramo()
  check('arrastrar el final lo pega al pulso', cerca(t.end, 3.5, 0.001), JSON.stringify(t))

  await pagina.keyboard.down('Alt')
  await pagina.mouse.move(x(3.5), yBorde)
  await pagina.mouse.down()
  await pagina.mouse.move(x(3.37), yBorde, { steps: 4 })
  await pagina.mouse.up()
  await pagina.keyboard.up('Alt')
  t = await tramo()
  check('con ⌥ queda libre', !cerca(t.end, 3.5, 0.02) && cerca(t.end, 3.37, 0.08), JSON.stringify(t))

  // --- El clic en el lienzo no coge lo que ahora no se ve -------------------------
  await pagina.evaluate((id) => {
    window.__store.getState().setNodeSpan(id, { start: 4, end: 5 })
    window.__store.getState().clearSelection()
    window.__audio.seek(1)
  }, id)
  await pagina.waitForTimeout(400)
  const lienzo = await pagina.locator('.pixi-host canvas').boundingBox()
  await pagina.mouse.click(lienzo.x + lienzo.width / 2, lienzo.y + lienzo.height / 2)
  await pagina.waitForTimeout(100)
  const sel = await pagina.evaluate(() => window.__store.getState().selectedLayerIds)
  check('un clic sobre una capa fuera de su tramo no la coge', sel.length === 0, JSON.stringify(sel))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

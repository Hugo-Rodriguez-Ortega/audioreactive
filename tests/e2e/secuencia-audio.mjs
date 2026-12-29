/**
 * «Secuencia» con una canción de verdad: cambia de capa con los bombos.
 *
 * `efecto-secuencia` mueve el disparo con keyframes; aquí lo mueve el sonido,
 * que es otro camino (el espectro analizado) y es el que se usa.
 *
 *   node tests/e2e/secuencia-audio.mjs [puerto] [--capturas=carpeta]
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const capturas = process.argv.find((a) => a.startsWith('--capturas='))?.slice(11)
const fallos = []
const check = (nombre, ok, detalle = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${nombre}${ok ? '' : ` — ${detalle}`}`)
  if (!ok) fallos.push(nombre)
}

/** Un bombo por segundo, desde el segundo 1 hasta el 7. */
function wav() {
  const rate = 22050
  const n = rate * 8
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) {
    const t = i / rate
    const v = t >= 1 ? Math.sin(2 * Math.PI * 60 * (t % 1)) * Math.exp(-(t % 1) * 14) : 0
    b.writeInt16LE(Math.round(v * 26000), 44 + i * 2)
  }
  return b
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
const errores = []
pagina.on('pageerror', (e) => errores.push(e.message))

/** El color del centro de la mesa: qué capa se está viendo. */
const color = () =>
  pagina.evaluate(() => {
    const e = window.__engine
    e.app.renderer.render(e.app.stage)
    const c = new OffscreenCanvas(1, 1).getContext('2d')
    const { width, height } = e.app.canvas
    c.drawImage(e.app.canvas, width / 2, height / 2, 1, 1, 0, 0, 1, 1)
    const [r, g, b] = c.getImageData(0, 0, 1, 1).data
    return r > 150 && g < 100 ? 'roja' : g > 150 ? 'verde' : b > 150 ? 'azul' : `${r},${g},${b}`
  })
const exportado = async (t) => {
  await pagina.evaluate(async (t) => {
    await window.__engine.timeMapsReady()
    window.__engine.beginOffline(1, t)
    window.__engine.renderFrame(1 / 30, t)
  }, t)
  const visto = await color()
  await pagina.evaluate(() => window.__engine.endOffline())
  return visto
}

try {
  await pagina.goto(`http://localhost:${puerto}/`, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', { name: 'bombo.wav', mimeType: 'audio/wav', buffer: wav() })
  await pagina.waitForFunction(() => window.__store.getState().duration > 7, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    st.setState({ format: { id: 't', label: 't', width: 600, height: 600 }, canvasColor: '#000000' })
    const ids = ['#e02020', '#20d040', '#2040f0'].map((c, i) => {
      const l = document.createElement('canvas')
      l.width = l.height = 300
      const x = l.getContext('2d')
      x.fillStyle = c
      x.fillRect(40, 40, 220, 220)
      x.fillStyle = '#fff'
      x.font = 'bold 60px sans-serif'
      x.fillText(String(i + 1), 60, 110)
      return s().addLayer(l.toDataURL(), c, 'image')
    })
    st.setState({ selectedLayerIds: ids })
    s().groupSelected()
    s().addEffect('sequence')
  })
  await pagina.waitForTimeout(500)

  // La lista del panel va de arriba abajo: la última añadida es la primera.
  const vistos = []
  for (const t of [0.5, 1.5, 2.5, 3.5, 4.5]) vistos.push(await exportado(t))
  check('cambia de capa en cada bombo', new Set(vistos.slice(0, 3)).size === 3, vistos.join(' '))
  check('y vuelve a empezar al acabar la lista', vistos[3] === vistos[0] && vistos[4] === vistos[1], vistos.join(' '))

  const previos = []
  for (const [i, t] of [0.5, 1.5, 2.5, 3.5, 4.5].entries()) {
    await pagina.evaluate((t) => window.__audio.seek(t), t)
    await pagina.waitForTimeout(400)
    previos.push(await color())
    if (capturas && i < 4) await pagina.screenshot({ path: join(capturas, `secuencia-${i + 1}.png`) })
  }
  check('la vista previa enseña lo mismo que el export', previos.join() === vistos.join(), `${previos} / ${vistos}`)
  check('ningún error', errores.length === 0, errores.join(' | '))
} catch (error) {
  console.error('FAIL ', error)
  fallos.push('excepción')
} finally {
  await navegador.close()
}
console.log(fallos.length ? `\n${fallos.length} fallo(s)` : '\nSecuencia con audio: todo bien')
process.exit(fallos.length ? 1 : 0)

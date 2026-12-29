/**
 * El ORBE: la figura de osciloscopio XY envuelta en una esfera (idea-13).
 *
 * Lo que se vigila: que lleve la onda de la canción sin engancharle nada, que el
 * mismo instante dé el mismo fotograma se llegue como se llegue (vista previa ==
 * export) y que el SVG de base se guarde con el proyecto.
 *
 *   node tests/e2e/orbe.mjs 5199 [ruta de la captura]
 */
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const puerto = args.find((a) => /^\d+$/.test(a)) ?? '5199'
const captura = args.find((a) => a.endsWith('.png'))
let fallos = 0
const check = (nombre, ok, detalle = '') => {
  console.log(`  ${ok ? 'ok   ' : 'FAIL '} ${nombre}${ok || !detalle ? '' : ` — ${detalle}`}`)
  if (!ok) fallos++
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
const errores = []
pagina.on('pageerror', (e) => errores.push(String(e)))

/** Recorre los instantes en orden y devuelve el último fotograma. */
const dibujar = (...tiempos) =>
  pagina.evaluate((tiempos) => {
    const engine = window.__engine
    engine.beginOffline(1, tiempos[0])
    try {
      for (const t of tiempos) engine.renderFrame(1 / 30, t)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
  }, tiempos)
const base = (clave, valor) =>
  pagina.evaluate(([k, v]) => window.__store.getState().setShapeBase(k, v), [clave, valor])

try {
  await pagina.goto(`http://localhost:${puerto}/`, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store && !!window.__projects?.getState().loadedId)
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({ format: { id: 't', label: 't', width: 480, height: 480 }, canvasColor: '#08080f' })
    s().addShape('orb')
  })
  const mudo = await dibujar(1)

  // Dos segundos de acorde estéreo: cada canal, el suyo.
  await pagina.evaluate(async () => {
    const rate = 44100
    const n = rate * 2
    const v = new DataView(new ArrayBuffer(44 + n * 4))
    const txt = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)))
    txt(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); txt(8, 'WAVEfmt ')
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true)
    v.setUint32(24, rate, true); v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true)
    txt(36, 'data'); v.setUint32(40, n * 4, true)
    for (let i = 0; i < n; i++) {
      const s = (f) => Math.sin((i / rate) * Math.PI * 2 * f)
      v.setInt16(44 + i * 4, (0.5 * s(110) + 0.2 * s(660)) * 32000, true)
      v.setInt16(46 + i * 4, (0.5 * s(165) + 0.2 * s(880)) * 32000, true)
    }
    await window.__audio.loadFile(new Blob([v.buffer], { type: 'audio/wav' }))
    await window.__audio.decode()
  })
  // El auto-gain se mide después de cargar y cambia la altura de la onda.
  await pagina.waitForTimeout(1500)
  const sonando = await dibujar(1)
  check('la onda de la canción deforma la línea sin enganchar nada', sonando !== mudo)
  check('el mismo instante da el mismo fotograma, se llegue como se llegue', (await dibujar(0.2, 0.7, 1)) === sonando)
  check('otro instante da otro', (await dibujar(1.4)) !== sonando)

  await base('wave', 0)
  const quieta = await dibujar(1)
  check('el giro automático sigue a la canción', (await dibujar(1.4)) !== quieta)
  await base('spin', 0)
  check('sin onda ni giro se queda quieta', (await dibujar(1)) === (await dibujar(1.4)))
  await base('wave', 40)

  const vistas = new Set()
  for (const figura of [0, 1, 2]) {
    await base('figure', figura)
    vistas.add(await dibujar(1))
  }
  check('las tres figuras son distintas', vistas.size === 3)

  if (captura) {
    await pagina.evaluate(() => {
      const s = () => window.__store.getState()
      s().layers.slice().forEach((n) => s().removeNode(n.id))
      window.__store.setState({ format: { id: 'c', label: 'c', width: 1920, height: 1080 } })
      ;[[0, -30], [1, 0], [2, 30]].forEach(([figura, x]) => {
        s().addShape('orb')
        s().setShapeBase('figure', figura)
        s().setShapeBase('radius', 20)
        s().setShapeBase('strokeColor', 0x7dffe0)
        s().setShapeBase('backColor', 0x3a2bff)
        s().setTransformBase('x', x)
      })
    })
    await pagina.waitForTimeout(600)
    await pagina.screenshot({ path: captura })
    await pagina.evaluate(() => {
      const s = () => window.__store.getState()
      s().layers.slice().forEach((n) => s().removeNode(n.id))
      window.__store.setState({ format: { id: 't', label: 't', width: 480, height: 480 } })
      s().addShape('orb')
    })
  }
  // El SVG entra por el panel, como lo haría Hugo.
  await base('figure', 3)
  const sinSvg = await dibujar(1)
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1 1H9V9H1Z"/><circle cx="5" cy="5" r="2"/></svg>'
  await pagina.locator('.svg-stamp input[type=file]').setInputFiles({
    name: 'base.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg),
  })
  await pagina.waitForFunction(() => window.__store.getState().layers[0].shape.params.svgs.value !== '')
  const conSvg = await dibujar(1)
  check('el SVG importado se usa como base', conSvg !== sinSvg)

  // With a single copy the back of the sphere is all there is to see (Hugo: 70 %).
  await base('freqX', 1)
  await base('freqY', 1)
  await base('spin', 0)
  await base('rotY', 180)
  const sola = await dibujar(1)
  await base('backAlpha', 0.7)
  check('una sola copia por detrás se ve al 70 %', (await dibujar(1)) === sola)
  await base('backAlpha', 1)
  check('y subir la opacidad del fondo sigue mandando', (await dibujar(1)) !== sola)
  await base('freqX', 2)
  const dos = await dibujar(1)
  await base('backAlpha', 0.2)
  check('con dos copias la opacidad del fondo no se toca', (await dibujar(1)) !== dos)
  await base('rotY', 0)
  await base('spin', 2)

  await base('freqX', 5)
  await pagina.evaluate(() => window.__store.getState().setShapeAmount('wave', 60))
  const antes = await pagina.evaluate(() => JSON.stringify(window.__store.getState().layers[0].shape))
  await pagina.evaluate(() => window.__store.getState().duplicateNode?.(window.__store.getState().layers[0].id))
  const copia = await pagina.evaluate(() => JSON.stringify(window.__store.getState().layers[0].shape))
  check('duplicar la capa conserva la figura y el SVG', copia === antes)

  await pagina.waitForTimeout(2500) // el autoguardado
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => window.__store?.getState().layers.length > 0)
  const reabierta = await pagina.evaluate(() => window.__store.getState().layers[0].shape)
  const orden = (o) => JSON.stringify(Object.entries(o.params).sort(([a], [b]) => a.localeCompare(b)))
  check('guardar y reabrir conserva la figura y el SVG', orden(reabierta) === orden(JSON.parse(antes)))

  check('sin errores en la página', errores.length === 0, errores.join(' · '))
} finally {
  await navegador.close()
}
process.exit(fallos ? 1 : 0)

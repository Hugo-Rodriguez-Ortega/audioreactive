/**
 * El analizador se lee UNA vez por fotograma, no una vez por mando.
 *
 * El analizador devuelve un solo espectro por instante, así que preguntárselo
 * una vez por cada mando modulado era pedir N veces exactamente lo mismo, y
 * cada llamada copia los bins enteros. Con veinte efectos de dos mandos eran
 * cuarenta copias por fotograma: el coste crecía justo con lo que el proyecto
 * quiere escalar.
 *
 * Es una regresión invisible. Si mañana alguien mueve la lectura de vuelta
 * dentro de `getEnergy` sin el testigo de fotograma, no falla ningún test, no
 * cambia ni un píxel y no salta ningún error — solo van bajando los fps según
 * se añaden efectos, que es lo más difícil de atribuir a un cambio concreto.
 * Aquí se convierte en un fallo inmediato: se cuentan las llamadas reales.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/analyser-reads.mjs 5199
 */

import { chromium } from 'playwright'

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

const SHAPE = { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1.6, threshold: 0 }
const mando = (base, amount, band = { low: 20, high: 20000 }) => ({
  base,
  mod: { kind: 'audio', amount, band, shape: { ...SHAPE } },
})

/**
 * Seis mandos modulados por el sonido, cada uno con SU banda: sin la caché
 * serían seis lecturas por fotograma. Las bandas distintas importan — con la
 * misma banda en todos, una caché ingenua indexada por banda también pasaría
 * el test, y no es lo que se quiere probar.
 */
const EFECTOS = [
  {
    id: 'fxA',
    type: 'rgbSplit',
    params: {
      offset: mando(6, 50, { low: 60, high: 250 }),
      angle: mando(25, 20, { low: 800, high: 4000 }),
    },
  },
  {
    id: 'fxB',
    type: 'twist',
    params: {
      angle: mando(3, 40, { low: 20, high: 160 }),
      radius: mando(900, 25, { low: 4000, high: 12000 }),
    },
  },
  { id: 'fxC', type: 'pixelate', params: { size: mando(8, 30, { low: 200, high: 900 }) } },
  { id: 'fxD', type: 'noise', params: { amount: mando(0.12, 15, { low: 300, high: 3000 }) } },
]

const MANDOS = 6
const FOTOGRAMAS = 10

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  // La sesión se restaura de forma asíncrona y pisaría la escena montada antes
  // de que termine (mismo motivo que en el golden frame).
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, {
    timeout: 15000,
  })

  await pagina.evaluate(async (efectos) => {
    const store = window.__store
    const lienzo = document.createElement('canvas')
    lienzo.width = 128
    lienzo.height = 128
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#3366ff'
    ctx.fillRect(0, 0, 128, 128)

    store.setState({
      format: { id: 'test', label: 'test', width: 240, height: 240 },
      canvasColor: '#111118',
    })
    store.getState().addLayer(lienzo.toDataURL('image/png'), 'reads.png', 'image')
    store.getState().applyChain(efectos)
  }, EFECTOS)

  await pagina.waitForTimeout(600)

  // Se instrumenta el prototipo: así se cuentan las llamadas de verdad, vengan
  // de donde vengan, sin que el motor sepa que lo están mirando.
  await pagina.evaluate(() => {
    window.__lecturas = 0
    const original = AnalyserNode.prototype.getByteFrequencyData
    AnalyserNode.prototype.getByteFrequencyData = function (...args) {
      window.__lecturas++
      return original.apply(this, args)
    }
  })

  /**
   * Los fotogramas se dibujan dentro de UNA sola llamada síncrona: así ningún
   * `requestAnimationFrame` (el del medidor de espectro, por ejemplo) puede
   * colarse entre medias y contaminar la cuenta.
   *
   * Sin espectro impuesto: se quiere justo el camino en vivo, que es el único
   * que llega al analizador.
   */
  const lecturas = await pagina.evaluate((fotogramas) => {
    const engine = window.__engine
    engine.beginOffline(1)
    try {
      window.__lecturas = 0
      for (let i = 0; i < fotogramas; i++) engine.renderFrame(1 / 30)
      return window.__lecturas
    } finally {
      engine.endOffline()
    }
  }, FOTOGRAMAS)

  check(
    `${FOTOGRAMAS} fotogramas con ${MANDOS} mandos = ${FOTOGRAMAS} lecturas`,
    lecturas === FOTOGRAMAS,
    `hubo ${lecturas}${lecturas > FOTOGRAMAS ? ` (una por mando: ${FOTOGRAMAS * MANDOS} sería sin caché)` : ''}`,
  )

  // Que no se pase de largo por el otro lado: una caché que NO se invalidara
  // daría una sola lectura para los diez fotogramas y dejaría la imagen
  // congelada en el primer instante, que es un fallo peor que el original.
  check('la caché se invalida en cada fotograma', lecturas >= FOTOGRAMAS, 'el espectro se quedó pegado')

  // El espectro impuesto del render offline no toca el analizador en absoluto.
  const conEspectroFijo = await pagina.evaluate((fotogramas) => {
    const engine = window.__engine
    const espectro = new Uint8Array(window.__audio.binCount)
    for (let i = 0; i < espectro.length; i++) espectro[i] = Math.max(0, 220 - i * 0.4)
    window.__audio.setFrozenSpectrum(espectro, 44100)
    engine.beginOffline(1)
    try {
      window.__lecturas = 0
      for (let i = 0; i < fotogramas; i++) engine.renderFrame(1 / 30)
      return window.__lecturas
    } finally {
      engine.endOffline()
      window.__audio.setFrozenSpectrum(null)
    }
  }, FOTOGRAMAS)

  check(
    'con espectro impuesto no se lee el analizador ni una vez',
    conEspectroFijo === 0,
    `hubo ${conEspectroFijo}`,
  )
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  el analizador se lee una vez por fotograma')

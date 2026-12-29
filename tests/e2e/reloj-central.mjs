/**
 * Un solo `requestAnimationFrame` para toda la interfaz.
 *
 * Los medidores se dibujan fuera de React a propósito —son 60 escrituras por
 * segundo y por mando, y meterlas en el estado repintaría el panel entero sin
 * parar—, pero cada componente abría su PROPIO bucle. Con varias tarjetas de
 * efecto abiertas eran decenas compitiendo, cada uno con su llamada al navegador
 * y su propio momento dentro del fotograma.
 *
 * Se cuentan los bucles vivos de verdad, instrumentando `requestAnimationFrame`
 * del navegador. Sin esto la regresión es invisible: abrir un bucle por
 * componente no rompe nada ni cambia un píxel, solo va costando más según crece
 * el montaje.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/reloj-central.mjs 5199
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

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store && !!window.__engine, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  /**
   * Cuántas peticiones de fotograma DISTINTAS hay en vuelo.
   *
   * Se mide contando las llamadas a `requestAnimationFrame` durante un puñado
   * de fotogramas y dividiendo: cada bucle vivo pide exactamente un fotograma
   * por fotograma. Contar llamadas sueltas mezclaría bucles con peticiones de
   * una sola vez.
   */
  const buclesPorFotograma = async () => {
    return pagina.evaluate(async () => {
      const original = window.requestAnimationFrame.bind(window)
      let llamadas = 0
      window.requestAnimationFrame = (cb) => {
        llamadas++
        return original(cb)
      }
      const FOTOGRAMAS = 20
      await new Promise((r) => {
        let n = 0
        const paso = () => (++n >= FOTOGRAMAS ? r() : original(paso))
        original(paso)
      })
      window.requestAnimationFrame = original
      // Se descuenta el propio bucle de medida.
      return Math.max(0, Math.round(llamadas / FOTOGRAMAS) - 1)
    })
  }

  // --- Con la interfaz en reposo ------------------------------------------
  const enReposo = await buclesPorFotograma()
  check(
    `en reposo hay pocos bucles (${enReposo})`,
    enReposo <= 3,
    `${enReposo} bucles por fotograma; el motor de Pixi tiene el suyo`,
  )

  // --- Con las tarjetas de efecto DESPLEGADAS -----------------------------
  // Es el caso que señalaba el roadmap, y hay que desplegarlas a propósito: los
  // medidores, el espectro y el osciloscopio solo se montan con la tarjeta
  // abierta, así que con todas plegadas el test no mediría nada.
  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))

    const lienzo = document.createElement('canvas')
    lienzo.width = 64
    lienzo.height = 64
    lienzo.getContext('2d').fillRect(0, 0, 64, 64)
    store.getState().addLayer(lienzo.toDataURL('image/png'), 'capa.png', 'image')

    const mando = (base) => ({
      base,
      mod: {
        kind: 'audio',
        amount: 50,
        band: { low: 20, high: 20000 },
        shape: { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1, threshold: 0 },
      },
    })
    store.getState().applyChain([
      { id: 'e1', type: 'pixelate', params: { size: mando(6) } },
      { id: 'e2', type: 'noise', params: { amount: mando(0.1) } },
      { id: 'e3', type: 'twist', params: { angle: mando(2), radius: mando(600) } },
      { id: 'e4', type: 'rgbSplit', params: { offset: mando(4), angle: mando(20) } },
    ])
  })
  await pagina.waitForTimeout(700)

  // Clic directo: el de Playwright espera a que el botón esté quieto y, con la
  // máquina cargada, caducaba y la tarjeta se quedaba plegada.
  await pagina.$$eval('.chev', (botones) => botones.forEach((b) => b.click()))
  await pagina
    .waitForFunction(() => window.__tickCount() >= 15, null, { timeout: 15000 })
    .catch(() => {}) // lo cuenta la comprobación de abajo

  const dibujantes = await pagina.evaluate(() => window.__tickCount())
  check(
    `hay muchos medidores dibujando (${dibujantes})`,
    dibujantes >= 15,
    `solo ${dibujantes}: las tarjetas no se abrieron y el test no probaría nada`,
  )

  const conTarjetas = await buclesPorFotograma()
  check(
    `y todos comparten un solo bucle (${conTarjetas} en total)`,
    conTarjetas <= enReposo,
    `pasó de ${enReposo} a ${conTarjetas} bucles: cada medidor abrió el suyo`,
  )

  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))
  })
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  la interfaz dibuja desde un solo reloj')

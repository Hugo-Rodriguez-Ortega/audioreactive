/**
 * La posición de «Estelas» en la cadena cambia el resultado.
 *
 * Antes, toda la cadena de filtros se aplicaba al contenedor y la estela se
 * acumulaba SIEMPRE al final, así que mover esa tarjeta arriba o abajo no
 * cambiaba un solo píxel — aunque la interfaz te dejara arrastrarla como si
 * importara. Ahora su sitio parte la cadena:
 *
 * El primero de la lista es el ÚLTIMO en aplicarse (arriba va encima), así que:
 *
 *   filtro ARRIBA de la estela → se acumula el rastro y luego se pixela entero
 *   filtro DEBAJO de la estela → se pixela cada fotograma y luego se acumula
 *
 * Son dos imágenes muy distintas. Este test monta las dos y exige que NO
 * coincidan; si alguien vuelve a juntar la cadena en un solo bloque, falla.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/trail-order.mjs 5199
 */

import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const AQUI = dirname(fileURLToPath(import.meta.url))
const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

const SHAPE = { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1.6, threshold: 0 }
const mando = (base) => ({
  kind: 'number',
  base,
  mod: { kind: 'audio', amount: 0, band: { low: 20, high: 20000 }, shape: { ...SHAPE } },
})

// Pixelado bien gordo, para que la diferencia se vea a simple vista, y una
// estela larga que gira: sin movimiento no habría rastro que comparar.
const PIXELATE = { id: 'fxPix', type: 'pixelate', enabled: true, params: { size: mando(14) } }
const TRAIL = { id: 'fxTrail', type: 'trail', enabled: true, params: { seconds: mando(3) } }
const SPIN = { id: 'fxSpin', type: 'trailSpin', enabled: true, params: { spin: mando(40) } }

const fallos = []
const check = (nombre, condicion, detalle = '') => {
  if (condicion) console.log(`  ok    ${nombre}`)
  else {
    console.error(`  FAIL  ${nombre}${detalle ? ` — ${detalle}` : ''}`)
    fallos.push(nombre)
  }
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

/** Monta la cadena dada y devuelve el hash del fotograma que produce. */
async function render(effects, nombreArchivo) {
  const dataUrl = await pagina.evaluate(async (effects) => {
    const store = window.__store
    const engine = window.__engine

    // Capa limpia cada vez, para que no quede rastro de la pasada anterior.
    store.setState({ layers: [], selectedLayerIds: [], selectedLayerId: null })
    await new Promise((r) => setTimeout(r, 60))

    const lienzo = document.createElement('canvas')
    lienzo.width = 128
    lienzo.height = 128
    // FONDO TRANSPARENTE a propósito: con un fondo opaco, cada fotograma
    // taparía por completo el rastro acumulado y no habría estela que ver.
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#ff3366'
    ctx.fillRect(20, 50, 88, 28)
    ctx.fillStyle = '#33ddff'
    ctx.fillRect(54, 14, 20, 100)

    const id = store.getState().addLayer(lienzo.toDataURL('image/png'), 'orden.png', 'image')
    store.setState({
      format: { id: 'test', label: 'test', width: 256, height: 256 },
      canvasColor: '#111118',
      layers: store.getState().layers.map((n) =>
        n.id === id ? { ...n, effects } : n,
      ),
    })
    await new Promise((r) => setTimeout(r, 500))

    const espectro = new Uint8Array(window.__audio.binCount)
    for (let i = 0; i < espectro.length; i++)
      espectro[i] = Math.max(0, 200 - (i / espectro.length) * 179)
    window.__audio.setFrozenSpectrum(espectro, 44100)

    engine.beginOffline(1)
    try {
      // Suficientes fotogramas para que el rastro se forme de verdad.
      for (let i = 0; i < 40; i++) engine.renderFrame(1 / 30)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
      window.__audio.setFrozenSpectrum(null)
    }
  }, effects)

  const png = Buffer.from(dataUrl.split(',')[1], 'base64')
  writeFileSync(join(AQUI, nombreArchivo), png)
  return createHash('sha256').update(png).digest('hex')
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  // Hasta que el proyecto está cargado: su carga pisaría lo que se monte antes.
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__store && !!window.__engine, null, {
    timeout: 15000,
  })

  // Pixelado ENCIMA de la estela: se acumula el rastro fino y se pixela entero.
  const encima = await render([PIXELATE, TRAIL, SPIN], 'trail-order-encima.png')
  // Pixelado DEBAJO: se pixela cada fotograma y el rastro sale de bloques.
  const debajo = await render([TRAIL, SPIN, PIXELATE], 'trail-order-debajo.png')

  console.log('Orden de la estela:')
  check('el filtro arriba y abajo dan resultados DISTINTOS', encima !== debajo,
    `ambos = ${encima.slice(0, 12)}…`)

  // Y cada uno tiene que ser estable, o el test anterior sería casualidad.
  const otraVez = await render([PIXELATE, TRAIL, SPIN], 'trail-order-encima2.png')
  check('cada orden es determinista', encima === otraVez,
    `${encima.slice(0, 12)}… vs ${otraVez.slice(0, 12)}…`)

  console.log(`\n  arriba : ${encima.slice(0, 24)}…`)
  console.log(`  abajo  : ${debajo.slice(0, 24)}…`)
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  la posición de «Estelas» en la cadena cambia el resultado')

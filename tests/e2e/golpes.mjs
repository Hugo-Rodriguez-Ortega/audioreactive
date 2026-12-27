/**
 * El modo golpe dispara con los GOLPES, no con lo fuerte que suene.
 *
 * Antes miraba la energía contra su media reciente, y eso confunde dos cosas
 * distintas: un sintetizador que entra y se sostiene disparaba igual que una
 * caja, y dentro de un pasaje ya fuerte la media sube y los golpes dejaban de
 * destacar. Ahora mira el FLUJO ESPECTRAL — cuánta energía aparece de golpe
 * respecto al instante anterior—, que es lo que de verdad define un ataque.
 *
 * Se prueba con dos instantes que tienen la MISMA energía y distinta
 * procedencia: uno llega de golpe desde el silencio y el otro lleva ya un rato
 * sonando. Con el criterio viejo los dos disparaban; con el nuevo, solo el
 * primero.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/golpes.mjs 5199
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
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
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

  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))

    const lienzo = document.createElement('canvas')
    lienzo.width = 64
    lienzo.height = 64
    lienzo.getContext('2d').fillRect(0, 0, 64, 64)
    store.setState({ format: { id: 'test', label: 'test', width: 160, height: 160 } })
    store.getState().addLayer(lienzo.toDataURL('image/png'), 'golpes.png', 'image')

    store.getState().applyChain([
      {
        id: 'fxG',
        type: 'pixelate',
        params: {
          size: {
            kind: 'number',
            base: 2,
            mod: {
              kind: 'audio',
              amount: 100,
              band: { low: 20, high: 20000 },
              // Modo GOLPE, que es lo que se está probando.
              shape: {
                mode: 'trigger',
                gain: 1,
                attack: 5,
                release: 200,
                curve: 1,
                threshold: 0,
              },
            },
          },
        },
      },
    ])
  })
  await pagina.waitForTimeout(700)

  /**
   * Dibuja una secuencia de espectros impuestos y devuelve el nivel publicado
   * del mando en cada paso. Es el camino del render offline, así que lo que se
   * mide aquí es exactamente lo que acabaría en el vídeo.
   */
  const niveles = (valores) =>
    pagina.evaluate((vals) => {
      const engine = window.__engine
      const bins = window.__audio.binCount
      // El id real, no el de la escena: `applyChain` los reasigna al aplicar la
      // cadena (mismo detalle que documenta el golden frame).
      const fx = window.__store.getState().layers[0].effects[0]
      const clave = `${fx.id}:size`
      engine.beginOffline(1, 0)
      try {
        const salida = []
        for (const v of vals) {
          const espectro = new Uint8Array(bins).fill(v)
          window.__audio.setFrozenSpectrum(espectro, 44100)
          engine.renderFrame(1 / 30)
          salida.push(window.__niveles.get(clave) ?? 0)
        }
        return salida
      } finally {
        window.__audio.setFrozenSpectrum(null)
        engine.endOffline()
      }
    }, valores)

  // --- 1· Un golpe desde el silencio dispara ------------------------------
  // Diez pasos en silencio y de pronto energía alta: eso es un ataque.
  const conGolpe = await niveles([...Array(10).fill(10), 220, 220, 220])
  check(
    'un golpe desde el silencio dispara',
    conGolpe[10] > 0.8,
    `el nivel en el golpe fue ${conGolpe[10]?.toFixed(3)}`,
  )

  // --- 2· Un pasaje fuerte SOSTENIDO no vuelve a disparar -----------------
  // La misma energía alta, pero llegando poco a poco: no hay ataque, así que no
  // hay golpe. Con el criterio viejo —energía contra su media— esto disparaba.
  const rampa = []
  for (let i = 0; i < 40; i++) rampa.push(Math.round(10 + (i / 39) * 210))
  // Con historia en la MISMA pasada (el golpe de antes): cada
  // render offline parte de cero, ya no hereda lo que dejó el anterior.
  const historia = [...Array(10).fill(10), 220, 220, 220]
  const sostenido = (await niveles([...historia, ...rampa])).slice(historia.length)
  const maximoEnRampa = Math.max(...sostenido.slice(5))
  check(
    'una subida lenta hasta la misma energía NO dispara',
    maximoEnRampa < 0.5,
    `llegó a ${maximoEnRampa.toFixed(3)}: sigue disparando por energía, no por ataque`,
  )

  // --- 3· Y dentro del pasaje fuerte, un golpe SÍ se nota -----------------
  // El caso que el criterio viejo perdía: con la media ya alta, un golpe no
  // destacaba lo suficiente sobre ella.
  const dentro = await niveles([...Array(20).fill(200), 255, 255])
  check(
    'un golpe DENTRO de un pasaje ya fuerte sí dispara',
    dentro[20] > 0.5,
    `el nivel fue ${dentro[20]?.toFixed(3)}`,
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
console.log('\nPASS  el modo golpe distingue un ataque de un pasaje fuerte')

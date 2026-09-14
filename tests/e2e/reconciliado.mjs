/**
 * Arrastrar un deslizador no reconcilia el motor.
 *
 * El reconciliado —crear y destruir contenedores, cargar medios, rehacer
 * cadenas de filtros, recolocar máscaras— existe para cuando cambia la FORMA
 * del montaje. Mover un mando no cambia la forma: cambia un número que
 * `animate` ya lee del store en cada fotograma. Pero cada tic de un deslizador
 * produce un `layers` nuevo, así que el reconciliado entero se disparaba ~60
 * veces por segundo, recorriendo el árbol y alocando `Set`s.
 *
 * Es una regresión invisible: si mañana alguien vuelve a suscribir el lienzo a
 * `layers` en vez de a su huella, no falla ningún test y no cambia ni un píxel.
 * Solo va bajando el ritmo según crece el montaje, que es lo más difícil de
 * atribuir a un cambio concreto. Aquí se cuenta.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/reconciliado.mjs 5199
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

const TICS = 60 // un segundo de arrastre a 60 Hz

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

  // Un montaje con varias capas y efectos: con una capa pelada el reconciliado
  // es tan barato que el test no distinguiría nada.
  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))

    const lienzo = document.createElement('canvas')
    lienzo.width = 128
    lienzo.height = 128
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#44aaff'
    ctx.fillRect(0, 0, 128, 128)
    const url = lienzo.toDataURL('image/png')

    store.setState({ format: { id: 'test', label: 'test', width: 320, height: 320 } })
    for (let i = 0; i < 4; i++) store.getState().addLayer(url, `capa${i}.png`, 'image')

    const mando = (base) => ({
      base,
      mod: {
        kind: 'audio',
        amount: 0,
        band: { low: 20, high: 20000 },
        shape: { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1, threshold: 0 },
      },
    })
    store.getState().applyChain([
      { id: 'fx1', type: 'pixelate', params: { size: mando(6) } },
      { id: 'fx2', type: 'twist', params: { angle: mando(2), radius: mando(600) } },
      { id: 'fx3', type: 'noise', params: { amount: mando(0.1) } },
    ])
  })
  await pagina.waitForTimeout(700)

  // Se instrumenta el método real del motor: así se cuentan las llamadas de
  // verdad, sin que el componente sepa que lo miran.
  await pagina.evaluate(() => {
    const engine = window.__engine
    window.__recon = 0
    const original = engine.syncLayers.bind(engine)
    engine.syncLayers = (...args) => {
      window.__recon++
      return original(...args)
    }
  })

  // --- 1· Arrastrar un mando ---------------------------------------------
  const arrastrando = await pagina.evaluate(async (tics) => {
    const store = window.__store
    window.__recon = 0
    for (let i = 0; i < tics; i++) {
      // Tal cual lo hace el panel al arrastrar: mismo canal, con coalescencia.
      store.getState().setTransformBase('scale', 0.5 + i * 0.005, true)
      await new Promise((r) => requestAnimationFrame(r))
    }
    return window.__recon
  }, TICS)

  check(
    `${TICS} tics de deslizador no reconcilian el motor`,
    arrastrando === 0,
    `hubo ${arrastrando} reconciliados (uno por tic sería ${TICS})`,
  )

  // El valor arrastrado SÍ tiene que haber llegado al documento: si el atajo
  // hubiera desconectado el mando, este test pasaría por el motivo equivocado.
  const escala = await pagina.evaluate(
    () => window.__store.getState().layers[0].transform.scale.base,
  )
  check(
    'y el valor sí llega al documento',
    Math.abs(escala - (0.5 + (TICS - 1) * 0.005)) < 1e-6,
    `${escala}`,
  )

  // --- 2· Un cambio de estructura SÍ reconcilia ---------------------------
  // La otra mitad, y la que importa más: si el atajo se pasara de listo, el
  // motor dejaría de enterarse de las altas y las bajas. Ir lento es molesto;
  // no enterarse de que se ha borrado una capa es un fallo de verdad.
  const NOMBRES = [
    'añadir una capa',
    'quitar un efecto',
    'ocultar una capa',
    'cambiar la fusión',
    'reordenar',
  ]

  for (const nombre of NOMBRES) {
    const veces = await pagina.evaluate(async (etiqueta) => {
      const store = window.__store
      const acciones = {
        'añadir una capa': () => {
          const s = store.getState()
          s.addLayer(s.layers[0].imageUrl, 'nueva.png', 'image')
        },
        'quitar un efecto': () => {
          const s = store.getState()
          // La capa que DE VERDAD tiene efectos: las añadidas por el camino
          // entran sin cadena, y quitarle un efecto a una lista vacía no cambia
          // nada — con razón no reconciliaría, y el test estaría midiendo su
          // propio despiste en vez del motor.
          const i = s.layers.findIndex((n) => n.effects.length > 0)
          if (i < 0) throw new Error('ninguna capa tiene efectos')
          const layers = s.layers.slice()
          layers[i] = { ...layers[i], effects: layers[i].effects.slice(1) }
          store.setState({ layers })
        },
        'ocultar una capa': () => {
          const s = store.getState()
          s.toggleLayerVisible(s.layers[0].id)
        },
        'cambiar la fusión': () => {
          const s = store.getState()
          s.setLayerBlend(s.layers[0].id, 'screen')
        },
        reordenar: () => {
          const s = store.getState()
          store.setState({ layers: [s.layers[1], s.layers[0], ...s.layers.slice(2)] })
        },
      }
      window.__recon = 0
      acciones[etiqueta]()
      await new Promise((r) => setTimeout(r, 250))
      return window.__recon
    }, nombre)
    check(`${nombre} SÍ reconcilia`, veces >= 1, 'el motor no se enteró del cambio')
  }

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
console.log('\nPASS  el reconciliado se dispara con la estructura, no con los mandos')

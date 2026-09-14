/**
 * Arrancar la aplicación: lo que se monta después de la señal de «listo» no se pierde.
 *
 * Al abrir la página, `useProjects.init` marca el proyecto activo y DESPUÉS lee
 * su documento de IndexedDB y lo vuelca en el store (`openRecord` → `hydrate`).
 * Durante ese hueco `activeId` ya tiene valor, pero el documento todavía no ha
 * llegado: todo lo que se monte ahí lo borra la carga cuando aterriza (las capas
 * vuelven a cero y la pista cargada se descarta).
 *
 * Con el Mac descansado el hueco dura unos milisegundos y no se ve. Con el Mac
 * cargado dura cientos, y la batería e2e fallaba en scripts distintos cada vez:
 * capas que desaparecían, un botón que no llegaba a salir, un WAV que no
 * publicaba su duración. Aquí se provoca a propósito ralentizando la CPU ×6, y
 * se comprueba que `loadedId` — la señal que esperan los tests — solo llega
 * cuando el documento ya está en el store.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/arranque.mjs 5199
 */

import { chromium } from 'playwright'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`
const PASADAS = 3

const fallos = []
const check = (nombre, condicion, detalle = '') => {
  if (condicion) console.log(`  ok    ${nombre}`)
  else {
    console.error(`  FAIL  ${nombre}${detalle ? ` — ${detalle}` : ''}`)
    fallos.push(nombre)
  }
}

const navegador = await chromium.launch()

try {
  for (let pasada = 1; pasada <= PASADAS; pasada++) {
    const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
    pagina.on('console', (m) => {
      if (m.type() === 'error') console.error('   [navegador]', m.text())
    })
    // Una CPU seis veces más lenta abre el hueco entre marcar el proyecto y
    // cargarlo lo bastante como para que el fallo salga siempre, no a veces.
    const cdp = await pagina.context().newCDPSession(pagina)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })

    await pagina.goto(URL, { waitUntil: 'networkidle' })
    await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
      timeout: 60000,
    })

    const montadas = await pagina.evaluate(() => {
      const s = () => window.__store.getState()
      s().layers.slice().forEach((n) => s().removeNode(n.id))
      const lienzo = document.createElement('canvas')
      lienzo.width = lienzo.height = 64
      lienzo.getContext('2d').fillRect(0, 0, 64, 64)
      const url = lienzo.toDataURL('image/png')
      for (const nombre of ['c', 'b', 'a']) s().addLayer(url, `${nombre}.png`, 'image')
      return s().layers.length
    })
    // Más que de sobra para que una carga rezagada aterrice, incluso a ×6.
    await pagina.waitForTimeout(2000)
    const quedan = await pagina.evaluate(() => window.__store.getState().layers.length)

    console.log(`Pasada ${pasada} (CPU ×6):`)
    check('se montan las tres capas', montadas === 3, `montadas ${montadas}`)
    check(
      'siguen ahí dos segundos después (la carga no las pisa)',
      quedan === 3,
      `quedan ${quedan}`,
    )
    await pagina.close()
  }
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  lo que se monta tras «proyecto cargado» no lo borra la carga')

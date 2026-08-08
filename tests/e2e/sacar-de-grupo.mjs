/**
 * 2.11 — sacar una capa de un grupo arrastrándola.
 *
 * El store ya sabía mover un nodo a cualquier punto del árbol desde la Fase 0:
 * lo que faltaba estaba en la interfaz. Debajo de la última fila de un grupo
 * hay UN hueco de pantalla que significa varios sitios distintos del árbol
 * —dentro del grupo, dentro del abuelo, en la raíz— y sin poder elegir entre
 * ellos, todos los destinos de esa lista volvían a caer dentro del grupo.
 *
 * Se comprueba el camino entero de la interfaz, no la función pura (esa ya
 * tiene sus tests en `tree.test.ts`): que la posición HORIZONTAL del cursor
 * cambie el destino de verdad, y que soltar deje la capa donde decía la guía.
 * Un fallo aquí no rompe nada visible — la capa simplemente se queda dentro,
 * que es justo lo que hacía antes.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/sacar-de-grupo.mjs 5199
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

/** Estructura del árbol en una línea: `a · G[b · H[c]]`. */
const forma = () =>
  pagina.evaluate(() => {
    const pinta = (nodes) =>
      nodes
        .map((n) => (n.kind === 'group' ? `${n.name}[${pinta(n.children)}]` : n.name))
        .join(' · ')
    return pinta(window.__store.getState().layers)
  })

/**
 * Un arrastre completo con la posición exacta del cursor.
 *
 * Se despachan los eventos a mano porque lo que se está probando ES la
 * coordenada: `dragTo` de Playwright suelta en el CENTRO del destino, que es
 * justo el punto en el que este arreglo no cambia nada.
 */
async function arrastrar(desde, hasta, { fraccionY = 0.75, nivel = 0 } = {}) {
  const origen = pagina.locator('.layer-card').nth(desde)
  // El asa arma el arrastre: la fila no es `draggable` hasta que se pulsa, para
  // no secuestrar el arrastre de los deslizadores de dentro.
  await origen.locator('.grip').dispatchEvent('pointerdown')

  const banda = pagina.locator('.layer-row').nth(hasta)
  const caja = await banda.boundingBox()
  const dt = await pagina.evaluateHandle(() => new DataTransfer())
  await origen.dispatchEvent('dragstart', { dataTransfer: dt })

  // El nivel se mide desde el borde IZQUIERDO de la banda, que es el nivel 0.
  const punto = {
    clientX: caja.x + nivel * 14 + 7,
    clientY: caja.y + caja.height * fraccionY,
    dataTransfer: dt,
  }
  await banda.dispatchEvent('dragover', punto)
  return { banda, punto, dt }
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, {
    timeout: 15000,
  })

  // --- Montaje: a · G[b · H[c]], dos niveles de anidamiento ---------------
  // Es donde falla todo: con un solo nivel, cualquier destino de la raíz vale
  // y el problema no se ve.
  await pagina.evaluate(() => {
    const store = window.__store
    const s = () => store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))

    const lienzo = document.createElement('canvas')
    lienzo.width = lienzo.height = 64
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#ffcc00'
    ctx.fillRect(0, 0, 64, 64)
    const url = lienzo.toDataURL('image/png')

    // Entran arriba, así que se crean del revés: c, b, a.
    for (const nombre of ['c', 'b', 'a']) s().addLayer(url, `${nombre}.png`, 'image')
    const [, , c] = s().layers // la última de la pila es la primera creada
    s().selectLayers([c.id], c.id)
    s().groupSelected() // H[c]
    const H = s().layers[2]
    const b = s().layers[1]
    s().selectLayers([b.id, H.id], b.id)
    s().groupSelected() // G[b · H[c]]

    // Nombres cortos para que el fallo se lea de un vistazo.
    const nombra = (id, nombre) => s().renameLayer(id, nombre)
    nombra(s().layers[0].id, 'a')
    nombra(s().layers[1].id, 'G')
    nombra(s().layers[1].children[0].id, 'b')
    nombra(s().layers[1].children[1].id, 'H')
    nombra(s().layers[1].children[1].children[0].id, 'c')
  })
  await pagina.waitForTimeout(300)

  check('montaje: a · G[b · H[c]]', (await forma()) === 'a · G[b · H[c]]', await forma())
  // Filas: a(0) G(0) b(1) H(1) c(2). 'c' es la última de todas y la más honda.
  check('se ven las 5 filas', (await pagina.locator('.layer-card').count()) === 5)

  // --- 1· La franja de raíz solo existe mientras se arrastra ---------------
  check(
    'sin arrastrar no hay franja de raíz',
    (await pagina.locator('.layer-drop-root').count()) === 0,
  )

  // --- 2· Soltar bajo 'c' SIN correrse a la izquierda la deja donde está ---
  // Es el comportamiento de antes, y tiene que seguir siendo el que sale por
  // defecto: mover el ratón en vertical no puede cambiar de grupo una capa.
  {
    const { banda, punto } = await arrastrar(4, 4, { nivel: 2 })
    await banda.dispatchEvent('drop', punto)
    await pagina.waitForTimeout(200)
    check('a nivel 2, «c» se queda en H', (await forma()) === 'a · G[b · H[c]]', await forma())
  }

  // --- 3· El nivel 1 la saca de H pero la deja en G ------------------------
  {
    const { banda, punto } = await arrastrar(4, 4, { nivel: 1 })
    const guia = await pagina.locator('.layer-card.drop-after').count()
    check('la guía marca dónde va a caer', guia === 1)
    await banda.dispatchEvent('drop', punto)
    await pagina.waitForTimeout(200)
    check(
      'a nivel 1, «c» sale de H y se queda en G',
      (await forma()) === 'a · G[b · H[] · c]',
      await forma(),
    )
  }

  // --- 4· Y el nivel 0 la saca del todo ------------------------------------
  // La fila de 'c' es ahora la última: a(0) G(0) b(1) H(1) c(1).
  {
    const filas = await pagina.locator('.layer-card').count()
    const { banda, punto } = await arrastrar(filas - 1, filas - 1, { nivel: 0 })
    await banda.dispatchEvent('drop', punto)
    await pagina.waitForTimeout(200)
    check(
      'a nivel 0, «c» llega a la raíz',
      (await forma()) === 'a · G[b · H[]] · c',
      await forma(),
    )
  }

  // --- 5· La franja del final: la salida sin puntería ----------------------
  // Se mete 'c' otra vez en H y se saca soltándola en la franja del final, que
  // es el camino que no exige acertar con la sangría.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    const c = s().layers[2]
    const H = s().layers[1].children[1]
    s().moveNode(c.id, H.id, 'inside-top')
  })
  await pagina.waitForTimeout(200)
  check('«c» vuelve a estar dentro de H', (await forma()) === 'a · G[b · H[c]]', await forma())

  {
    const origen = pagina.locator('.layer-card').nth(4)
    await origen.locator('.grip').dispatchEvent('pointerdown')
    const dt = await pagina.evaluateHandle(() => new DataTransfer())
    await origen.dispatchEvent('dragstart', { dataTransfer: dt })
    await pagina.waitForTimeout(100)

    const franja = pagina.locator('.layer-drop-root')
    check('al arrastrar aparece la franja de raíz', (await franja.count()) === 1)
    await franja.dispatchEvent('dragover', { dataTransfer: dt })
    await franja.dispatchEvent('drop', { dataTransfer: dt })
    await pagina.waitForTimeout(200)
    check(
      'soltar en la franja la deja abajo del todo, en la raíz',
      (await forma()) === 'a · G[b · H[]] · c',
      await forma(),
    )
  }

  // --- 6· Lo de siempre sigue funcionando ---------------------------------
  // El arreglo toca el camino por el que pasan TODOS los arrastres del panel,
  // así que meter una capa en un grupo tiene que seguir yendo.
  {
    const filas = await pagina.locator('.layer-card').count()
    const { banda, punto } = await arrastrar(filas - 1, 1, { fraccionY: 0.4, nivel: 0 })
    await banda.dispatchEvent('drop', punto)
    await pagina.waitForTimeout(200)
    check(
      'soltar en el centro de un grupo sigue metiendo la capa dentro',
      (await forma()) === 'a · G[c · b · H[]]',
      await forma(),
    )
  }

  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
  })
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  una capa se saca de su grupo arrastrándola')

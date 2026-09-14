/**
 * Dos encargos del 2026-08-07: renombrar capas y la sombra paralela.
 *
 * El renombrado tenía la mitad hecha desde hacía tiempo — `renameLayer` estaba
 * en el store, con su entrada de historial, y NO LO LLAMABA NADIE. Es el tipo de
 * cosa que se queda a medias sin que nada falle, así que aquí se comprueba el
 * camino entero: doble clic, escribir, y que el nombre quede guardado.
 *
 * De la sombra se comprueba lo que de verdad puede salir mal: que exista en el
 * catálogo, que se pueda añadir, y que MUEVA PÍXELES. Un filtro mal cableado se
 * añade igual de bien y deja la imagen idéntica.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/capas-sombra.mjs 5199
 */

import { chromium } from 'playwright'
import { createHash } from 'node:crypto'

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
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  // Se parte de un proyecto limpio: los nombres van por serie, así que lo que
  // hubiera dejado otro test cambiaría los números.
  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))
  })
  await pagina.waitForTimeout(200)

  // --- 1· Nombres por defecto correlativos --------------------------------
  const nombres = await pagina.evaluate(async () => {
    const store = window.__store
    const lienzo = document.createElement('canvas')
    lienzo.width = 128
    lienzo.height = 128
    const ctx = lienzo.getContext('2d')
    // Con alfa alrededor: sin silueta no hay sombra que proyectar.
    ctx.fillStyle = '#ffcc00'
    ctx.fillRect(24, 24, 80, 80)
    const url = lienzo.toDataURL('image/png')

    store.setState({ format: { id: 'test', label: 'test', width: 240, height: 240 } })
    for (let i = 0; i < 3; i++) store.getState().addLayer(url, `IMG_447${i}.png`, 'image')
    return store.getState().layers.map((n) => n.name)
  })

  // Entran arriba, así que la última creada queda la primera de la lista.
  check(
    'las capas nuevas se llaman «Capa 1», «Capa 2», «Capa 3»',
    JSON.stringify([...nombres].reverse()) === JSON.stringify(['Capa 1', 'Capa 2', 'Capa 3']),
    `salieron ${JSON.stringify(nombres)}`,
  )

  // --- 2· Doble clic renombra --------------------------------------------
  const fila = pagina.locator('.layer-name').first()
  await fila.dblclick()
  const campo = pagina.locator('.layer-name-input')
  check('el doble clic abre un campo de texto', (await campo.count()) === 1)

  await campo.fill('Fondo del vídeo')
  await campo.press('Enter')
  await pagina.waitForTimeout(200)

  const guardado = await pagina.evaluate(() => window.__store.getState().layers[0].name)
  check('el nombre nuevo queda guardado', guardado === 'Fondo del vídeo', `quedó «${guardado}»`)
  check('y se ve en el panel', (await fila.textContent())?.includes('Fondo del vídeo'))

  // --- 3· Esc descarta ----------------------------------------------------
  // Sin esto, empezar a renombrar sin querer no tendría marcha atrás salvo
  // deshacer, que además desharía otra cosa distinta de la que el usuario cree.
  await fila.dblclick()
  await pagina.locator('.layer-name-input').fill('esto no debería guardarse')
  await pagina.locator('.layer-name-input').press('Escape')
  await pagina.waitForTimeout(200)
  check(
    'Esc descarta el cambio',
    (await pagina.evaluate(() => window.__store.getState().layers[0].name)) === 'Fondo del vídeo',
  )

  // --- 4· Un nombre vacío no se acepta ------------------------------------
  await fila.dblclick()
  await pagina.locator('.layer-name-input').fill('   ')
  await pagina.locator('.layer-name-input').press('Enter')
  await pagina.waitForTimeout(200)
  check(
    'un nombre vacío no deja la fila sin nombre',
    (await pagina.evaluate(() => window.__store.getState().layers[0].name)) === 'Fondo del vídeo',
  )

  // --- 5· Lo que la serie tiene que garantizar: que no haya dos iguales ----
  // Al renombrar la «Capa 3» su número queda libre, así que la siguiente vuelve
  // a llamarse «Capa 3». Es correcto: lo que importa no es que el contador suba
  // siempre, sino que no haya DOS capas con el mismo nombre en el panel.
  const tras = await pagina.evaluate(() => {
    const store = window.__store
    const url = store.getState().layers[0].imageUrl
    store.getState().addLayer(url, 'otra.png', 'image')
    return store.getState().layers.map((n) => n.name)
  })
  check(
    'la capa nueva reutiliza el número que quedó libre',
    tras[0] === 'Capa 3',
    `salió «${tras[0]}» de ${JSON.stringify(tras)}`,
  )
  check(
    'y no hay dos capas con el mismo nombre',
    new Set(tras).size === tras.length,
    JSON.stringify(tras),
  )

  // --- 6· La sombra existe y mueve píxeles --------------------------------
  const hash = (d) => createHash('sha256').update(d).digest('hex')
  const dibujar = () =>
    pagina.evaluate(() => {
      const engine = window.__engine
      engine.beginOffline(1, 0)
      try {
        for (let i = 0; i < 5; i++) engine.renderFrame(1 / 30, 0)
        return engine.app.canvas.toDataURL('image/png')
      } finally {
        engine.endOffline()
      }
    })

  await pagina.evaluate(() => {
    const store = window.__store
    // Una sola capa, para que la sombra se vea contra la mesa.
    store.getState().layers.slice(1).forEach((n) => store.getState().removeNode(n.id))
  })
  await pagina.waitForTimeout(400)
  const sinSombra = hash(await dibujar())

  const puesta = await pagina.evaluate(() => {
    const store = window.__store
    store.getState().applyChain([
      {
        id: 'fxSombra',
        type: 'dropShadow',
        params: {
          distance: { kind: 'number', base: 30, mod: { kind: 'audio', amount: 0, band: { low: 20, high: 20000 }, shape: { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1, threshold: 0 } } },
          angle: { kind: 'number', base: 315, mod: { kind: 'audio', amount: 0, band: { low: 20, high: 20000 }, shape: { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1, threshold: 0 } } },
          size: { kind: 'number', base: 8, mod: { kind: 'audio', amount: 0, band: { low: 20, high: 20000 }, shape: { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1, threshold: 0 } } },
          opacity: { kind: 'number', base: 90, mod: { kind: 'audio', amount: 0, band: { low: 20, high: 20000 }, shape: { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1, threshold: 0 } } },
          color: { kind: 'number', base: 0x000000, mod: { kind: 'audio', amount: 0, band: { low: 20, high: 20000 }, shape: { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1, threshold: 0 } } },
        },
      },
    ])
    return store.getState().layers[0].effects.map((e) => e.type)
  })
  check('la sombra se puede añadir a la cadena', puesta.includes('dropShadow'), JSON.stringify(puesta))

  await pagina.waitForTimeout(500)
  const conSombra = hash(await dibujar())
  check(
    'y cambia la imagen (no es un filtro mal cableado)',
    conSombra !== sinSombra,
    'el fotograma sale idéntico con y sin sombra',
  )

  // Mover la sombra tiene que volver a cambiarla: si la distancia no llegara al
  // filtro, el fotograma seguiría siendo el mismo y el efecto sería decorativo.
  await pagina.evaluate(() => {
    const store = window.__store
    const capa = store.getState().layers[0]
    const efectos = capa.effects.map((e) =>
      e.type === 'dropShadow'
        ? { ...e, params: { ...e.params, angle: { ...e.params.angle, base: 135 } } }
        : e,
    )
    store.setState({ layers: [{ ...capa, effects: efectos }, ...store.getState().layers.slice(1)] })
  })
  await pagina.waitForTimeout(400)
  check('los mandos llegan al filtro (girar la sombra cambia la imagen)', hash(await dibujar()) !== conSombra)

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
console.log('\nPASS  renombrar capas y la sombra paralela funcionan')

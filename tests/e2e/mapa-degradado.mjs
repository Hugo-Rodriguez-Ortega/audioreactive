/**
 * Mapa de degradado — y con él, la primera prueba de verdad de la 2.10.
 *
 * Es el primer efecto con un mando que NO es un número, así que aquí no se está
 * comprobando solo un shader: se comprueba que el camino entero aguanta un
 * valor que no es un `number` — nace bien, llega al filtro, se puede editar, se
 * GUARDA y vuelve igual tras recargar. Un fallo en cualquiera de esos tramos no
 * da ningún error: el efecto se queda con la rampa por defecto, o sin ella, y
 * solo se nota mirando la imagen.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/mapa-degradado.mjs 5199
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
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

/** Dibuja unos fotogramas deterministas y devuelve la imagen. */
const dibujar = () =>
  pagina.evaluate(() => {
    const engine = window.__engine
    engine.beginOffline(1, 0)
    try {
      for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 0)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
  })

/** Lo mismo, pero componente a componente, para poder medir CUÁNTO cambia. */
const pixeles = () =>
  pagina.evaluate(() => {
    const engine = window.__engine
    engine.beginOffline(1, 0)
    try {
      for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 0)
      const origen = engine.app.canvas
      const copia = document.createElement('canvas')
      copia.width = origen.width
      copia.height = origen.height
      const ctx = copia.getContext('2d')
      ctx.drawImage(origen, 0, 0)
      return Array.from(ctx.getImageData(0, 0, copia.width, copia.height).data)
    } finally {
      engine.endOffline()
    }
  })

/** Diferencia máxima entre dos imágenes, por componente de 0 a 255. */
const maxDelta = (a, b) => {
  let max = 0
  for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i]))
  return max
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, {
    timeout: 15000,
  })

  // --- Montaje: una rampa de grises ---------------------------------------
  // Cubre TODO el rango de brillo de punta a punta, que es justo lo que este
  // efecto mapea: con una imagen plana, media rampa no se ejercitaría.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    const lienzo = document.createElement('canvas')
    lienzo.width = lienzo.height = 128
    const ctx = lienzo.getContext('2d')
    const g = ctx.createLinearGradient(0, 0, 128, 128)
    g.addColorStop(0, '#000000')
    g.addColorStop(1, '#ffffff')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
    window.__store.setState({ format: { id: 't', label: 't', width: 240, height: 240 } })
    s().addLayer(lienzo.toDataURL('image/png'), 'rampa.png', 'image')
  })
  await pagina.waitForTimeout(500)
  const sinEfecto = await dibujar()
  const sinEfectoPx = await pixeles()

  // --- 1· Nace con un mando que NO es un número ---------------------------
  const nacido = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().addEffect('gradientMap')
    const fx = s().layers[0].effects[0]
    return { tipo: fx.type, params: fx.params }
  })
  check('el efecto está en el catálogo y se añade', nacido.tipo === 'gradientMap')
  check(
    'el mando del degradado nace como RAMPA, no como número',
    nacido.params?.gradient?.kind === 'ramp',
    `salió ${JSON.stringify(nacido.params?.gradient?.kind)}`,
  )
  check(
    'con al menos dos paradas, que es lo mínimo para interpolar',
    (nacido.params?.gradient?.stops?.length ?? 0) >= 2,
  )
  check(
    'y los mandos que lo rodean sí son números modulables',
    nacido.params?.mix?.kind === 'number' && nacido.params?.offset?.kind === 'number',
  )

  await pagina.waitForTimeout(400)
  const conEfecto = await dibujar()
  check('el efecto mueve píxeles', conEfecto !== sinEfecto)

  // --- 2· La rampa llega al shader ----------------------------------------
  // Es lo que prueba que la tabla de consulta se sube a la GPU: si el filtro se
  // quedara con la textura del principio, esto daría la misma imagen.
  const fxId = await pagina.evaluate(() => window.__store.getState().layers[0].effects[0].id)
  await pagina.evaluate((id) => {
    window.__store.getState().setParamRamp(id, 'gradient', [
      { at: 0, color: 0x00ff00 },
      { at: 1, color: 0x0000ff },
    ])
  }, fxId)
  await pagina.waitForTimeout(400)
  const otraRampa = await dibujar()
  check('cambiar las paradas cambia la imagen', otraRampa !== conEfecto)

  // Y reordenarlas también: si el interpolador leyera la lista en crudo en vez
  // de la tabla saneada, dar la vuelta a dos paradas no se notaría.
  await pagina.evaluate((id) => {
    window.__store.getState().setParamRamp(id, 'gradient', [
      { at: 0, color: 0x0000ff },
      { at: 1, color: 0x00ff00 },
    ])
  }, fxId)
  await pagina.waitForTimeout(400)
  check('darles la vuelta también', (await dibujar()) !== otraRampa)

  // --- 3· El efecto en reposo devuelve la imagen ---------------------------
  /*
    Con la mezcla a 0 el shader tiene que devolver el píxel de entrada.

    Se comprueba con una tolerancia de UN escalón de 8 bits, y no con igualdad
    exacta, porque medir dio un resultado que conviene dejar escrito: añadir
    CUALQUIER filtro en su valor neutro (brillo a 1, contraste a 1, invertir a
    0) cambia exactamente los mismos ~369 componentes en ±1. No es cosa de este
    efecto ni del des-premultiplicado — los píxeles que bailan son OPACOS—, sino
    del pase de render de más: con filtro, la capa se dibuja a una textura
    intermedia y se compone después, y cada paso cuantiza a 8 bits por su
    cuenta. Exigir igualdad exacta aquí sería exigir algo que no cumple ningún
    filtro del proyecto.
  */
  await pagina.evaluate((id) => {
    window.__store.getState().setParamBase(id, 'mix', 0)
  }, fxId)
  await pagina.waitForTimeout(400)
  const delta = maxDelta(await pixeles(), sinEfectoPx)
  check(
    'con la mezcla a 0 devuelve la imagen de entrada (±1 por el pase extra)',
    delta <= 1,
    `la diferencia máxima fue de ${delta}`,
  )

  // --- 4· Los mandos numéricos llegan al filtro ---------------------------
  await pagina.evaluate((id) => {
    const s = () => window.__store.getState()
    s().setParamBase(id, 'mix', 1)
    s().setParamBase(id, 'offset', 0.4)
  }, fxId)
  await pagina.waitForTimeout(400)
  const conOffset = await dibujar()
  check('el desplazamiento cambia el resultado', conOffset !== otraRampa)

  await pagina.evaluate((id) => {
    window.__store.getState().setParamBase(id, 'contrast', 2.4)
  }, fxId)
  await pagina.waitForTimeout(400)
  check('y el contraste también', (await dibujar()) !== conOffset)

  // --- 5· El panel dibuja el editor y NO el bloque de modulación ----------
  // Ofrecer sensibilidad y banda a un mando que no se modula sería mentir sobre
  // lo que se está guardando.
  await pagina.waitForTimeout(300)
  const rampaUI = pagina.locator('.ramp-param')
  check('el panel dibuja el editor de rampa', (await rampaUI.count()) === 1)
  check(
    'con una fila por parada',
    (await pagina.locator('.ramp-stop').count()) === 2,
    `salieron ${await pagina.locator('.ramp-stop').count()}`,
  )
  check(
    'y sin selector de fuente para la rampa',
    (await rampaUI.locator('.source-select').count()) === 0,
  )

  // --- 6· LA prueba de la 2.10: sobrevive a guardar y recargar ------------
  // Aquí es donde un modelo que no supiera guardar algo que no es un número se
  // rompería en silencio: al volver, el efecto tendría la rampa por defecto y
  // el usuario vería su montaje cambiado sin ningún aviso.
  await pagina.evaluate((id) => {
    window.__store.getState().setParamRamp(id, 'gradient', [
      { at: 0, color: 0x102030 },
      { at: 0.25, color: 0xff8800 },
      { at: 1, color: 0xeeff00 },
    ])
  }, fxId)
  // Al autoguardado le hace falta un respiro antes de recargar.
  await pagina.waitForTimeout(1500)
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store?.getState().layers.length, null, {
    timeout: 15000,
  })
  await pagina.waitForTimeout(600)

  const tras = await pagina.evaluate(() => {
    const fx = window.__store.getState().layers[0].effects[0]
    return { tipo: fx.type, gradient: fx.params.gradient, mix: fx.params.mix }
  })
  check('tras recargar, el efecto sigue ahí', tras.tipo === 'gradientMap')
  check('y su mando sigue siendo una rampa', tras.gradient?.kind === 'ramp')
  check(
    'con las paradas exactas que se habían dejado',
    JSON.stringify(tras.gradient?.stops) ===
      JSON.stringify([
        { at: 0, color: 0x102030 },
        { at: 0.25, color: 0xff8800 },
        { at: 1, color: 0xeeff00 },
      ]),
    JSON.stringify(tras.gradient?.stops),
  )
  check('y los mandos numéricos siguen siendo numéricos', tras.mix?.kind === 'number')

  check('ningún error de consola (el shader compila)', erroresConsola.length === 0)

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
console.log('\nPASS  el mapa de degradado mapea, se edita y se guarda')

/**
 * Bolas con carácter — la cadena de glifos que sellan las Bolas en vez de la
 * esfera.
 *
 * Lo que se comprueba no es solo que «salgan letras». Cada mando nuevo puede
 * fallar en silencio de una forma distinta, y todas dan una imagen plausible:
 *
 *  - la FUENTE podría no llegar al dibujo de la tira (todo saldría con la letra
 *    de repuesto, y dos fuentes darían los mismos píxeles);
 *  - la tira podría no volver a subirse a la GPU al cambiar los caracteres (se
 *    quedarían las letras viejas);
 *  - el fichero podría no guardar el mando de fuente (tras recargar, otra letra);
 *  - y un Bolas en «Esfera» podría ponerse a dibujar texto que no usa.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/bolas-caracter.mjs 5199
 *
 * Deja `tests/e2e/bolas-caracter.png` para mirar a ojo la orientación y el
 * centrado de las letras, que ningún hash dice si están bien.
 */

import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`
const CAPTURA = join(dirname(fileURLToPath(import.meta.url)), 'bolas-caracter.png')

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

const efecto = () => pagina.evaluate(() => window.__store.getState().layers[0].effects[0])

/** Cambia un mando numérico del efecto y deja que el motor lo recoja. */
const base = async (key, value) => {
  await pagina.evaluate(
    ({ key, value }) => {
      const s = window.__store.getState()
      s.setParamBase(s.layers[0].effects[0].id, key, value)
    },
    { key, value },
  )
  await pagina.waitForTimeout(200)
}

/** Cambia un mando de texto (caracteres o fuente) del efecto. */
const texto = async (key, value) => {
  await pagina.evaluate(
    ({ key, value }) => {
      const s = window.__store.getState()
      s.setParamText(s.layers[0].effects[0].id, key, value)
    },
    { key, value },
  )
  await pagina.waitForTimeout(200)
}

/** Espera a que la fuente a la que apunta el efecto esté cargada de verdad. */
const esperarFuente = () =>
  pagina.waitForFunction(
    () => {
      const id = window.__store.getState().layers[0]?.effects[0]?.params.font?.value
      if (!id) return false
      return [...document.fonts].some((f) => f.family === `ar-${id}` && f.status === 'loaded')
    },
    null,
    { timeout: 10000 },
  )

/** La tira de glifos del primer efecto de la primera capa, vista desde el motor. */
const tira = () =>
  pagina.evaluate(() => {
    const s = window.__store.getState()
    const capa = s.layers[0]
    const entry = window.__engine.views.get(capa.id)?.filters.get(capa.effects[0].id)
    const glyphs = entry?.filter.glyphs
    return glyphs
      ? {
          lado: glyphs.lienzo.width,
          firma: glyphs.firma,
          count: glyphs.count,
          niveles: glyphs.source.mipLevelCount,
        }
      : null
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  // --- Montaje: una imagen con color en las dos direcciones ---------------
  // Cada letra toma el color de la imagen que tiene debajo: con una imagen
  // plana no se vería si eso se conserva.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    const lienzo = document.createElement('canvas')
    lienzo.width = lienzo.height = 128
    const ctx = lienzo.getContext('2d')
    const h = ctx.createLinearGradient(0, 0, 128, 0)
    h.addColorStop(0, '#ff3355')
    h.addColorStop(0.5, '#ffd166')
    h.addColorStop(1, '#3a86ff')
    ctx.fillStyle = h
    ctx.fillRect(0, 0, 128, 128)
    const v = ctx.createLinearGradient(0, 0, 0, 128)
    v.addColorStop(0, 'rgba(255,255,255,0.35)')
    v.addColorStop(1, 'rgba(0,0,0,0.35)')
    ctx.fillStyle = v
    ctx.fillRect(0, 0, 128, 128)
    window.__store.setState({ format: { id: 't', label: 't', width: 240, height: 240 } })
    s().addLayer(lienzo.toDataURL('image/png'), 'color.png', 'image')
  })
  await pagina.waitForTimeout(500)

  // --- 1· Nace en «Esfera», con sus mandos nuevos y su fuente -------------
  await pagina.evaluate(() => window.__store.getState().addEffect('balls'))
  await pagina.waitForTimeout(300)
  const nacido = await efecto()
  const fuentes = await pagina.evaluate(() => window.__store.getState().fonts)
  check('nace con la forma en «Esfera»', nacido.params.shape?.kind === 'number' && nacido.params.shape.base === 0)
  check(
    'los caracteres nacen como TEXTO',
    nacido.params.chars?.kind === 'text' && nacido.params.chars.value === 'AUDIO',
    JSON.stringify(nacido.params.chars),
  )
  check(
    'la fuente nace como texto con el id de Inter',
    nacido.params.font?.kind === 'text' && nacido.params.font.value === 'b-inter',
    JSON.stringify(nacido.params.font),
  )
  check(
    'y esa fuente entra en el documento sin embeberse',
    fuentes.some((f) => f.id === 'b-inter' && !f.embedded),
    JSON.stringify(fuentes),
  )
  await esperarFuente()

  // Rejilla grande para que las letras se lean en 240 px.
  await base('spacing', 60)
  await base('size', 1)
  const esfera = await dibujar()
  // Nace de 2 px (no de 1: ver `GlyphAtlas`) y con la esfera no se dibuja nada.
  const enEsfera = await tira()
  check(
    'con la esfera la tira de glifos no se dibuja',
    enEsfera?.lado === 2 && enEsfera.firma === '',
    JSON.stringify(enEsfera),
  )

  // --- 2· «Carácter» sella letras ----------------------------------------
  await base('shape', 1)
  const caracter = await dibujar()
  check('cambiar a «Carácter» cambia el dibujo', caracter !== esfera)
  writeFileSync(CAPTURA, Buffer.from(caracter.split(',')[1], 'base64'))
  const t = await tira()
  check('la tira tiene los cinco caracteres', t?.count === 5 && t.lado === 512, JSON.stringify(t))
  /*
    La tira ya se había subido a la GPU con 1 px mientras la forma era «Esfera».
    PixiJS calcula los niveles de mipmap solo en esa primera subida, así que si
    nadie los rehace al crecer, aquí seguiría habiendo UNO: las letras pequeñas
    se verían finas y con dientes, y tras recargar (tira nacida grande) bien.
  */
  check('al crecer, la tira rehace sus niveles de mipmap (512 px → 10)', t?.niveles === 10, JSON.stringify(t))

  // --- 3· Los caracteres importan, y se vuelven a subir a la GPU ----------
  await texto('chars', 'O')
  const conO = await dibujar()
  await texto('chars', 'I')
  const conI = await dibujar()
  check('cambiar el carácter cambia el dibujo (la tira se resube)', conO !== conI)

  // Vacío: no dibuja nada. La referencia es la MISMA capa oculta, no el lienzo
  // sin capas (que lleva el marcador de «no hay capas»).
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.toggleLayerVisible(s.layers[0].id)
  })
  await pagina.waitForTimeout(250)
  const oculta = await dibujar()
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.toggleLayerVisible(s.layers[0].id)
  })
  await texto('chars', '')
  check('una cadena vacía no dibuja nada', (await dibujar()) === oculta)

  // --- 4· El reparto -----------------------------------------------------
  await texto('chars', 'AB')
  await base('order', 0)
  const enOrden = await dibujar()
  await base('order', 1)
  const alAzar = await dibujar()
  check('«En orden» y «Al azar» reparten distinto', enOrden !== alAzar)
  check('«Al azar» es estable: dos pasadas dan lo mismo', (await dibujar()) === alAzar)
  await base('order', 0)

  // --- 5· El relieve no hace nada con carácter ---------------------------
  await texto('chars', 'AUDIO')
  await base('relief', 0)
  const sinRelieve = await dibujar()
  await base('relief', 1)
  check('el relieve no cambia nada con la forma en «Carácter»', (await dibujar()) === sinRelieve)

  // --- 6· La fuente se usa DE VERDAD --------------------------------------
  const conInter = await dibujar()
  await pagina.evaluate(async () => {
    const { bundledProjectFont } = await import('/src/fonts/index.ts')
    window.__store.getState().addProjectFont(bundledProjectFont('anton'))
  })
  await texto('font', 'b-anton')
  await esperarFuente()
  await pagina.waitForTimeout(300)
  const conAnton = await dibujar()
  check('dos fuentes distintas dan letras distintas', conInter !== conAnton)

  // --- 7· El grosor, sobre una fuente variable ---------------------------
  await texto('font', 'b-inter')
  await esperarFuente()
  await base('weight', 100)
  const fina = await dibujar()
  await base('weight', 900)
  const gruesa = await dibujar()
  check('el grosor cambia las letras (Inter es variable)', fina !== gruesa)

  // --- 8· Quieto no redibuja la tira -------------------------------------
  const antes = (await tira())?.firma
  await dibujar()
  await dibujar()
  check('varios fotogramas quietos no redibujan la tira', (await tira())?.firma === antes && !!antes)

  // --- 9· Se guarda y vuelve igual tras RECARGAR -------------------------
  /*
    Sobre una capa de FORMA y no sobre la imagen del montaje. La imagen se metió
    como `data:` directamente en el store, un atajo del test que no pasa por el
    guardado de ficheros: tras recargar vuelve sin imagen, y la comparación de
    píxeles fallaría por eso y no por las Bolas. Una forma se dibuja con sus
    mandos y vuelve entera sin fichero.
  */
  await pagina.evaluate(async () => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    s().addShape('rect')
    s().setShapeBase('width', 200)
    s().setShapeBase('height', 200)
    s().setShapeBase('fill', 0x3a86ff)
    s().addEffect('balls')
    const { bundledProjectFont } = await import('/src/fonts/index.ts')
    s().addProjectFont(bundledProjectFont('playfair'))
    const id = s().layers[0].effects[0].id
    s().setParamBase(id, 'shape', 1)
    s().setParamBase(id, 'spacing', 60)
    s().setParamBase(id, 'size', 1)
  })
  await texto('chars', 'HOLA')
  await texto('font', 'b-playfair')
  await esperarFuente()
  await pagina.waitForTimeout(300)
  const guardado = await dibujar()
  await pagina.waitForTimeout(900) // el autoguardado espera a que haya calma
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await esperarFuente()
  await pagina.waitForTimeout(600)
  const tras = await efecto()
  check(
    'los mandos nuevos vuelven tras recargar',
    tras?.params.shape?.base === 1 &&
      tras.params.chars?.value === 'HOLA' &&
      tras.params.font?.value === 'b-playfair',
    JSON.stringify(tras?.params),
  )
  check('y se ve EXACTAMENTE igual', (await dibujar()) === guardado)

  // --- 10· Un proyecto de antes del carácter se completa y estrena fuente --
  const viejo = await pagina.evaluate(() => {
    const s = window.__store.getState()
    const capa = s.layers[0]
    const params = { ...capa.effects[0].params }
    delete params.shape
    delete params.chars
    delete params.font
    delete params.order
    delete params.weight
    s.hydrate({
      layers: [{ ...capa, effects: [{ ...capa.effects[0], params }] }],
      fonts: [],
    })
    const tras = window.__store.getState()
    const fx = tras.layers[0].effects[0]
    return {
      forma: fx.params.shape,
      fuente: fx.params.font?.value,
      fuentes: tras.fonts.map((f) => f.id),
    }
  })
  check(
    'un Bolas guardado sin los mandos nuevos sigue en «Esfera» y estático',
    viejo.forma?.base === 0 && viejo.forma?.mod?.amount === 0,
    JSON.stringify(viejo.forma),
  )
  check(
    'y su fuente por defecto entra en el documento',
    viejo.fuente === 'b-inter' && viejo.fuentes.includes('b-inter'),
    JSON.stringify(viejo),
  )

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

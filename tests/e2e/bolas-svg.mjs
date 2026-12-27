/**
 * Bolas con SVG — uno o varios SVG importados sellan las bolas, y el mando
 * «Color» (Imagen / A elegir).
 *
 * Cada pieza puede fallar en silencio con una imagen plausible:
 *
 *  - el SVG carga ASÍNCRONO: si la tira no se redibuja al llegar, la forma
 *    «SVG» se queda en blanco para siempre;
 *  - el saneado podría romper el SVG (sin viewBox o sin tamaño, un `<img>` lo
 *    dibuja a 0 × 0);
 *  - con varios, el reparto podría no usarlos todos;
 *  - «A elegir» podría no llegar al shader (seguiría el color de la imagen);
 *  - y el fichero podría no guardar la lista.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/bolas-svg.mjs 5199
 *
 * Deja `tests/e2e/bolas-svg.png` para mirar a ojo el centrado de los SVG.
 */

import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`
const CAPTURA = join(dirname(fileURLToPath(import.meta.url)), 'bolas-svg.png')

const fallos = []
const check = (nombre, condicion, detalle = '') => {
  if (condicion) console.log(`  ok    ${nombre}`)
  else {
    console.error(`  FAIL  ${nombre}${detalle ? ` — ${detalle}` : ''}`)
    fallos.push(nombre)
  }
}

// Tres SVG fabricados aquí: sin binarios en el repo. El primero NO trae viewBox
// (solo width/height), que es justo lo que el saneado tiene que arreglar.
const ESTRELLA =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M12 1l3 8h8l-6 5 2 9-7-5-7 5 2-9-6-5h8z" fill="#000"/></svg>'
const CIRCULO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="red"/><script>alert(1)</script></svg>'
const BARRA =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect x="4" y="0" width="2" height="10" onclick="x()"/></svg>'

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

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

/**
 * El color medio de los píxeles opacos del lienzo, en 0..255. Los bordes
 * suavizados lo oscurecen, así que el tono se compara por proporción.
 */
const colorMedio = () =>
  pagina.evaluate(async () => {
    const engine = window.__engine
    engine.beginOffline(1, 0)
    let url
    try {
      for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 0)
      url = engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
    const img = new Image()
    img.src = url
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const d = ctx.getImageData(0, 0, c.width, c.height).data
    let r = 0, g = 0, b = 0, n = 0
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 250) continue
      // El fondo del escenario es negro: solo cuentan los píxeles de bola.
      if (d[i] + d[i + 1] + d[i + 2] < 30) continue
      r += d[i]; g += d[i + 1]; b += d[i + 2]; n++
    }
    return n ? { r: r / n, g: g / n, b: b / n, n } : { r: 0, g: 0, b: 0, n: 0 }
  })

const efecto = () => pagina.evaluate(() => window.__store.getState().layers[0].effects[0])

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

/** Sanea los SVG con el módulo de verdad y los guarda en el mando. */
const ponerSvgs = (lista) =>
  pagina.evaluate(async (lista) => {
    const { sanitizeSvg, encodeSvgList } = await import('/src/shapes/svgStamp.ts')
    const s = window.__store.getState()
    s.setParamText(s.layers[0].effects[0].id, 'svgs', encodeSvgList(lista.map(sanitizeSvg)))
  }, lista)

const tira = () =>
  pagina.evaluate(() => {
    const s = window.__store.getState()
    const capa = s.layers[0]
    const glyphs = window.__engine.views.get(capa.id)?.filters.get(capa.effects[0].id)?.filter.glyphs
    return glyphs ? { lado: glyphs.lienzo.width, firma: glyphs.firma, count: glyphs.count } : null
  })

/** Dibuja hasta que la tira tenga `n` SVG: la carga es asíncrona. */
const esperarTira = async (n) => {
  for (let i = 0; i < 50; i++) {
    await dibujar()
    if ((await tira())?.count === n) return true
    await pagina.waitForTimeout(100)
  }
  return false
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  // --- 0· El saneado --------------------------------------------------------
  const saneado = await pagina.evaluate(
    async ({ ESTRELLA, CIRCULO, BARRA }) => {
      const { sanitizeSvg } = await import('/src/shapes/svgStamp.ts')
      let noSvg = ''
      try {
        sanitizeSvg('<html><body/></html>')
      } catch (e) {
        noSvg = e.message
      }
      return { e: sanitizeSvg(ESTRELLA), c: sanitizeSvg(CIRCULO), b: sanitizeSvg(BARRA), noSvg }
    },
    { ESTRELLA, CIRCULO, BARRA },
  )
  check('sin viewBox se lo pone desde width/height', saneado.e.includes('viewBox="0 0 24 24"'), saneado.e)
  check('y fija el tamaño a 256', saneado.e.includes('width="256"') && saneado.e.includes('height="256"'))
  check('quita los <script>', !saneado.c.includes('script'), saneado.c)
  check('quita los atributos on*', !saneado.b.includes('onclick'), saneado.b)
  check('rechaza lo que no es SVG', saneado.noSvg.length > 0)

  // --- Montaje: una forma azul, que vuelve entera tras recargar ------------
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({ format: { id: 't', label: 't', width: 240, height: 240 } })
    s().addShape('rect')
    s().setShapeBase('width', 200)
    s().setShapeBase('height', 200)
    s().setShapeBase('fill', 0x3a86ff)
    s().addEffect('balls')
  })
  await pagina.waitForTimeout(400)

  // --- 1· Nace con los mandos nuevos, sin cambiar de aspecto ---------------
  const nacido = await efecto()
  check('la lista de SVG nace como texto vacío', nacido.params.svgs?.kind === 'text' && nacido.params.svgs.value === '')
  check('el color nace en «Imagen»', nacido.params.colorMode?.base === 0)
  await base('spacing', 60)
  await base('size', 1)
  const esfera = await dibujar()

  // --- 2· «SVG» sin SVG no sella nada --------------------------------------
  await base('shape', 2)
  const vacio = await tira()
  check('sin SVG la tira está vacía', vacio?.count === 0, JSON.stringify(vacio))

  // --- 3· Un SVG --------------------------------------------------------------
  await ponerSvgs([ESTRELLA])
  check('el SVG carga y entra en la tira', await esperarTira(1), JSON.stringify(await tira()))
  const t1 = await tira()
  check('una celda de 256 px', t1?.lado === 256, JSON.stringify(t1))
  const uno = await dibujar()
  check('la forma «SVG» dibuja distinto que la esfera', uno !== esfera)
  writeFileSync(CAPTURA, Buffer.from(uno.split(',')[1], 'base64'))

  // --- 4· Varios, y el reparto ----------------------------------------------
  await ponerSvgs([ESTRELLA, CIRCULO, BARRA])
  check('los tres entran en la tira', await esperarTira(3), JSON.stringify(await tira()))
  check('tres SVG → tira de 2 × 2 de 256 px', (await tira())?.lado === 512)
  await base('order', 0)
  const enOrden = await dibujar()
  check('con varios el dibujo cambia', enOrden !== uno)
  await base('order', 1)
  const alAzar = await dibujar()
  check('«En orden» y «Al azar» reparten distinto', enOrden !== alAzar)
  check('«Al azar» es estable', (await dibujar()) === alAzar)

  // --- 5· Color: A elegir -----------------------------------------------------
  const deImagen = await colorMedio()
  check('con «Imagen» las bolas son azules como la forma', deImagen.b > deImagen.r * 2, JSON.stringify(deImagen))
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.setParamBase(s.layers[0].effects[0].id, 'tint', 0xff2020)
  })
  await base('colorMode', 1)
  const elegido = await colorMedio()
  check('con «A elegir» las bolas son del color elegido (rojo)', elegido.r > elegido.b * 2, JSON.stringify(elegido))
  // También vale para la esfera.
  await base('shape', 0)
  const esferaRoja = await colorMedio()
  check('y también con la esfera', esferaRoja.r > esferaRoja.b * 2, JSON.stringify(esferaRoja))
  await base('shape', 2)
  await base('colorMode', 0)

  // --- 6· Quieto no redibuja --------------------------------------------------
  const antes = (await tira())?.firma
  await dibujar()
  await dibujar()
  check('fotogramas quietos no redibujan la tira', (await tira())?.firma === antes && !!antes)

  // --- 7· Se guarda y vuelve igual tras recargar ----------------------------
  const guardado = await dibujar()
  await pagina.waitForTimeout(900)
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.waitForTimeout(400)
  const tras = await efecto()
  check(
    'la lista vuelve tras recargar',
    tras?.params.shape?.base === 2 && JSON.parse(tras.params.svgs?.value || '[]').length === 3,
  )
  check('los SVG vuelven a cargar', await esperarTira(3))
  check('y se ve EXACTAMENTE igual', (await dibujar()) === guardado)

  // --- 8· El export espera a que carguen -------------------------------------
  const listo = await pagina.evaluate(async () => {
    const { svgStampsReady } = await import('/src/engine/glyphAtlas.ts')
    await svgStampsReady()
    return true
  })
  check('svgStampsReady resuelve', listo)

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

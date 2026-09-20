/**
 * Importar un `.ai` de Illustrator (nota de Hugo del 2026-09-19).
 *
 * Un `.ai` es, por dentro, el formato privado de Illustrator; lo único legible
 * es la copia PDF que guarda al marcar «Crear archivo PDF compatible». Aquí se
 * fabrica un PDF de verdad con el propio Chrome (`page.pdf()`), se mete por el
 * selector como si fuera un `.ai` y se comprueba que:
 *
 *   - entra como una capa de imagen con el dibujo pintado;
 *   - el aviso dice que, para trazados editables, hay que exportar SVG;
 *   - un fichero ilegible avisa y no crea capas.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/ai-import.mjs 5199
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


/**
 * Un PDF con dos CAPAS (los «grupos de contenido opcional» del formato, que es
 * lo que escribe Illustrator al exportar con capas de Acrobat). Se construye a
 * mano porque ninguna herramienta a mano las genera: Chrome imprime PDF plano.
 */
function pdfConCapas() {
  const contenido = `/OC /oc1 BDC
0 0.25 0.85 rg
0 200 400 200 re f
EMC
/OC /oc2 BDC
0.9 0.6 0.05 rg
0 0 400 200 re f
EMC
`
  const objetos = [
    `<</Type/Catalog/Pages 2 0 R/OCProperties<</OCGs[5 0 R 6 0 R]/D<</ON[5 0 R 6 0 R]/Order[5 0 R 6 0 R]>>>>>>`,
    `<</Type/Pages/Kids[3 0 R]/Count 1>>`,
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 400]/Resources<</Properties<</oc1 5 0 R/oc2 6 0 R>>>>/Contents 4 0 R>>`,
    `<</Length ${contenido.length}>>\nstream\n${contenido}endstream`,
    `<</Type/OCG/Name(Azul)>>`,
    `<</Type/OCG/Name(Naranja)>>`,
  ]
  let pdf = '%PDF-1.5\n'
  const offsets = []
  objetos.forEach((cuerpo, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${cuerpo}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<</Size ${objetos.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') erroresConsola.push(m.text())
})

try {
  // Un PDF de verdad, impreso por Chrome: dos franjas de color sobre blanco.
  const hoja = await navegador.newPage()
  await hoja.setContent(`
    <style>
      @page { size: 400px 400px; margin: 0 }
      body { margin: 0; width: 400px; height: 400px; background: #ffffff }
      .a { position: absolute; left: 0; top: 0; width: 400px; height: 200px; background: #1040d0 }
      .b { position: absolute; left: 0; top: 200px; width: 400px; height: 200px; background: #e0a010 }
    </style>
    <div class="a"></div><div class="b"></div>
  `)
  const pdf = await hoja.pdf({ width: '400px', height: '400px', printBackground: true, pageRanges: '1' })
  await hoja.close()
  check('el documento de prueba se ha podido imprimir', pdf.length > 500, `${pdf.length} bytes`)

  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({
      format: { id: 't', label: 't', width: 400, height: 400 },
      canvasColor: '#000000',
    })
  })

  await pagina.setInputFiles('input[accept=".ai,.pdf,application/pdf,application/postscript"]', {
    name: 'dibujo.ai',
    mimeType: 'application/postscript',
    buffer: pdf,
  })
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 20000 })
  await pagina.waitForTimeout(700)

  const capa = await pagina.evaluate(() => {
    const n = window.__store.getState().layers[0]
    return { nombre: n.name, kind: n.kind, tipo: n.mediaType }
  })
  check('entra como una capa de imagen con el nombre del fichero', capa.kind === 'layer' && capa.tipo === 'image' && capa.nombre === 'dibujo', JSON.stringify(capa))

  const aviso = await pagina.locator('.warn-hint').first().textContent().catch(() => '')
  check('avisa de que para trazados hay que exportar SVG', /svg/i.test(aviso ?? ''), aviso ?? '')

  const pixeles = await pagina.evaluate(() => {
    const e = window.__engine
    e.beginOffline(1, 0)
    try {
      e.renderFrame(1 / 30, 0)
      const o = document.createElement('canvas')
      o.width = 400
      o.height = 400
      const ctx = o.getContext('2d')
      ctx.drawImage(e.app.canvas, 0, 0, 400, 400)
      const leer = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
      return { arriba: leer(200, 80), abajo: leer(200, 320) }
    } finally {
      e.endOffline()
    }
  })
  check('el dibujo se pinta: la franja de arriba es azul', pixeles.arriba[2] > 120 && pixeles.arriba[0] < 120, pixeles.arriba.join(','))
  check('y la de abajo, naranja', pixeles.abajo[0] > 150 && pixeles.abajo[2] < 120, pixeles.abajo.join(','))

  // Un fichero ilegible (un .ai sin copia PDF se comporta igual).
  const antes = await pagina.evaluate(() => window.__store.getState().layers.length)
  await pagina.setInputFiles('input[accept=".ai,.pdf,application/pdf,application/postscript"]', {
    name: 'viejo.ai',
    mimeType: 'application/postscript',
    buffer: Buffer.from('%!PS-Adobe-3.0 sin copia pdf'),
  })
  await pagina.waitForTimeout(2500)
  const despues = await pagina.evaluate(() => window.__store.getState().layers.length)
  const aviso2 = await pagina.locator('.warn-hint').first().textContent().catch(() => '')
  check('un .ai que no se puede leer avisa y no crea capas', despues === antes && /pdf compatible|no se pudo/i.test(aviso2 ?? ''), `${antes}→${despues} · ${aviso2}`)

  // --- Un documento CON capas: una capa del proyecto por cada una -----------
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
  })
  await pagina.setInputFiles('input[accept=".ai,.pdf,application/pdf,application/postscript"]', {
    name: 'porCapas.ai',
    mimeType: 'application/postscript',
    buffer: pdfConCapas(),
  })
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 20000 })
  await pagina.waitForTimeout(700)
  const conCapas = await pagina.evaluate(() => {
    const n = window.__store.getState().layers[0]
    return {
      kind: n.kind,
      nombre: n.name,
      hijos: n.kind === 'group' ? n.children.map((c) => c.name) : [],
    }
  })
  check(
    'un documento con capas entra como un grupo con una capa por cada una',
    conCapas.kind === 'group' && conCapas.hijos.length === 2,
    JSON.stringify(conCapas),
  )
  check(
    'y cada capa conserva su nombre del documento',
    conCapas.hijos.join(',') === 'Azul,Naranja' || conCapas.hijos.join(',') === 'Naranja,Azul',
    conCapas.hijos.join(','),
  )

  // --- Lo que el documento NO pinta tiene que quedar transparente (2026-09-20) ---
  // pdf.js pinta la página de blanco por defecto, como una página. Aquí el
  // documento es una CAPA: ese blanco tapaba todo lo que hubiera debajo.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    // Un fondo de mesa bien reconocible: si se ve, es que el .ai no lo tapa.
    window.__store.setState({ canvasColor: '#00c000' })
  })
  const hoja2 = await navegador.newPage()
  // Sin fondo en el body: Chrome deja el resto de la página SIN PINTAR, que es
  // lo que hace un .ai sin fondo.
  await hoja2.setContent(`
    <style>
      @page { size: 400px 400px; margin: 0 }
      body { margin: 0; width: 400px; height: 400px }
      .c { position: absolute; left: 0; top: 0; width: 400px; height: 120px; background: #1040d0 }
    </style>
    <div class="c"></div>
  `)
  const pdfSinFondo = await hoja2.pdf({ width: '400px', height: '400px', printBackground: true, pageRanges: '1' })
  await hoja2.close()

  await pagina.setInputFiles('input[type=file][accept*=".ai"]', {
    name: 'sinFondo.ai',
    mimeType: 'application/postscript',
    buffer: pdfSinFondo,
  })
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 20000 })
  await pagina.waitForTimeout(700)
  const transparencia = await pagina.evaluate(() => {
    const e = window.__engine
    e.beginOffline(1, 0)
    try {
      e.renderFrame(1 / 30, 0)
      const o = document.createElement('canvas')
      o.width = 400
      o.height = 400
      const ctx = o.getContext('2d')
      ctx.drawImage(e.app.canvas, 0, 0, 400, 400)
      const leer = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
      return { dibujo: leer(200, 60), vacio: leer(200, 300) }
    } finally {
      e.endOffline()
    }
  })
  check(
    'donde el documento dibuja, se ve el dibujo',
    transparencia.dibujo[2] > 120 && transparencia.dibujo[1] < 120,
    transparencia.dibujo.join(','),
  )
  check(
    'y donde no dibuja se ve el fondo de la mesa, no un blanco',
    transparencia.vacio[1] > 120 && transparencia.vacio[0] < 120 && transparencia.vacio[2] < 120,
    transparencia.vacio.join(','),
  )

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

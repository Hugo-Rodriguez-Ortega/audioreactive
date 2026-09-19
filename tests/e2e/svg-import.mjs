/**
 * Importar un SVG como capas de TRAZADO (nota de Hugo del 2026-09-19).
 *
 * Se mete un SVG con dos formas —un cuadrado y un círculo, una de ellas dentro
 * de un grupo con `transform`— por el selector de ficheros y se comprueba que:
 *
 *   - salen dos capas de trazado, agrupadas y con el nombre del fichero;
 *   - los puntos llegan al documento y se dibujan en el lienzo;
 *   - el recorte audio-reactivo funciona sobre lo importado (con «Fin» al 10 %
 *     se ve mucha menos línea que al 100 %);
 *   - un fichero que no es un SVG avisa y no crea capas.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/svg-import.mjs 5199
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

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect x="10" y="10" width="30" height="30"/>
  <g transform="translate(50 50)">
    <circle cx="10" cy="10" r="15"/>
  </g>
</svg>`

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') erroresConsola.push(m.text())
})

/** Píxeles no negros del lienzo: cuánta línea hay pintada. */
const pintados = () =>
  pagina.evaluate(async () => {
    const e = window.__engine
    e.beginOffline(1, 0)
    try {
      e.renderFrame(1 / 30, 0)
      const o = document.createElement('canvas')
      o.width = 320
      o.height = 180
      const ctx = o.getContext('2d')
      ctx.drawImage(e.app.canvas, 0, 0, 320, 180)
      const d = ctx.getImageData(0, 0, 320, 180).data
      let n = 0
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) n++
      return n
    } finally {
      e.endOffline()
    }
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({
      format: { id: 't', label: 't', width: 320, height: 180 },
      canvasColor: '#000000',
    })
  })

  await pagina.setInputFiles('input[accept=".svg,image/svg+xml"]', {
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(SVG),
  })
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 10000 })

  const arbol = await pagina.evaluate(() => {
    const capa = window.__store.getState().layers[0]
    return {
      kind: capa.kind,
      name: capa.name,
      hijos: capa.kind === 'group' ? capa.children.map((c) => ({
        kind: c.shape?.kind,
        puntos: c.shape?.points?.length ?? 0,
        cerrado: c.shape?.params?.closed?.base,
        suavizado: c.shape?.params?.smooth?.base,
      })) : [],
    }
  })
  check('el SVG entra como un grupo con el nombre del fichero', arbol.kind === 'group' && arbol.name === 'logo', JSON.stringify({ kind: arbol.kind, name: arbol.name }))
  check('con una capa de trazado por forma', arbol.hijos.length === 2 && arbol.hijos.every((h) => h.kind === 'path'), JSON.stringify(arbol.hijos))
  check('los puntos llegan al documento', arbol.hijos.every((h) => h.puntos >= 4), JSON.stringify(arbol.hijos.map((h) => h.puntos)))
  check('las formas cerradas del SVG llegan cerradas', arbol.hijos.every((h) => h.cerrado === 1), JSON.stringify(arbol.hijos.map((h) => h.cerrado)))
  check('el suavizado entra a 0 (los puntos ya describen la curva)', arbol.hijos.every((h) => h.suavizado === 0))

  await pagina.waitForTimeout(400)
  const entero = await pintados()
  check('se dibuja en el lienzo', entero > 200, String(entero))

  // El recorte audio-reactivo, sobre lo importado.
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    const hijo = s.layers[0].children[0]
    s.selectLayer(hijo.id)
    window.__store.getState().setShapeBase('trimEnd', 10)
  })
  await pagina.waitForTimeout(300)
  const recortado = await pintados()
  check('el recorte «Fin» funciona sobre el trazado importado', recortado < entero * 0.9, `${entero} → ${recortado}`)

  // Un fichero que no es SVG: avisa y no crea capas.
  const antes = await pagina.evaluate(() => window.__store.getState().layers.length)
  await pagina.setInputFiles('input[accept=".svg,image/svg+xml"]', {
    name: 'malo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('esto no es un svg'),
  })
  await pagina.waitForTimeout(500)
  const despues = await pagina.evaluate(() => window.__store.getState().layers.length)
  const aviso = await pagina.locator('.warn-hint').first().textContent().catch(() => '')
  check('un fichero que no es SVG avisa y no crea capas', despues === antes && /svg/i.test(aviso ?? ''), `${antes}→${despues} · ${aviso}`)

  // --- Por el botón normal de capas también entra como trazado --------------
  // Lo pidió Hugo el 2026-09-19: un SVG es `image/svg+xml`, así que por el
  // selector de imágenes entraba de una pieza, sin puntos ni recorte.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
  })
  await pagina.setInputFiles('input[accept="image/*,video/*,.svg,.psd,.ai,.pdf"]', {
    name: 'otro.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(SVG),
  })
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 10000 })
  const porElNormal = await pagina.evaluate(() => {
    const n = window.__store.getState().layers[0]
    const hijos = n.kind === 'group' ? n.children : [n]
    return { kind: n.kind, formas: hijos.map((c) => c.shape?.kind) }
  })
  check(
    'un SVG por el botón de capas entra como trazados, no como imagen',
    porElNormal.kind === 'group' && porElNormal.formas.every((f) => f === 'path'),
    JSON.stringify(porElNormal),
  )

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

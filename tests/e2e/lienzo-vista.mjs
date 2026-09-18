/**
 * Moverse por el lienzo: desplazar la vista y hacer zoom.
 *
 * Todo por gestos de verdad (teclado, ratón y rueda de Playwright), no llamando
 * al motor: lo que se prueba es que cada gesto llegue a la vista y NO a otra
 * cosa. Los fallos que se buscan dan una pantalla plausible:
 *
 *  - Espacio + arrastrar que, además de desplazar, mueve la capa seleccionada;
 *  - un toque de Espacio que no reproduce, o un Espacio mantenido que sí;
 *  - un zoom que acerca el centro en vez de lo que hay bajo el cursor;
 *  - un desplazamiento que deja la mesa perdida fuera del hueco;
 *  - y Espacio robado a un campo de texto.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/lienzo-vista.mjs 5199
 */

import { chromium } from 'playwright'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
const cerca = (a, b, tol = 1.5) => Math.abs(a - b) <= tol

/** Un tono de 3 s en WAV, para tener algo que reproducir. */
function escribirWav(ruta) {
  const RATE = 44100
  const n = RATE * 3
  const b = Buffer.alloc(44 + n * 4)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 4, 4)
  b.write('WAVE', 8)
  b.write('fmt ', 12)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(2, 22)
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 4, 28)
  b.writeUInt16LE(4, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 12000)
    b.writeInt16LE(v, 44 + i * 4)
    b.writeInt16LE(v, 44 + i * 4 + 2)
  }
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1600, height: 1000 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

/** Caja del lienzo y del hueco en pantalla, y el estado de la vista. */
const vista = () =>
  pagina.evaluate(() => {
    const e = window.__engine
    const c = e.app.canvas.getBoundingClientRect()
    const h = e.app.canvas.parentElement.getBoundingClientRect()
    return {
      lienzo: { x: c.left, y: c.top, w: c.width, h: c.height, right: c.right, bottom: c.bottom },
      hueco: { x: h.left, y: h.top, w: h.width, h: h.height, cx: h.left + h.width / 2, cy: h.top + h.height / 2, right: h.right, bottom: h.bottom },
      zoom: e.viewZoom,
      panX: e.viewPanX,
      panY: e.viewPanY,
      pct: e.zoomPercent(),
    }
  })

const estado = () =>
  pagina.evaluate(() => {
    const s = window.__store.getState()
    const t = s.layers[0]?.transform
    return { x: t?.x.base, y: t?.y.base, playing: s.isPlaying }
  })

const quitarFoco = () => pagina.evaluate(() => document.activeElement?.blur?.())

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  // --- Montaje: una imagen seleccionada y un audio cargado ----------------
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    const l = document.createElement('canvas')
    l.width = l.height = 128
    const c = l.getContext('2d')
    c.fillStyle = '#3a86ff'
    c.fillRect(0, 0, 128, 128)
    window.__store.setState({ format: { id: 't', label: 't', width: 1920, height: 1080 } })
    s().addLayer(l.toDataURL('image/png'), 'azul.png', 'image')
  })
  const dir = mkdtempSync(join(tmpdir(), 'lienzo-vista-'))
  const wav = join(dir, 'tono.wav')
  escribirWav(wav)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', wav)
  await pagina.waitForFunction(() => window.__store.getState().duration > 0, null, { timeout: 15000 })
  await pagina.waitForTimeout(500)
  await quitarFoco()

  const inicio = await vista()
  check('arranca con la mesa ajustada y centrada', inicio.zoom === 1 && inicio.panX === 0 && inicio.panY === 0)
  const { cx, cy } = inicio.hueco

  // --- 1· Espacio + arrastrar desplaza la vista y NO mueve la capa --------
  const capaAntes = await estado()
  const marcoAntes = await pagina.evaluate(() =>
    window.__engine.selectionQuads(window.__store.getState().selectedLayerIds)[0]?.points[0],
  )
  await pagina.mouse.move(cx, cy)
  await pagina.keyboard.down('Space')
  await pagina.mouse.down()
  await pagina.mouse.move(cx + 120, cy + 60, { steps: 6 })
  await pagina.mouse.up()
  await pagina.keyboard.up('Space')
  await pagina.waitForTimeout(150)
  const trasEspacio = await vista()
  const capaTras = await estado()
  check(
    'Espacio + arrastrar desplaza el lienzo lo mismo que el ratón',
    cerca(trasEspacio.lienzo.x - inicio.lienzo.x, 120) && cerca(trasEspacio.lienzo.y - inicio.lienzo.y, 60),
    JSON.stringify({ dx: trasEspacio.lienzo.x - inicio.lienzo.x, dy: trasEspacio.lienzo.y - inicio.lienzo.y }),
  )
  check('y no mueve la capa seleccionada', capaTras.x === capaAntes.x && capaTras.y === capaAntes.y)
  check('ni reproduce al soltar Espacio (hubo arrastre)', capaTras.playing === false)
  const marcoTras = await pagina.evaluate(() =>
    window.__engine.selectionQuads(window.__store.getState().selectedLayerIds)[0]?.points[0],
  )
  check(
    'el marco de selección se va con el lienzo',
    !!marcoAntes && cerca(marcoTras.x - marcoAntes.x, 120) && cerca(marcoTras.y - marcoAntes.y, 60),
    JSON.stringify({ marcoAntes, marcoTras }),
  )

  // --- 2· Botón central ---------------------------------------------------
  await pagina.mouse.move(cx, cy)
  await pagina.mouse.down({ button: 'middle' })
  await pagina.mouse.move(cx - 70, cy - 40, { steps: 5 })
  await pagina.mouse.up({ button: 'middle' })
  const trasCentral = await vista()
  check(
    'arrastrar con el botón central desplaza la vista',
    cerca(trasCentral.lienzo.x - trasEspacio.lienzo.x, -70) && cerca(trasCentral.lienzo.y - trasEspacio.lienzo.y, -40),
  )
  check('y tampoco mueve la capa', (await estado()).x === capaAntes.x)

  // --- 3· Rueda sin tecla (dos dedos) desplaza ---------------------------
  await pagina.mouse.move(cx, cy)
  await pagina.mouse.wheel(30, 100)
  await pagina.waitForTimeout(150)
  const trasRueda = await vista()
  check(
    'dos dedos / rueda desplazan la vista',
    cerca(trasRueda.lienzo.x - trasCentral.lienzo.x, -30) && cerca(trasRueda.lienzo.y - trasCentral.lienzo.y, -100),
  )
  check('sin tocar el zoom', trasRueda.zoom === trasCentral.zoom)

  // --- 4· Pellizco y ⌘ + rueda: zoom hacia el cursor ----------------------
  const cursor = { x: cx + 150, y: cy - 90 }
  const fraccion = (v) => ({
    x: (cursor.x - v.lienzo.x) / v.lienzo.w,
    y: (cursor.y - v.lienzo.y) / v.lienzo.h,
  })
  await pagina.mouse.move(cursor.x, cursor.y)
  const antesPellizco = await vista()
  await pagina.keyboard.down('Control')
  await pagina.mouse.wheel(0, -40)
  await pagina.keyboard.up('Control')
  await pagina.waitForTimeout(150)
  const trasPellizco = await vista()
  check('el pellizco acerca', trasPellizco.zoom > antesPellizco.zoom)
  check(
    'y lo que hay bajo el cursor se queda bajo el cursor',
    Math.abs(fraccion(trasPellizco).x - fraccion(antesPellizco).x) < 0.002 &&
      Math.abs(fraccion(trasPellizco).y - fraccion(antesPellizco).y) < 0.002,
    JSON.stringify({ antes: fraccion(antesPellizco), tras: fraccion(trasPellizco) }),
  )
  await pagina.keyboard.down('Meta')
  await pagina.mouse.wheel(0, 100)
  await pagina.keyboard.up('Meta')
  await pagina.waitForTimeout(150)
  const trasMeta = await vista()
  check('⌘ + rueda aleja, también hacia el cursor', trasMeta.zoom < trasPellizco.zoom && Math.abs(fraccion(trasMeta).x - fraccion(trasPellizco).x) < 0.002)
  check('una muesca de rueda no se dispara (tope por muesca)', trasPellizco.zoom / trasMeta.zoom < 1.7)

  // --- 5· Atajos ⌘+ ⌘− ⌘0 ⌘1 ----------------------------------------------
  await quitarFoco()
  const antesAtajos = await vista()
  await pagina.keyboard.press('Meta+Equal')
  const masZoom = await vista()
  check('⌘+ acerca', masZoom.zoom > antesAtajos.zoom)
  await pagina.keyboard.press('Meta+Minus')
  const menosZoom = await vista()
  check('⌘− aleja', menosZoom.zoom < masZoom.zoom)
  await pagina.keyboard.press('Meta+Digit1')
  check('⌘1 pone la mesa al 100 %', (await vista()).pct === 100)
  await pagina.keyboard.press('Meta+Digit0')
  const ajustada = await vista()
  check('⌘0 vuelve a ajustar y centrar', ajustada.zoom === 1 && ajustada.panX === 0 && ajustada.panY === 0)

  // --- 6· Píldora y doble clic --------------------------------------------
  const textoPildora = await pagina.locator('.zoom-pill').textContent()
  check('la píldora dice el zoom', textoPildora === `${ajustada.pct} %`, `${textoPildora} vs ${ajustada.pct} %`)
  await pagina.evaluate(() => window.__engine.zoomBy(2.5))
  await pagina.evaluate(() => window.__engine.panBy(90, -40))
  await pagina.waitForTimeout(150)
  const conZoom = await vista()
  const textoConZoom = await pagina.locator('.zoom-pill').textContent()
  check('y se actualiza al cambiar el zoom', textoConZoom === `${conZoom.pct} %`, textoConZoom)
  await pagina.locator('.zoom-pill').click()
  const trasPildora = await vista()
  check('clic en la píldora ajusta la mesa', trasPildora.zoom === 1 && trasPildora.panX === 0)
  // En VACÍO: sobre una capa, el doble clic es de la selección (entrar en un
  // grupo) y no toca la vista. Alejando queda margen fuera de la mesa.
  await pagina.evaluate(() => window.__engine.zoomBy(0.5))
  const alejada = await vista()
  await pagina.mouse.dblclick(alejada.hueco.x + 8, alejada.hueco.y + 8)
  const trasDoble = await vista()
  check('doble clic en vacío ajusta la mesa', trasDoble.zoom === 1 && trasDoble.panX === 0 && trasDoble.panY === 0)
  await pagina.evaluate(() => window.__engine.zoomBy(2))
  await pagina.mouse.dblclick(cx, cy)
  check('doble clic sobre la capa NO toca la vista', (await vista()).zoom !== 1)
  await pagina.evaluate(() => window.__engine.fitView())

  // --- 7· La mesa no se pierde fuera del hueco ---------------------------
  await pagina.evaluate(() => window.__engine.panBy(1e5, 1e5))
  const lejos = await vista()
  check(
    'un desplazamiento enorme deja a la vista al menos 64 px del lienzo',
    lejos.hueco.right - lejos.lienzo.x >= 63 && lejos.hueco.bottom - lejos.lienzo.y >= 63,
    JSON.stringify({ visibleX: lejos.hueco.right - lejos.lienzo.x, visibleY: lejos.hueco.bottom - lejos.lienzo.y }),
  )
  await pagina.evaluate(() => window.__engine.fitView())

  // --- 8· Arrastrar la selección sigue funcionando con zoom y desplazamiento
  await pagina.evaluate(() => {
    window.__engine.zoomBy(2)
    window.__engine.panBy(-150, 80)
  })
  await pagina.waitForTimeout(100)
  const antesArrastre = await vista()
  const capaAntesArrastre = await estado()
  await pagina.mouse.move(cx, cy)
  await pagina.mouse.down()
  await pagina.mouse.move(cx + 40, cy, { steps: 4 })
  await pagina.mouse.up()
  await pagina.waitForTimeout(100)
  check('sin Espacio, arrastrar mueve la capa', (await estado()).x !== capaAntesArrastre.x)
  const trasArrastre = await vista()
  check('y no la vista', trasArrastre.lienzo.x === antesArrastre.lienzo.x && trasArrastre.zoom === antesArrastre.zoom)
  await pagina.evaluate(() => window.__engine.fitView())

  // --- 9· Toque de Espacio: reproducir / pausar --------------------------
  await quitarFoco()
  await pagina.keyboard.press('Space')
  await pagina.waitForFunction(() => window.__store.getState().isPlaying, null, { timeout: 5000 }).catch(() => {})
  check('un toque de Espacio reproduce', (await estado()).playing === true)
  await pagina.keyboard.press('Space')
  await pagina.waitForTimeout(200)
  check('otro toque pausa', (await estado()).playing === false)

  await pagina.keyboard.down('Space')
  await pagina.waitForTimeout(700)
  await pagina.keyboard.up('Space')
  await pagina.waitForTimeout(200)
  check('Espacio mantenido medio segundo sin arrastrar NO reproduce', (await estado()).playing === false)
  check('y al soltarlo el cursor deja de ser la mano', !(await pagina.locator('.pixi-host').getAttribute('class')).includes('panear'))

  // --- 10· Espacio dentro de un campo de texto es un espacio -------------
  const campo = pagina.locator('.project-name')
  await campo.click()
  const valorAntes = await campo.inputValue()
  const vistaAntesCampo = await vista()
  await pagina.keyboard.press('Space')
  await pagina.waitForTimeout(200)
  check('en un campo, Espacio escribe un espacio', (await campo.inputValue()) === `${valorAntes} `)
  check('y ni reproduce ni pone la mano', (await estado()).playing === false && !(await pagina.locator('.pixi-host').getAttribute('class')).includes('panear'))
  check('ni toca la vista', (await vista()).panX === vistaAntesCampo.panX)
  await pagina.keyboard.press('Backspace')

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

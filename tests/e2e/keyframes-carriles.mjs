/**
 * Carriles de la animación (2026-09-19, lo que faltaba del punto 9).
 *
 * Una fila por mando animado, con sus keyframes. Lo que se busca:
 *
 *  - que salga una fila por cada mando animado, con su nombre;
 *  - que arrastrar un rombo mueva SOLO el keyframe de ese mando (en la línea
 *    de tiempo del transporte, donde los rombos van juntos, no se puede);
 *  - que se pegue al pulso y que ⌘ duplique en vez de mover;
 *  - que un clic sin arrastrar lleve la cabeza a ese keyframe.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/keyframes-carriles.mjs 5199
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

function escribirWav(ruta, segundos) {
  const RATE = 22050
  const n = RATE * segundos
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVE', 8)
  b.write('fmt ', 12)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1600, height: 1000 } })
const erroresConsola = []
pagina.on('console', (m) => m.type() === 'error' && erroresConsola.push(m.text()))

const mandos = () =>
  pagina.evaluate(() => {
    const n = window.__store.getState().layers[0]
    return {
      escala: n.transform.scale.keys?.map((k) => k.t) ?? null,
      brillo: n.effects[0]?.params.brightness.keys?.map((k) => k.t) ?? null,
    }
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const dir = mkdtempSync(join(tmpdir(), 'carriles-'))
  escribirWav(join(dir, 'silencio.wav'), 8)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'silencio.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 7, null, { timeout: 15000 })

  // Una capa con DOS mandos animados: escala y brillo, con keyframes en 2 y 4.
  await pagina.evaluate(async () => {
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    st.setState({ tempo: { bpm: 120, offset: 0, beatsPerBar: 4, detected: false } })
    const capa = s().addShape('rect')
    s().selectLayer(capa)
    s().addEffect('brightness')
    const fx = s().layers[0].effects[0].id
    window.__audio.seek(2)
    await new Promise((r) => setTimeout(r, 120))
    s().toggleTransformKey('scale')
    s().toggleParamKey(fx, 'brightness')
    window.__audio.seek(4)
    await new Promise((r) => setTimeout(r, 120))
    s().toggleTransformKey('scale')
    s().toggleParamKey(fx, 'brightness')
    await new Promise((r) => setTimeout(r, 200))
  })

  const filas = pagina.locator('.keyframe-lanes .lane')
  check('sale una fila por mando animado', (await filas.count()) === 2, String(await filas.count()))
  const etiquetas = await pagina.locator('.lane-label').allTextContents()
  check('con su nombre', etiquetas.some((t) => /Escala/.test(t)) && etiquetas.some((t) => /Brillo/.test(t)), etiquetas.join(' | '))

  // --- Arrastrar el de «Brillo» en el segundo 4 hasta ~5,4 (se pega a 5,5) -------
  const brillo = filas.filter({ hasText: 'Brillo' }).locator('.lane-track')
  const caja = await brillo.boundingBox()
  const dur = await pagina.evaluate(() => window.__store.getState().duration)
  const x = (t) => caja.x + (t / dur) * caja.width
  const y = caja.y + caja.height / 2
  await pagina.mouse.move(x(4), y)
  await pagina.mouse.down()
  await pagina.mouse.move(x(5.4), y, { steps: 5 })
  await pagina.mouse.up()
  let m = await mandos()
  check('arrastrar mueve el keyframe de ESE mando, pegado al pulso', Math.abs(m.brillo[1] - 5.5) < 0.001, JSON.stringify(m.brillo))
  check('y no toca el del otro mando', Math.abs(m.escala[1] - 4) < 0.001, JSON.stringify(m.escala))

  // --- ⌘ duplica -----------------------------------------------------------------
  await pagina.keyboard.down('Meta')
  await pagina.mouse.move(x(5.5), y)
  await pagina.mouse.down()
  await pagina.mouse.move(x(7), y, { steps: 5 })
  await pagina.mouse.up()
  await pagina.keyboard.up('Meta')
  m = await mandos()
  check('⌘ al arrastrar duplica en vez de mover', m.brillo.length === 3 && Math.abs(m.brillo[2] - 7) < 0.001, JSON.stringify(m.brillo))

  await pagina.evaluate(() => window.__store.getState().undo())
  check('deshacer quita la copia de una vez', (await mandos()).brillo.length === 2)

  // --- Clic sin arrastrar lleva la cabeza -----------------------------------------
  await pagina.evaluate(() => window.__audio.seek(0.5))
  await pagina.waitForTimeout(120)
  await pagina.mouse.click(x(2), y)
  await pagina.waitForTimeout(150)
  const cabeza = await pagina.evaluate(() => window.__audio.currentTime)
  check('un clic lleva la cabeza a ese keyframe', Math.abs(cabeza - 2) < 0.05, cabeza.toFixed(3))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

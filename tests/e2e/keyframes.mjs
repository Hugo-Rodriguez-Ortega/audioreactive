/**
 * Keyframes (2026-09-19, punto 9 del plan).
 *
 * Un «Brillo» sobre una capa gris, animado con keyframes: el brillo medio de
 * la imagen EXPORTADA en cada instante dice qué valor tomó. Lo que se busca:
 *
 *  - que el valor interpole entre keyframes y se quede en los extremos;
 *  - que mover un mando animado grabe un keyframe (auto-key) y no pise la base;
 *  - que el rombo del panel ponga y quite, y ‹ › salten;
 *  - que arrastrar en el lienzo una capa con X animada grabe ahí un keyframe;
 *  - que deshacer lo deshaga.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/keyframes.mjs 5199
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

const brilloEn = (t) =>
  pagina.evaluate(async (t) => {
    const engine = window.__engine
    window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
    engine.beginOffline(1, t)
    try {
      engine.renderFrame(1 / 30, t)
      const g = document.createElement('canvas')
      g.width = g.height = 1
      const gx = g.getContext('2d')
      gx.drawImage(engine.app.canvas, 0, 0, 1, 1)
      const [r, gg, b] = gx.getImageData(0, 0, 1, 1).data
      return (r + gg + b) / 3
    } finally {
      engine.endOffline()
      window.__audio.setFrozenSpectrum(null)
    }
  }, t)

const cabeza = async (t) => {
  await pagina.evaluate((t) => window.__audio.seek(t), t)
  await pagina.waitForTimeout(120)
}
const claves = (fx) =>
  pagina.evaluate((fx) => {
    const e = window.__store.getState().layers[0].effects.find((x) => x.id === fx)
    return e.params.brightness.keys ?? null
  }, fx)

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const dir = mkdtempSync(join(tmpdir(), 'keyframes-'))
  escribirWav(join(dir, 'silencio.wav'), 8)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'silencio.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 7, null, { timeout: 15000 })

  const { capa, fx } = await pagina.evaluate(async () => {
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    st.setState({ format: { id: 't', label: 't', width: 160, height: 160 }, canvasColor: '#000000' })
    const l = document.createElement('canvas')
    l.width = l.height = 160
    const c = l.getContext('2d')
    c.fillStyle = 'rgb(80,80,80)'
    c.fillRect(0, 0, 160, 160)
    const capa = s().addLayer(l.toDataURL('image/png'), 'gris.png', 'image')
    s().selectLayer(capa)
    s().addEffect('brightness')
    await new Promise((r) => setTimeout(r, 600))
    return { capa, fx: s().layers[0].effects[0].id }
  })

  const fijo = await brilloEn(2)

  // --- Dos keyframes: brillo 1 en el segundo 1, brillo 2 en el 3 ----------------
  await cabeza(1)
  await pagina.evaluate((fx) => window.__store.getState().toggleParamKey(fx, 'brightness'), fx)
  await cabeza(3)
  await pagina.evaluate((fx) => window.__store.getState().setParamBase(fx, 'brightness', 2), fx)
  const k = await claves(fx)
  check('mover un mando animado graba un keyframe ahí (auto-key)', k?.length === 2 && Math.abs(k[1].t - 3) < 0.05 && k[1].v === 2, JSON.stringify(k))
  const base = await pagina.evaluate(() => window.__store.getState().layers[0].effects[0].params.brightness.base)
  check('y no pisa la base', base === 1, String(base))

  const b0 = await brilloEn(0.5)
  const b2 = await brilloEn(2)
  const b5 = await brilloEn(5)
  check('antes del primero, el valor del primero', Math.abs(b0 - fijo) < 2, `${b0.toFixed(1)} vs ${fijo.toFixed(1)}`)
  check('en medio interpola', b2 > b0 + 10 && b2 < b5 - 10, `${b0.toFixed(0)} · ${b2.toFixed(0)} · ${b5.toFixed(0)}`)
  check('después del último, el valor del último', Math.abs(b5 - Math.min(255, fijo * 2)) < 6, `${b5.toFixed(1)}`)
  check('el mismo instante da siempre lo mismo', Math.abs((await brilloEn(2)) - b2) < 0.5)

  // --- El rombo del panel -----------------------------------------------------
  await cabeza(5)
  const rombo = pagina.locator('.effect-card').first().locator('.key-btn:not(.nav)').first()
  await rombo.click()
  check('el rombo pone un keyframe en la cabeza', (await claves(fx))?.length === 3)
  await pagina.waitForTimeout(150)
  check('y pasa a ◆ (hay keyframe aquí)', (await rombo.textContent()) === '◆')
  await pagina.locator('.effect-card').first().getByRole('button', { name: 'Keyframe anterior' }).click()
  await pagina.waitForTimeout(150)
  const t = await pagina.evaluate(() => window.__audio.currentTime)
  check('‹ salta al keyframe anterior', Math.abs(t - 3) < 0.05, t.toFixed(3))
  await rombo.click()
  check('el rombo sobre un keyframe lo quita', (await claves(fx))?.length === 2)
  await pagina.evaluate(() => window.__store.getState().undo())
  check('deshacer lo devuelve', (await claves(fx))?.length === 3)

  // --- La curva del keyframe --------------------------------------------------
  await cabeza(1)
  await pagina.locator('.effect-card').first().locator('select.key-ease').selectOption('hold')
  const curva = (await claves(fx))?.[0]?.ease
  check('el selector cambia la curva del keyframe de aquí', curva === 'hold', String(curva))
  const bHold = await brilloEn(2)
  check('con «se queda», hasta el siguiente vale lo del primero', Math.abs(bHold - fijo) < 2, `${bHold.toFixed(1)} vs ${fijo.toFixed(1)}`)

  // --- Arrastrar una capa con X animada graba un keyframe ------------------------
  await cabeza(1)
  await pagina.evaluate(() => window.__store.getState().toggleTransformKey('x'))
  await cabeza(2)
  await pagina.evaluate((capa) => window.__store.getState().moveNodes([{ id: capa, dx: 10, dy: 0 }]), capa)
  const x = await pagina.evaluate(() => window.__store.getState().layers[0].transform.x)
  check(
    'arrastrar con X animada graba un keyframe en la cabeza y deja el otro',
    x.keys?.length === 2 && x.keys[0].v === 0 && Math.abs(x.keys[1].v - 10) < 1e-9,
    JSON.stringify(x.keys),
  )

  // --- La línea de tiempo enseña los keyframes de la capa -------------------------
  check('la línea de tiempo dibuja los keyframes de la capa', (await pagina.locator('.track-key').count()) >= 3)

  // --- Arrastrar un rombo en la línea de tiempo ------------------------------------
  // La capa tiene keyframes en 1, 3 y 5 (Brillo) y en 1 y 2 (X). Se arrastra el
  // de 3 hasta cerca de 4: se pega al pulso (120 BPM por defecto → 4,0).
  await pagina.evaluate(() => window.__store.setState({ tempo: { bpm: 120, offset: 0, beatsPerBar: 4, detected: false } }))
  await pagina.waitForTimeout(150)
  const pista = await pagina.locator('.track').boundingBox()
  const dur = await pagina.evaluate(() => window.__store.getState().duration)
  const xDe = (seg) => pista.x + (seg / dur) * pista.width
  const yRombo = pista.y + 6
  await pagina.mouse.move(xDe(3), yRombo)
  await pagina.mouse.down()
  await pagina.mouse.move(xDe(3.93), yRombo, { steps: 5 })
  await pagina.mouse.up()
  const tras = (await claves(fx))?.map((x) => x.t)
  check('arrastrar un rombo mueve el keyframe, pegado al pulso', tras?.length === 3 && Math.abs(tras[1] - 4) < 0.001, JSON.stringify(tras))
  await pagina.evaluate(() => window.__store.getState().undo())
  const deshecho = (await claves(fx))?.map((x) => x.t)
  check('deshacer devuelve el arrastre entero de una vez', Math.abs(deshecho[1] - 3) < 0.05, JSON.stringify(deshecho))

  // Un clic quieto en un rombo lleva la cabeza a él.
  await cabeza(0.2)
  await pagina.mouse.click(xDe(5), yRombo)
  await pagina.waitForTimeout(150)
  const cab = await pagina.evaluate(() => window.__audio.currentTime)
  check('un clic en un rombo lleva la cabeza a ese keyframe', Math.abs(cab - 5) < 0.05, cab.toFixed(3))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

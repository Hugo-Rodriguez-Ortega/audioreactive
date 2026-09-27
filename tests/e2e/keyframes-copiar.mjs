/**
 * Copiar y pegar animación (2026-09-27).
 *
 *  - Capa entera: el icono de copiar de «Animación» se lleva toda la animación;
 *    en otra capa aparece «Pegar la animación de…», que la pega en UNA entrada
 *    del historial y avisa de lo que no tiene sitio.
 *  - Un mando: copiar la escala y pegarla en el brillo de un efecto la
 *    REESCALA al rango del brillo (se copia la forma, no los números).
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/keyframes-copiar.mjs 5199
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
pagina.on('console', (m) => m.type() === 'error' && console.error('   [navegador]', m.text()))

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const dir = mkdtempSync(join(tmpdir(), 'copiar-anim-'))
  escribirWav(join(dir, 'silencio.wav'), 8)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'silencio.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 7, null, { timeout: 15000 })

  // A: escala animada de 1 a 3 (en 2 s y 4 s). B: sin animar, con un Brillo.
  const ids = await pagina.evaluate(async () => {
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    const a = s().addShape('rect')
    s().selectLayer(a)
    s().addEffect('pixelate')
    window.__audio.seek(2)
    await new Promise((r) => setTimeout(r, 120))
    s().toggleTransformKey('scale')
    // Pixelar animado too: B has no Pixelar, so pasting must warn about it.
    s().toggleParamKey(s().layers.find((l) => l.id === a).effects[0].id, 'size')
    window.__audio.seek(4)
    await new Promise((r) => setTimeout(r, 120))
    s().toggleTransformKey('scale')
    // The second key at 3: edit its value in place.
    const n = s().layers.find((l) => l.id === a)
    const keys = n.transform.scale.keys.map((k, i) => ({ ...k, v: i === 0 ? 1 : 3 }))
    s().setParamKeys({ kind: 'tr', channel: 'scale' }, keys)
    const b = s().addShape('ellipse')
    s().selectLayer(b)
    s().addEffect('brightness')
    s().selectLayer(a)
    await new Promise((r) => setTimeout(r, 200))
    return { a, b }
  })

  const nodo = (id) =>
    pagina.evaluate((i) => {
      const find = (list) => {
        for (const n of list) {
          if (n.id === i) return n
          if (n.children) {
            const r = find(n.children)
            if (r) return r
          }
        }
        return null
      }
      return find(window.__store.getState().layers)
    }, id)

  // --- 1· Capa entera ------------------------------------------------------------
  await pagina.locator('.keyframe-lanes [aria-label="Copiar toda la animación"]').click()
  await pagina.evaluate((b) => window.__store.getState().selectLayer(b), ids.b)
  const pegar = pagina.getByRole('button', { name: /Pegar la animación de/ })
  await pegar.waitFor({ timeout: 5000 })
  check('en otra capa aparece «Pegar la animación de…»', await pegar.isVisible())
  const pasadoAntes = await pagina.evaluate(() => window.__store.getState().past.length)
  await pegar.click()
  const b1 = await nodo(ids.b)
  check(
    'la escala llega con los mismos instantes y valores',
    JSON.stringify(b1.transform.scale.keys?.map((k) => [k.t, k.v])) === JSON.stringify([[2, 1], [4, 3]]),
    JSON.stringify(b1.transform.scale.keys),
  )
  check(
    'y avisa de lo que no tiene sitio (el Pixelar de A)',
    await pagina.locator('text=/Sin sitio en esta capa/').isVisible(),
  )
  const pasadoDespues = await pagina.evaluate(() => window.__store.getState().past.length)
  check('pegar es UNA entrada del historial', pasadoDespues - pasadoAntes === 1, `${pasadoDespues - pasadoAntes}`)
  await pagina.evaluate(() => window.__store.getState().undo())
  check('y un ⌘Z la quita entera', !(await nodo(ids.b)).transform.scale.keys?.length)

  // --- 2· Un mando, reescalado --------------------------------------------------
  // Copy A's scale from its ◇ row, paste into B's Brillo.
  await pagina.evaluate((a) => window.__store.getState().selectLayer(a), ids.a)
  await pagina.waitForTimeout(200)
  // The placement section (`.node-transform`): open it if folded, then its
  // scale row's copy button — the only animated control in it.
  const colocacion = pagina.locator('.node-transform').filter({ hasText: 'Colocación' })
  const copiarUno = colocacion.locator('[aria-label="Copiar animación"]').first()
  if ((await copiarUno.count()) === 0) await colocacion.locator('.effect-name-btn').first().click()
  await copiarUno.waitFor({ timeout: 5000 })
  await copiarUno.click()

  await pagina.evaluate((b) => window.__store.getState().selectLayer(b), ids.b)
  await pagina.waitForTimeout(200)
  const tarjeta = pagina.locator('.effect-card').filter({ hasText: 'Brillo' }).first()
  if ((await tarjeta.locator('[aria-label="Pegar animación"]').count()) === 0) {
    await tarjeta.locator('.effect-name-btn').click()
  }
  await tarjeta.locator('[aria-label="Pegar animación"]').first().click()
  const b2 = await nodo(ids.b)
  const brillo = b2.effects.find((e) => e.type === 'brightness').params.brightness.keys
  check('el brillo recibe dos keyframes en los mismos instantes', brillo?.map((k) => k.t).join() === '2,4', JSON.stringify(brillo))
  check(
    'reescalados: no son los números de la escala (1 y 3) sino la misma forma en su rango',
    brillo && brillo[0].v < brillo[1].v && !(brillo[0].v === 1 && brillo[1].v === 3),
    JSON.stringify(brillo),
  )
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\n${fallos.length} fallo(s)`)
  process.exit(1)
}
console.log('\nkeyframes-copiar: todo bien')

/**
 * Randomizer por efecto (2026-09-18).
 *
 * Se mide la IMAGEN que sale del camino del export (`beginOffline` +
 * `renderFrame` en un instante de canción exacto), con un «Brillo» sobre una
 * capa gris: el brillo medio dice qué valor sorteó el randomizer. Los fallos
 * que se buscan:
 *
 *  - un azar que cambia DENTRO del compás, o que no cambia al pasar de compás;
 *  - un azar que no se repite al volver al mismo instante (el export no
 *    coincidiría con la vista previa);
 *  - un randomizer apagado que sigue moviendo algo;
 *  - que el documento no lo guarde o que deshacer no lo quite.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/randomizer.mjs 5199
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
const pagina = await navegador.newPage({ viewport: { width: 1200, height: 800 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

/** Brillo medio (0..255) del fotograma que exportaría en `songTime`. */
const brilloEn = (songTime) =>
  pagina.evaluate(async (songTime) => {
    const engine = window.__engine
    window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
    engine.beginOffline(1, songTime)
    try {
      engine.renderFrame(1 / 30, songTime)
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
  }, songTime)

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  // --- Montaje: una capa gris a sangre con un «Brillo» ------------------------
  const fx = await pagina.evaluate(async () => {
    const store = window.__store
    const s = () => store.getState()
    store.setState({
      format: { id: 't', label: 't', width: 160, height: 160 },
      canvasColor: '#000000',
      tempo: { bpm: 120, offset: 0, beatsPerBar: 4, detected: false },
      loopEnabled: false,
      loopStart: 0,
      loopEnd: null,
    })
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    const l = document.createElement('canvas')
    l.width = l.height = 160
    const c = l.getContext('2d')
    c.fillStyle = 'rgb(100,100,100)'
    c.fillRect(0, 0, 160, 160)
    const capa = s().addLayer(l.toDataURL('image/png'), 'gris.png', 'image')
    s().selectLayer(capa)
    s().addEffect('brightness')
    await new Promise((r) => setTimeout(r, 600))
    return s().layers[0].effects[0].id
  })

  const base = await brilloEn(0.5)
  check('la capa gris se ve', base > 60 && base < 140, base.toFixed(1))

  // --- Encendido: 1 compás (2 s a 120 BPM), 50 % ------------------------------
  await pagina.evaluate((id) => {
    window.__store.getState().setEffectRandom(id, { division: 1, amount: 50, smooth: false })
  }, fx)
  await pagina.waitForTimeout(200)

  const b05 = await brilloEn(0.5)
  const b15 = await brilloEn(1.5)
  check('dentro del mismo compás no cambia', Math.abs(b05 - b15) < 1, `${b05.toFixed(1)} / ${b15.toFixed(1)}`)

  const porCompas = []
  for (let i = 0; i < 6; i++) porCompas.push(await brilloEn(i * 2 + 0.5))
  const distintos = new Set(porCompas.map((v) => Math.round(v / 3))).size
  check('al pasar de compás sortea otro valor', distintos >= 4, porCompas.map((v) => v.toFixed(0)).join(' · '))
  check('y se aparta del valor sin azar', porCompas.some((v) => Math.abs(v - base) > 8))

  const otraVez = await brilloEn(6.5)
  check('volver al mismo instante da lo mismo (export = vista previa)', Math.abs(otraVez - porCompas[3]) < 1)

  // --- Guardado, deshacer y apagado --------------------------------------------
  const guardado = await pagina.evaluate(() => window.__store.getState().layers[0].effects[0].random)
  check('el documento lo guarda', guardado?.amount === 50 && guardado?.division === 1, JSON.stringify(guardado))

  await pagina.evaluate((id) => window.__store.getState().setEffectRandom(id, null), fx)
  await pagina.waitForTimeout(200)
  const apagado = []
  for (const t of [0.5, 2.5, 4.5]) apagado.push(await brilloEn(t))
  check('apagado no mueve nada', apagado.every((v) => Math.abs(v - base) < 1), apagado.map((v) => v.toFixed(1)).join(' · '))

  await pagina.evaluate(() => window.__store.getState().undo())
  const deshecho = await pagina.evaluate(() => window.__store.getState().layers[0].effects[0].random)
  check('deshacer lo vuelve a encender', deshecho !== null)

  // --- El panel ------------------------------------------------------------------
  await pagina.evaluate(() => window.__store.getState().selectLayer(window.__store.getState().layers[0].id))
  const bloque = pagina.locator('.random-block')
  if ((await bloque.count()) === 0) await pagina.locator('.effect-name-btn').first().click()
  check('la tarjeta del efecto trae el bloque del randomizer', (await pagina.locator('.random-block').count()) > 0)

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

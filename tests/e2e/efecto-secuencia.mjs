/**
 * «Secuencia»: un grupo enseña UNA de sus capas cada vez, y cambia cuando el
 * disparo cruza 0,5 hacia arriba.
 *
 * El disparo lleva keyframes (sin audio): sube y baja cada segundo, así que los
 * cambios caen en 0,5, 2,5 y 4,5 s. Se comprueba que la capa visible es la que
 * toca en cada instante, que la vista previa (scrub) y el render offline dan lo
 * mismo, y que «cambia cada 2» y «aleatorio» funcionan.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/efecto-secuencia.mjs 5199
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
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

/** Un hijo que no toca cuelga de un contenedor suelto: solo el elegido llega a la mesa. */
/** Which children are drawn at song time `t`, read from a frame rendered offline. */
const visiblesOffline = (t) =>
  pagina.evaluate(
    async ({ t }) => {
      const engine = window.__engine
      // As the exporter does: the change lists must be ready before the first frame.
      await engine.timeMapsReady()
      const ids = window.__store.getState().layers[0].children.map((c) => c.id)
      engine.beginOffline(1, t)
      try {
        engine.renderFrame(1 / 30, t)
        return ids.map((id) => !!engine.views.get(id)?.surface?.parent?.parent)
      } finally {
        engine.endOffline()
      }
    },
    { t },
  )

/** Which children are drawn in the live preview, after scrubbing to `t`. */
const visiblesVista = async (t) => {
  await pagina.evaluate((t) => window.__audio.seek(t), t)
  await pagina.evaluate(() => window.__engine.timeMapsReady())
  await pagina.waitForTimeout(150)
  return pagina.evaluate(() => {
    const ids = window.__store.getState().layers[0].children.map((c) => c.id)
    return ids.map((id) => !!window.__engine.views.get(id)?.surface?.parent?.parent)
  })
}

const indice = (marcas) => marcas.findIndex(Boolean)

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const dir = mkdtempSync(join(tmpdir(), 'secuencia-'))
  escribirWav(join(dir, 'silencio.wav'), 8)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'silencio.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 7, null, { timeout: 15000 })

  const fxId = await pagina.evaluate(async () => {
    const st = window.__store
    const s = () => st.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    st.setState({ format: { id: 't', label: 't', width: 160, height: 160 }, canvasColor: '#000000' })
    const ids = []
    for (const color of ['#e11', '#1e3', '#24e']) {
      const c = document.createElement('canvas')
      c.width = c.height = 40
      c.getContext('2d').fillStyle = color
      c.getContext('2d').fillRect(0, 0, 40, 40)
      ids.push(s().addLayer(c.toDataURL('image/png'), `${color}.png`, 'image'))
    }
    st.setState({ selectedLayerIds: ids })
    s().groupSelected()
    const grupo = s().layers.find((n) => n.kind === 'group')
    s().selectLayer(grupo.id)
    s().addEffect('sequence')
    const fx = s().layers.find((n) => n.kind === 'group').effects[0]
    const keys = [0, 1, 0, 1, 0, 1].map((v, i) => ({ t: i, v, ease: 'linear' }))
    s().setParamKeys({ kind: 'fx', id: fx.id, key: 'trigger' }, keys)
    return fx.id
  })

  const efecto = () =>
    pagina.evaluate(
      (id) => window.__store.getState().layers.find((n) => n.kind === 'group').effects.find((e) => e.id === id),
      fxId,
    )

  // Only the child that is due is drawn: changes at 0,5 / 2,5 / 4,5 s.
  const esperados = [
    [0.2, 0],
    [1.0, 1],
    [3.0, 2],
    [5.0, 0],
  ]
  for (const [t, idx] of esperados) {
    const marcas = await visiblesOffline(t)
    check(`render offline a ${t} s muestra el hijo ${idx}`, indice(marcas) === idx && marcas.filter(Boolean).length === 1, JSON.stringify(marcas))
  }

  // Scrub preview agrees with the offline render at the same instants.
  for (const [t] of esperados) {
    const off = await visiblesOffline(t)
    const vista = await visiblesVista(t)
    check(`vista previa = render offline a ${t} s`, JSON.stringify(off) === JSON.stringify(vista), `${JSON.stringify(vista)} vs ${JSON.stringify(off)}`)
  }

  // «Cambia cada 2»: the count halves; at 1 s there is one change, at 3 s two.
  await pagina.evaluate((id) => {
    const s = window.__store.getState()
    s.setParamBase(id, 'every', 2)
  }, fxId)
  await pagina.waitForTimeout(100)
  const cada2 = [await visiblesOffline(1.0), await visiblesOffline(3.0)].map(indice)
  check('cambia cada 2: a 1 s sigue el hijo 0, a 3 s pasa al 1', cada2[0] === 0 && cada2[1] === 1, JSON.stringify(cada2))

  // Aleatorio: over the first three changes every child shows once.
  await pagina.evaluate((id) => window.__store.getState().setParamBase(id, 'every', 1), fxId)
  await pagina.evaluate((id) => window.__store.getState().setParamBase(id, 'order', 1), fxId)
  await pagina.waitForTimeout(100)
  const aleatorio = []
  for (const t of [0.2, 1.0, 3.0]) aleatorio.push(indice(await visiblesOffline(t)))
  check('aleatorio: tres cambios muestran tres hijos distintos', new Set(aleatorio).size === 3, JSON.stringify(aleatorio))

  // Presets: the trigger is born in hit mode on the kick.
  const e = await efecto()
  const disparo = e.params.trigger
  check('el disparo nace en modo Golpe sobre graves', disparo.mod.shape.mode === 'trigger' && disparo.mod.band.high === 150, JSON.stringify(disparo.mod))
} catch (error) {
  console.error(error)
  fallos.push('excepción')
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\n${fallos.length} fallo(s)`)
  process.exit(1)
}
console.log('\nSecuencia: todo bien')

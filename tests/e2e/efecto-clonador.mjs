/**
 * «Clonador»: las capas del grupo repetidas en rejilla, círculo o línea, y el
 * bombo que las recorre como una ola por el retraso de cada copia.
 *
 * La ola lee el pasado de los mandos: se comprueba que saltar, reproducir y
 * exportar (también a escala 2) la encuentran en el mismo sitio.
 *
 *   node tests/e2e/efecto-clonador.mjs [puerto] [--capturas=carpeta]
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const capturas = process.argv.find((a) => a.startsWith('--capturas='))?.slice(11)
const fallos = []
const check = (nombre, ok, detalle = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${nombre}${ok ? '' : ` — ${detalle}`}`)
  if (!ok) fallos.push(nombre)
}

/** Un bombo por segundo, desde el segundo 1 hasta el 7. */
function wav() {
  const rate = 22050
  const n = rate * 8
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) {
    const t = i / rate
    const v = t >= 1 ? Math.sin(2 * Math.PI * 60 * (t % 1)) * Math.exp(-(t % 1) * 14) : 0
    b.writeInt16LE(Math.round(v * 26000), 44 + i * 2)
  }
  return b
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
const errores = []
pagina.on('pageerror', (e) => errores.push(e.message))

const copias = () =>
  pagina.evaluate(() => {
    const g = window.__store.getState().layers.find((n) => n.kind === 'group')
    return (window.__engine.views.get(g.id)?.swarm?.sprites ?? [])
      .filter((s) => s.visible)
      .map((s) => [s.x, s.y, s.scale.x, s.rotation, s.tint].map((v) => Math.round(v * 1000) / 1000))
  })
const exportado = async (t, escala = 1) => {
  await pagina.evaluate(async ([t, escala]) => {
    await window.__engine.timeMapsReady()
    window.__engine.beginOffline(escala, t)
    window.__engine.renderFrame(1 / 30, t)
  }, [t, escala])
  const c = await copias()
  await pagina.evaluate(() => window.__engine.endOffline())
  return c
}
const scrub = async (t) => {
  await pagina.evaluate((t) => window.__audio.seek(t), t)
  await pagina.evaluate(() => window.__engine.timeMapsReady())
  await pagina.waitForTimeout(400)
  return { t: await pagina.evaluate(() => window.__engine.currentSongTime), c: await copias() }
}
const mando = (key, v) =>
  pagina.evaluate(([key, v]) => {
    const s = window.__store.getState()
    s.setParamBase(s.layers.find((n) => n.kind === 'group').effects[0].id, key, v)
  }, [key, v])
const iguales = (a, b) => a.length > 0 && JSON.stringify(a) === JSON.stringify(b)
const tamaños = (l) => l.map((c) => c[2])

try {
  await pagina.goto(`http://localhost:${puerto}/`, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', { name: 'bombo.wav', mimeType: 'audio/wav', buffer: wav() })
  await pagina.waitForFunction(() => window.__store.getState().duration > 7, null, { timeout: 15000 })
  const estrella = await pagina.evaluate(() => {
    const st = window.__store
    st.getState().layers.slice().forEach((n) => st.getState().removeNode(n.id))
    st.setState({ format: { id: 't', label: 't', width: 700, height: 700 }, canvasColor: '#101018' })
    const l = document.createElement('canvas')
    l.width = l.height = 700
    const x = l.getContext('2d')
    x.fillStyle = '#fff'
    x.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 150 : 340
      const a = (i * Math.PI) / 5
      x.lineTo(350 + r * Math.sin(a), 350 - r * Math.cos(a))
    }
    x.fill()
    return l.toDataURL('image/png').split(',')[1]
  })
  await pagina.setInputFiles('input[accept^="image/*,video/*"]', [
    { name: 'estrella.png', mimeType: 'image/png', buffer: Buffer.from(estrella, 'base64') },
  ])
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1)
  await pagina.evaluate(() => {
    const st = window.__store
    st.setState({ selectedLayerIds: st.getState().layers.map((n) => n.id) })
    st.getState().groupSelected()
  })
  const seccion = pagina.locator('.group-effect')
  await seccion.getByRole('button', { name: /Emisor de partículas/ }).click()
  await seccion.getByRole('button', { name: /Clonador/ }).click()
  const tipos = await pagina.evaluate(() => window.__store.getState().layers[0].effects.map((e) => e.type).join())
  check('«Cambiar por» sustituye el efecto que había', tipos === 'cloner', tipos)
  await mando('mix', 100)
  await pagina.waitForTimeout(400)

  // --- La ola -------------------------------------------------------------
  await mando('layout', 2)
  await mando('count', 12)
  await pagina.waitForTimeout(300)
  const quieto = tamaños(await exportado(0.8))
  check('sin sonido todas las copias son iguales', new Set(quieto).size === 1, quieto.join())
  const pronto = tamaños(await exportado(2.12))
  const luego = tamaños(await exportado(2.36))
  const cresta = (l) => l.indexOf(Math.max(...l))
  check('el bombo agranda las copias', Math.max(...pronto) > quieto[0] * 1.5, pronto.join())
  check('y las recorre una detrás de otra', cresta(luego) > cresta(pronto) + 3, `${cresta(pronto)} → ${cresta(luego)}`)

  // --- El instante manda --------------------------------------------------
  const s = await scrub(2.3)
  check('scrub = export', iguales(s.c, await exportado(s.t)))
  check('a escala 2, lo mismo', iguales(s.c, await exportado(s.t, 2)))
  await pagina.evaluate(() => window.__audio.seek(3))
  await pagina.evaluate(() => window.__audio.play())
  await pagina.waitForTimeout(1200)
  const vivo = await pagina.evaluate(() => {
    const g = window.__store.getState().layers[0]
    const c = window.__engine.views.get(g.id).swarm.sprites.filter((x) => x.visible)
      .map((x) => [x.x, x.y, x.scale.x, x.rotation, x.tint].map((v) => Math.round(v * 1000) / 1000))
    const r = { t: window.__engine.currentSongTime, c }
    window.__audio.pause()
    return r
  })
  check('la reproducción ha avanzado', vivo.t > 3.3, `${vivo.t}`)
  check('reproduciendo = export', iguales(vivo.c, await exportado(vivo.t)))

  // --- Los repartos -------------------------------------------------------
  for (const [i, [nombre, n]] of [['rejilla', 25], ['radial', 18], ['linea', 12]].entries()) {
    await mando('layout', i)
    await mando('count', n)
    await mando('size', nombre === 'radial' ? 9 : 10)
    if (nombre === 'linea') {
      // La línea se ondula: el desplazamiento también llega con retraso.
      await pagina.evaluate(() => {
        const s = window.__store.getState()
        const id = s.layers[0].effects[0].id
        s.setParamSource(id, 'offset', { kind: 'lfo', lfoId: s.lfos[0].id })
        s.setParamAmount(id, 'offset', 25)
      })
    }
    await pagina.waitForTimeout(300)
    const c = await exportado(4.2)
    check(`${nombre}: ${n} copias`, c.length === n, `${c.length}`)
    if (!capturas) continue
    for (const [k, t] of [4.0, 4.16, 4.3, 4.45].entries()) {
      await scrub(t)
      await pagina.screenshot({ path: join(capturas, `clonador-${nombre}-${k + 1}.png`) })
    }
  }

  // --- Guardar y reabrir --------------------------------------------------
  const antes = await exportado(4.2)
  await pagina.waitForTimeout(2500)
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => window.__store?.getState().duration > 7 && window.__engine, null, { timeout: 20000 })
  await pagina.evaluate(() => window.__engine.mediaReady())
  await pagina.waitForTimeout(500)
  check('guardar y reabrir da las mismas copias', iguales(antes, await exportado(4.2)))
  check('ningún error', errores.length === 0, errores.join(' | '))
} catch (error) {
  console.error('FAIL ', error)
  fallos.push('excepción')
} finally {
  await navegador.close()
}
console.log(fallos.length ? `\n${fallos.length} fallo(s)` : '\nClonador: todo bien')
process.exit(fallos.length ? 1 : 0)

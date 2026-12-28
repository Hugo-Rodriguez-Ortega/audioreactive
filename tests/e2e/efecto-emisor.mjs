/**
 * «Emisor de partículas»: las capas de un grupo salen una y otra vez como
 * partículas, y la cantidad sigue al bombo.
 *
 * Lo que se vigila es que sea una función del instante de la canción: llegar a
 * un punto reproduciendo, saltando o exportando tiene que dar las mismas
 * partículas en el mismo sitio, también a escala 2. Y que sobreviva a guardar y
 * reabrir, duplicar y deshacer, y que el panel lo tenga en su apartado.
 *
 *   node tests/e2e/efecto-emisor.mjs [puerto] [--capturas=carpeta]
 */
import { chromium } from 'playwright'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const capturas = process.argv.find((a) => a.startsWith('--capturas='))?.slice(11)
const fallos = []
const check = (nombre, ok, detalle = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${nombre}${ok ? '' : ` — ${detalle}`}`)
  if (!ok) fallos.push(nombre)
}

/** Un bombo por segundo (60 Hz que se apaga) desde el segundo 1. */
function wav(ruta, segundos) {
  const rate = 22050
  const n = rate * segundos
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
    const f = t % 1
    const v = t >= 1 ? Math.sin(2 * Math.PI * 60 * f) * Math.exp(-f * 14) : 0
    b.writeInt16LE(Math.round(v * 26000), 44 + i * 2)
  }
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
const errores = []
pagina.on('pageerror', (e) => errores.push(e.message))
pagina.on('console', (m) => m.type() === 'error' && errores.push(m.text()))

const grupo = () => pagina.evaluate(() => window.__store.getState().layers.find((n) => n.kind === 'group'))
const base = (key, v) =>
  pagina.evaluate(
    ({ key, v }) => {
      const s = window.__store.getState()
      const g = s.layers.find((n) => n.kind === 'group')
      s.selectLayer(g.id)
      s.setParamBase(g.effects.find((e) => e.type === 'emitter').id, key, v)
    },
    { key, v },
  )

/** Dónde está cada partícula visible ahora mismo, en píxeles de la mesa. */
await pagina.addInitScript(() => {
  window.__particulas = (id) => {
    const g = id ?? window.__store.getState().layers.find((n) => n.kind === 'group').id
    const swarm = window.__engine.views.get(g)?.swarm
    return (swarm?.sprites ?? [])
      .filter((s) => s.visible)
      .map((s) => [s.x, s.y, s.scale.x, s.scale.y, s.rotation, s.alpha].map((v) => Math.round(v * 1000) / 1000))
  }
  window.__offline = async (t, escala = 1, id = undefined) => {
    const e = window.__engine
    await e.timeMapsReady()
    e.beginOffline(escala, t)
    try {
      e.renderFrame(1 / 30, t)
      return window.__particulas(id)
    } finally {
      e.endOffline()
    }
  }
})

const offline = (t, escala = 1, id) => pagina.evaluate(([t, s, id]) => window.__offline(t, s, id), [t, escala, id])
const scrub = async (t) => {
  await pagina.evaluate((t) => window.__audio.seek(t), t)
  await pagina.evaluate(() => window.__engine.timeMapsReady())
  await pagina.waitForTimeout(250)
  return pagina.evaluate(() => ({ t: window.__engine.currentSongTime, p: window.__particulas() }))
}
const iguales = (a, b) => a.length > 0 && JSON.stringify(a) === JSON.stringify(b)
const foto = async (nombre) => {
  if (!capturas) return
  await pagina.waitForTimeout(200)
  const url = await pagina.evaluate(() => {
    window.__engine.app.render()
    return window.__engine.app.canvas.toDataURL('image/png')
  })
  writeFileSync(join(capturas, `${nombre}.png`), Buffer.from(url.split(',')[1], 'base64'))
}

try {
  await pagina.goto(`http://localhost:${puerto}/`, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const dir = mkdtempSync(join(tmpdir(), 'emisor-'))
  wav(join(dir, 'bombo.wav'), 12)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'bombo.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 11, null, { timeout: 15000 })

  // Como archivos de verdad, para que estén guardados al reabrir.
  const imagenes = await pagina.evaluate(() => {
    const st = window.__store
    st.getState().layers.slice().forEach((n) => st.getState().removeNode(n.id))
    st.setState({ format: { id: 't', label: 't', width: 720, height: 900 }, canvasColor: '#101018' })
    const dibujos = {
      rosa: (c) => { c.fillStyle = '#ff4f8b'; c.beginPath(); c.arc(200, 200, 190, 0, 7); c.fill() },
      amarilla: (c) => { c.fillStyle = '#ffd23f'; c.fillRect(90, 20, 220, 360) },
      azul: (c) => { c.fillStyle = '#3fb8ff'; c.beginPath(); c.moveTo(200, 10); c.lineTo(390, 380); c.lineTo(10, 380); c.fill() },
    }
    return Object.entries(dibujos).map(([nombre, dibujar]) => {
      const c = document.createElement('canvas')
      c.width = c.height = 400
      dibujar(c.getContext('2d'))
      return { nombre, datos: c.toDataURL('image/png').split(',')[1] }
    })
  })
  await pagina.setInputFiles(
    'input[accept^="image/*,video/*"]',
    imagenes.map((i) => ({ name: `${i.nombre}.png`, mimeType: 'image/png', buffer: Buffer.from(i.datos, 'base64') })),
  )
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 3)
  await pagina.evaluate(() => {
    const st = window.__store
    st.setState({ selectedLayerIds: st.getState().layers.map((n) => n.id) })
    st.getState().groupSelected()
  })
  await pagina.waitForTimeout(400)

  // --- El panel -----------------------------------------------------------
  const seccion = pagina.locator('.group-effect')
  check('un grupo tiene el apartado «Efecto de grupo»', (await seccion.count()) === 1)
  const yApartado = (await seccion.boundingBox())?.y ?? 1e9
  const yCadena = (await pagina.locator('.effect-picker').boundingBox())?.y ?? 0
  check('y está encima de la cadena', yApartado < yCadena, `${yApartado} / ${yCadena}`)
  await seccion.getByRole('button', { name: /Emisor de partículas/ }).click()
  check('al añadirlo sale en su apartado, no en la cadena',
    (await seccion.locator('.effect-card').count()) === 1 && (await pagina.locator('.effect-list .effect-card').count()) === 0)
  await pagina.locator('.add-effect-toggle').click()
  await pagina.locator('.picker-search input').fill('emisor')
  check('el selector de la cadena no lo ofrece', (await pagina.locator('.picker-body .add-effect-btn').count()) === 0)
  await pagina.keyboard.press('Escape')

  // --- El instante manda --------------------------------------------------
  const a = await offline(4.3)
  check('hay partículas', a.length > 20, `${a.length}`)
  await offline(9)
  check('volver al mismo instante da lo mismo', iguales(a, await offline(4.3)))
  check('en el segundo 0 ya hay flujo', (await offline(0)).length > 10)

  const s1 = await scrub(4.3)
  check('scrub = export', iguales(s1.p, await offline(s1.t)), `${s1.p.length} en ${s1.t}`)

  await scrub(2)
  await pagina.evaluate(() => window.__audio.play())
  await pagina.waitForTimeout(1600)
  const vivo = await pagina.evaluate(() => {
    const r = { t: window.__engine.currentSongTime, p: window.__particulas() }
    window.__audio.pause()
    return r
  })
  check('la reproducción ha avanzado', vivo.t > 2.5, `${vivo.t}`)
  check('reproduciendo = export', iguales(vivo.p, await offline(vivo.t)), `${vivo.p.length} en ${vivo.t}`)

  const nacen = async (t0, t1) =>
    pagina.evaluate(([a, b]) => {
      const g = window.__store.getState().layers.find((n) => n.kind === 'group')
      return window.__engine.timeMaps.historyOf(g.effects[0].id).events.filter((t) => t > a && t <= b).length
    }, [t0, t1])
  const golpe = await nacen(3, 3.3)
  const calma = await nacen(3.6, 3.9)
  check('el bombo suelta una ráfaga', golpe > calma * 2, `${golpe} / ${calma}`)

  // --- El archivo ---------------------------------------------------------
  const diferencia = await pagina.evaluate(async () => {
    const exportar = async (escala) => {
      const out = []
      await window.__exportar.secuencia({
        range: { start: 4, end: 4.3 }, fps: 10, scale: escala, baseName: 'p',
        target: { folderName: 'p', writeFrame: async (_, blob) => void out.push(blob) },
        onStage: () => {}, onProgress: () => {}, isCancelled: () => false,
      })
      return out
    }
    const pixeles = async (blob) => {
      const bmp = await createImageBitmap(blob)
      const c = new OffscreenCanvas(720, 900).getContext('2d')
      c.drawImage(bmp, 0, 0, 720, 900)
      return c.getImageData(0, 0, 720, 900).data
    }
    // La parte de la mesa que cambia de verdad: un borde suavizado no cuenta.
    const distinto = (p, q) => {
      let n = 0
      for (let i = 0; i < p.length; i += 4)
        if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 120) n++
      return n / (p.length / 4)
    }
    const uno = await exportar(1)
    const dos = await exportar(2)
    window.__audio.seek(4 + window.__audio.visualLatency)
    await new Promise((r) => setTimeout(r, 400))
    const e = window.__engine
    e.app.render()
    const vista = await new Promise((r) => e.app.canvas.toBlob(r, 'image/png'))
    const [p1, p2, pv, otro] = await Promise.all([uno[0], dos[0], vista, uno[2]].map(pixeles))
    return { n: uno.length, dos: distinto(p1, p2), vista: distinto(p1, pv), control: distinto(p1, otro), t: e.currentSongTime }
  })
  check('el PNG exportado es la vista previa', diferencia.vista < 0.004, JSON.stringify(diferencia))
  check('a escala 2, la misma imagen', diferencia.dos < 0.004, JSON.stringify(diferencia))
  check('y la comparación distingue otro fotograma', diferencia.control > 0.01, JSON.stringify(diferencia))

  // --- Las formas ---------------------------------------------------------
  for (const [i, forma] of ['punto', 'arriba-abajo', 'abajo-arriba', 'confeti'].entries()) {
    await base('shape', i)
    await pagina.waitForTimeout(250)
    const p = await offline(6.2)
    await scrub(6.2)
    await foto(`emisor-${forma}`)
    check(`forma ${forma}: hay partículas`, p.length > 20, `${p.length}`)
  }
  await base('shape', 0)

  // --- Los originales no se ven ni se pinchan -----------------------------
  const suelto = await pagina.evaluate(() => {
    const e = window.__engine
    const g = window.__store.getState().layers.find((n) => n.kind === 'group')
    return { dentro: e.views.get(g.id).container.children.length, cajas: e.selectionQuads(g.children.map((c) => c.id)).length }
  })
  check('del grupo solo cuelgan las partículas', suelto.dentro === 1 && suelto.cajas === 0, JSON.stringify(suelto))

  // --- Duplicar, uno por grupo y deshacer ---------------------------------
  const pesos = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    const g = s().layers.find((n) => n.kind === 'group')
    s().selectLayer(g.id)
    s().setParamText(g.effects[0].id, 'weights', JSON.stringify({ [g.children[0].id]: 0, [g.children[1].id]: 4 }))
    s().duplicateSelected()
    const copia = s().layers.find((n) => n.kind === 'group' && n.id !== g.id)
    const w = JSON.parse(copia.effects[0].params.weights.value)
    const bien = w[copia.children[0].id] === 0 && w[copia.children[1].id] === 4 && Object.keys(w).length === 2
    return { bien, id: copia.id }
  })
  check('duplicar el grupo conserva el reparto', pesos.bien)
  await pagina.waitForTimeout(300)
  check('y la copia emite', (await offline(5, 1, pesos.id)).length > 10)
  const historia = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().removeNode(s().selectedLayerId)
    const g = () => s().layers.find((n) => n.kind === 'group')
    s().selectLayer(g().id)
    s().addEffect('emitter')
    const uno = g().effects.length
    s().undo()
    s().addEffect('blur')
    const conChain = g().effects.map((e) => e.type).join()
    s().undo()
    s().removeEffect(g().effects[0].id)
    const sin = g().effects.length
    s().undo()
    s().selectLayer(g().children[0].id)
    s().addEffect('emitter')
    const enCapa = g().children[0].effects.length
    s().selectLayer(g().id)
    return { uno, conChain, sin, vuelve: g().effects.length, enCapa }
  })
  check('uno por grupo, ninguno en una capa, y deshacer lo devuelve',
    historia.uno === 1 && historia.conChain === 'blur,emitter' && historia.sin === 0 && historia.vuelve === 1 && historia.enCapa === 0,
    JSON.stringify(historia))
  await pagina.waitForTimeout(300)
  check('tras deshacer sigue emitiendo', (await offline(4.3)).length > 20)

  // --- Quitarlo devuelve las capas ----------------------------------------
  // Con lo anterior ya guardado: volver al estado que se está guardando justo
  // en ese momento deja en disco el intermedio (carrera de `useSession`, ajena
  // al emisor, apuntada en docs/sprint/emisor.md).
  await pagina.waitForTimeout(2500)
  const quitado = await pagina.evaluate(async () => {
    const s = () => window.__store.getState()
    const g = () => s().layers.find((n) => n.kind === 'group')
    s().toggleEffect(g().effects[0].id)
    await new Promise((r) => setTimeout(r, 300))
    const n = window.__engine.views.get(g().id).container.children.length
    s().toggleEffect(g().effects[0].id)
    await new Promise((r) => setTimeout(r, 300))
    return n
  })
  check('apagarlo devuelve las capas a su sitio', quitado === 3, `${quitado}`)

  if (capturas) {
    await pagina.evaluate(() => window.__store.setState({ selectedEffectIds: [] }))
    await scrub(6.2)
    if ((await seccion.locator('.effect-body').count()) === 0) await seccion.locator('.effect-name-btn').click()
    await seccion.scrollIntoViewIfNeeded()
    await pagina.waitForTimeout(300)
    await pagina.screenshot({ path: join(capturas, 'emisor-panel.png') })
  }

  // --- Guardar y reabrir --------------------------------------------------
  const antes = await offline(4.3)
  await pagina.waitForTimeout(2500)
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => window.__store?.getState().duration > 11 && window.__engine, null, { timeout: 20000 })
  await pagina.evaluate(() => window.__engine.mediaReady())
  await pagina.waitForTimeout(500)
  const luego = await offline(4.3)
  check('guardar y reabrir da las mismas partículas', iguales(antes, luego), `${antes.length} ${JSON.stringify(antes[5])} / ${luego.length} ${JSON.stringify(luego[5])}`)
  check('y el efecto sigue ahí', (await grupo())?.effects[0]?.type === 'emitter')

  // --- En directo: no hay canción que analizar, la historia se va escribiendo
  await pagina.getByRole('button', { name: 'En directo', exact: true }).click()
  await pagina.getByRole('button', { name: '● Activar', exact: true }).click()
  await pagina.waitForFunction(() => window.__audio.liveActive, null, { timeout: 10000 })
  await pagina.waitForTimeout(500)
  const directo = () =>
    pagina.evaluate(() => {
      const g = window.__store.getState().layers.find((n) => n.kind === 'group')
      const h = window.__engine.views.get(g.id).swarm.live.history
      return { n: h.events.length, fin: h.end, p: window.__particulas() }
    })
  const d1 = await directo()
  await pagina.waitForTimeout(1500)
  const d2 = await directo()
  check('en directo emite y avanza', d1.p.length > 10 && d2.n > d1.n + 5 && d2.fin > d1.fin + 1 && !iguales(d1.p, d2.p), JSON.stringify([d1.n, d2.n, d1.fin, d2.fin]))
  await pagina.getByRole('button', { name: '■ Parar', exact: true }).click()

  check('ningún error en la consola', errores.length === 0, errores.slice(0, 3).join(' | '))
} catch (error) {
  console.error('FAIL ', error)
  fallos.push('excepción')
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} fallo(s)` : '\nEmisor: todo bien')
process.exit(fallos.length ? 1 : 0)

/**
 * Enlazar al emisor capas que no están en su grupo.
 *
 * Lo enlazado son partículas y deja de verse en su sitio. Se vigila lo que puede
 * dejar el enlace colgando: borrar, ocultar, duplicar o pegar la capa o el
 * grupo, y guardar y reabrir. Y que saltar a un punto dé lo mismo que exportarlo.
 *
 *   node tests/e2e/emisor-enlaces.mjs [puerto] [--capturas=carpeta]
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


await pagina.addInitScript(() => {
  const s = () => window.__store.getState()
  /** De un grupo: cuántas partículas hay de cada capa, y dónde. */
  window.__de = (id) => {
    const e = window.__engine
    const swarm = e.views.get(id)?.swarm
    const textura = (n) => (e.linked.get(n) ?? swarm.children.get(n))?.copy?.crop
    const vistos = (swarm?.sprites ?? []).filter((p) => p.visible)
    const cuenta = {}
    const todas = (l) => l.flatMap((n) => [n, ...(n.children ? todas(n.children) : [])])
    for (const n of todas(s().layers)) {
      const c = textura(n.id) && vistos.filter((p) => p.texture === textura(n.id)).length
      if (c) cuenta[n.id] = c
    }
    return { cuenta, p: vistos.map((p) => [p.x, p.y, p.scale.x, p.rotation, p.alpha].map((v) => Math.round(v * 1000) / 1000)) }
  }
  window.__offline = async (t, id) => {
    const e = window.__engine
    await e.timeMapsReady()
    e.beginOffline(1, t)
    try {
      e.renderFrame(1 / 30, t)
      return window.__de(id)
    } finally {
      e.endOffline()
    }
  }
  /** ¿Se ve la capa en su sitio? Colgando de la escena, no de una textura aparte. */
  window.__enSuSitio = (id) => {
    let o = window.__engine.views.get(id)?.container
    while (o?.parent) o = o.parent
    return o === window.__engine.app.stage
  }
})
const offline = (id, t = 4.3) => pagina.evaluate(([t, id]) => window.__offline(t, id), [t, id])
const enSuSitio = (id) => pagina.evaluate((id) => window.__enSuSitio(id), id)
const espera = () => pagina.waitForTimeout(300)
/** Ejecuta algo sobre el estado y espera a que el motor lo recoja. */
const haz = async (fn, arg) => {
  const r = await pagina.evaluate(fn, arg)
  await espera()
  return r
}

try {
  await pagina.goto(`http://localhost:${puerto}/`, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const dir = mkdtempSync(join(tmpdir(), 'emisor-'))
  wav(join(dir, 'bombo.wav'), 12)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'bombo.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 11, null, { timeout: 15000 })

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
  // «rosa» se queda fuera; las otras dos, en el grupo.
  const { g, rosa } = await haz(() => {
    const s = () => window.__store.getState()
    s().layers.forEach((n) => s().renameLayer(n.id, n.imageName.replace('.png', '')))
    const rosa = s().layers.find((n) => n.name === 'rosa').id
    window.__store.setState({ selectedLayerIds: s().layers.filter((n) => n.id !== rosa).map((n) => n.id) })
    s().groupSelected()
    const g = s().layers.find((n) => n.kind === 'group').id
    s().selectLayer(g)
    s().addEffect('emitter')
    return { g, rosa }
  })
  check('sin enlazar, la de fuera se ve en su sitio y no es partícula',
    (await enSuSitio(rosa)) && !(rosa in (await offline(g)).cuenta))
  if (capturas) {
    await pagina.evaluate(() => window.__audio.seek(4.3))
    await espera()
    await pagina.screenshot({ path: join(capturas, 'enlaces-0-sin-enlazar.png') })
  }

  // --- Enlazar desde el panel ----------------------------------------------
  const panel = pagina.locator('.group-effect')
  if ((await panel.locator('.links').count()) === 0) await panel.locator('.effect-name-btn').click()
  const opciones = await panel.locator('.links select option').evaluateAll((o) => o.map((x) => x.value).filter(Boolean))
  check('el panel ofrece la de fuera y nada del propio grupo', opciones.join() === rosa, opciones.join())
  await panel.locator('.links select').selectOption(rosa)
  await espera()
  const con = await offline(g)
  check('enlazada, sale como partícula', con.cuenta[rosa] > 5 && Object.keys(con.cuenta).length === 3, JSON.stringify(con.cuenta))
  check('y deja de verse en su sitio', !(await enSuSitio(rosa)))
  check('ni se puede pinchar', (await pagina.evaluate((id) => window.__engine.selectionQuads([id]).length, rosa)) === 0)
  check('tiene su peso como las demás', (await panel.locator('.weight-row').count()) === 3,
    `${await panel.locator('.weight-row').count()}`)

  await pagina.evaluate(() => window.__audio.seek(4.3))
  await espera()
  const vista = await pagina.evaluate((id) => ({ t: window.__engine.currentSongTime, ...window.__de(id) }), g)
  const exportado = await offline(g, vista.t)
  check('saltar = exportar', vista.p.length > 10 && JSON.stringify(vista.p) === JSON.stringify(exportado.p) &&
    JSON.stringify(vista.cuenta) === JSON.stringify(exportado.cuenta))
  if (capturas) {
    for (const [i, t] of [2.95, 3.1, 4.3, 6.2].entries()) {
      await pagina.evaluate((t) => window.__audio.seek(t), t)
      await espera()
      await pagina.screenshot({ path: join(capturas, `enlaces-${i + 1}.png`) })
    }
  }

  // --- Lo que puede dejar el enlace colgando --------------------------------
  const estado = async (id = g, capa = rosa) => ({ sale: ((await offline(id)).cuenta[capa] ?? 0) > 0, sitio: await enSuSitio(capa) })
  const es = (e, sale, sitio) => e.sale === sale && e.sitio === sitio

  await haz((id) => window.__store.getState().toggleLayerVisible(id), rosa)
  const oculta = await estado()
  check('oculta: ni partícula ni en su sitio', es(oculta, false, false), JSON.stringify(oculta))
  await haz((id) => window.__store.getState().toggleLayerVisible(id), rosa)
  check('al volver a mostrarla, sale', (await estado()).sale)

  await haz((id) => window.__store.getState().removeNode(id), rosa)
  const borrada = await offline(g)
  check('borrada: las demás siguen', borrada.p.length > 20 && Object.keys(borrada.cuenta).length === 2, JSON.stringify(borrada.cuenta))
  await haz(() => window.__store.getState().undo())
  check('deshacer la devuelve enlazada', es(await estado(), true, false))

  const apagar = (id) => haz((id) => window.__store.getState().toggleEffect(window.__store.getState().layers.find((n) => n.id === id).effects[0].id), id)
  await apagar(g)
  check('con el emisor apagado vuelve a su sitio', await enSuSitio(rosa))
  await apagar(g)

  // --- Duplicar y pegar -----------------------------------------------------
  const duplicar = (ids) =>
    haz((ids) => {
      const s = () => window.__store.getState()
      const antes = new Set(s().layers.map((n) => n.id))
      window.__store.setState({ selectedLayerId: ids[0], selectedLayerIds: ids })
      s().duplicateSelected()
      const nuevas = s().layers.filter((n) => !antes.has(n.id))
      return { g: nuevas.find((n) => n.kind === 'group')?.id, capa: nuevas.find((n) => n.kind !== 'group')?.id }
    }, ids)
  const deshacer = () => haz(() => window.__store.getState().undo())

  const d1 = await duplicar([rosa])
  check('duplicar solo la capa da una capa normal', (await enSuSitio(d1.capa)) && !(d1.capa in (await offline(g)).cuenta))
  await deshacer()
  const d2 = await duplicar([g])
  check('duplicar solo el grupo: los dos emiten la misma', (await estado(d2.g)).sale && (await estado(g)).sale)
  await deshacer()
  const d3 = await duplicar([g, rosa])
  const c3 = (await offline(d3.g)).cuenta
  check('duplicar los dos: la copia emite su copia', c3[d3.capa] > 0 && !c3[rosa] && !(await enSuSitio(d3.capa)), JSON.stringify(c3))
  await deshacer()
  const pegado = await haz(([g, rosa]) => {
    const s = () => window.__store.getState()
    const antes = new Set(s().layers.map((n) => n.id))
    window.__store.setState({ selectedLayerId: g, selectedLayerIds: [g, rosa], selectedEffectIds: [] })
    s().copySelection()
    s().pasteClipboard()
    const nuevas = s().layers.filter((n) => !antes.has(n.id))
    return { g: nuevas.find((n) => n.kind === 'group')?.id, capa: nuevas.find((n) => n.kind !== 'group')?.id }
  }, [g, rosa])
  const cp = (await offline(pegado.g)).cuenta
  check('pegar los dos: igual', cp[pegado.capa] > 0 && !cp[rosa], JSON.stringify(cp))
  await deshacer()

  // --- Con máscara encima, y un emisor dentro de otro -----------------------
  const mascara = await haz((rosa) => {
    const s = () => window.__store.getState()
    s().selectLayer(rosa)
    s().duplicateSelected()
    const copia = s().selectedLayerId
    s().moveNode(copia, rosa, 'before')
    s().setNodeMask(copia, 'alpha')
    const i = s().layers.findIndex((n) => n.id === rosa)
    return { copia, encima: s().layers[i - 1]?.id }
  }, rosa)
  const recorte = await pagina.evaluate((id) => !!window.__engine.views.get(id).matte, rosa)
  check('con una máscara encima sale recortada', mascara.encima === mascara.copia && recorte && (await estado()).sale, JSON.stringify([mascara, recorte]))
  const cadena = await haz(([g, copia]) => {
    const s = () => window.__store.getState()
    s().setNodeMask(copia, null)
    s().selectLayer(copia)
    s().groupSelected()
    const h = s().layers.find((n) => n.children?.some((c) => c.id === copia)).id
    s().selectLayer(h)
    s().addEffect('emitter')
    const fx = s().layers.find((n) => n.id === g).effects[0]
    s().selectLayer(g)
    s().setParamText(fx.id, 'links', JSON.stringify([...JSON.parse(fx.params.links.value), h]))
    return h
  }, [g, mascara.copia])
  const cc = await offline(g)
  const dentro = await offline(cadena)
  check('un grupo emisor enlazado también es partícula, y sigue emitiendo', cc.cuenta[cadena] > 0 && dentro.p.length > 10, JSON.stringify(cc.cuenta))
  await haz(([g, h]) => {
    const s = () => window.__store.getState()
    const fx = s().layers.find((n) => n.id === g).effects[0]
    s().setParamText(fx.id, 'links', JSON.stringify(JSON.parse(fx.params.links.value).filter((id) => id !== h)))
    s().removeNode(h)
    s().selectLayer(g)
  }, [g, cadena])

  // --- Prohibido --------------------------------------------------------------
  const prohibido = await haz(([g, rosa]) => {
    const s = () => window.__store.getState()
    window.__store.setState({ selectedLayerId: g, selectedLayerIds: [g] })
    s().groupSelected()
    const padre = s().layers.find((n) => n.children?.some((c) => c.id === g))
    const fx = padre.children.find((c) => c.id === g).effects[0].id
    s().selectLayer(g)
    s().setParamText(fx, 'links', JSON.stringify([g, padre.id, rosa]))
    return padre.id
  }, [g, rosa])
  const cq = (await offline(g)).cuenta
  check('ni él mismo ni el grupo que lo contiene', !cq[g] && !cq[prohibido] && cq[rosa] > 0, JSON.stringify(cq))
  check('y siguen en su sitio', (await enSuSitio(g)) && (await enSuSitio(prohibido)))
  const ofrece = await panel.locator('.links select option').evaluateAll((o) => o.map((x) => x.value))
  check('el panel no los ofrece', !ofrece.includes(g) && !ofrece.includes(prohibido), ofrece.join())

  // --- Guardar y reabrir ------------------------------------------------------
  const antes = await offline(g)
  await pagina.waitForTimeout(2500)
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => window.__store?.getState().duration > 11 && window.__engine, null, { timeout: 20000 })
  await pagina.evaluate(() => window.__engine.mediaReady())
  await pagina.waitForTimeout(500)
  const luego = await offline(g)
  check('guardar y reabrir da lo mismo', JSON.stringify(antes) === JSON.stringify(luego) && luego.cuenta[rosa] > 0, JSON.stringify([antes.cuenta, luego.cuenta]))

  // --- Desenlazar ---------------------------------------------------------------
  await haz((g) => window.__store.getState().selectLayer(g), g)
  if ((await panel.locator('.links').count()) === 0) await panel.locator('.effect-name-btn').click()
  await panel.locator('.link-row', { hasText: 'rosa' }).getByRole('button').click()
  await espera()
  check('desenlazarla la devuelve a su sitio', es(await estado(), false, true))

  check('ningún error en la consola', errores.length === 0, errores.slice(0, 3).join(' | '))
} catch (error) {
  console.error('FAIL ', error)
  fallos.push('excepción')
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} fallo(s)` : '\nEnlaces: todo bien')
process.exit(fallos.length ? 1 : 0)

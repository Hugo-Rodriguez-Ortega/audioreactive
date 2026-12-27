/**
 * El mapa de profundidad se GUARDA en el proyecto (punto 10 del plan).
 *
 * Calcularlo cuesta unos segundos y, la primera vez de cada sesión, descargar
 * ~50 MB de modelo. Guardado como un fichero más del proyecto, un montaje ya
 * calibrado se abre al momento y sin conexión. Se comprueba el ciclo entero:
 *
 *   - al calcularse, el mapa acaba en IndexedDB con la clave de su capa;
 *   - al RECARGAR, el motor lo tiene ya listo sin modelo ninguno (aquí se
 *     sustituye por un doble, que al recargar desaparece: si el mapa no viniera
 *     del disco, el estado sería «calculando»);
 *   - al duplicar la capa, la copia se lleva su mapa;
 *   - al borrar la capa, el mapa se va al reabrir el proyecto.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/profundidad-guardada.mjs 5199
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
const pagina = await navegador.newPage()
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') erroresConsola.push(m.text())
})

/** Las claves de fichero del proyecto activo, tal como están en IndexedDB. */
const clavesGuardadas = () =>
  pagina.evaluate(async () => {
    const db = await new Promise((r, j) => {
      const req = indexedDB.open('audioreactive', 2)
      req.onsuccess = () => r(req.result)
      req.onerror = () => j(req.error)
    })
    const claves = await new Promise((r, j) => {
      const tx = db.transaction('files', 'readonly')
      const req = tx.objectStore('files').getAllKeys()
      req.onsuccess = () => r(req.result)
      req.onerror = () => j(req.error)
    })
    db.close()
    return claves.filter((k) => typeof k === 'string' && k.includes(':depth:'))
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  // Un doble del modelo: un mapa en rampa, sin descargar nada.
  const ponerDoble = () =>
    pagina.evaluate(() => {
      window.__depth.stub(() => {
        const w = 64
        const h = 36
        const data = new Uint8Array(w * h)
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) data[y * w + x] = Math.round((x / (w - 1)) * 255)
        return { width: w, height: h, data }
      })
    })
  await ponerDoble()
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
  })

  // La foto entra por el selector de ficheros, como la cargaría el usuario: es
  // lo que hace que se guarde en el proyecto y siga ahí al recargar.
  const png = await pagina.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 90
    const g = c.getContext('2d')
    g.fillStyle = '#c0c0d0'
    g.fillRect(0, 0, 160, 90)
    return c.toDataURL('image/png').split(',')[1]
  })
  // Por `video/*`, que es lo único que solo tiene el selector general: su
  // `accept` fue ganando extensiones (.svg, .psd, .ai, .pdf) y escribirlo
  // entero dejó este test roto el día que se añadieron.
  await pagina.setInputFiles('input[type=file][accept*="video/*"]', {
    name: 'foto.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 15000 })
  const capaId = await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.selectLayer(s.layers[0].id)
    window.__store.getState().addEffect('depthFog')
    return s.layers[0].id
  })

  await pagina.waitForFunction(
    () => {
      const capa = window.__store.getState().layers[0]
      return capa?.imageUrl && window.__depth.status(capa.imageUrl) === 'ready'
    },
    null,
    { timeout: 20000 },
  )
  // El autoguardado espera 400 ms de calma; el mapa se escribe aparte.
  await pagina.waitForTimeout(1500)

  const claves = await clavesGuardadas()
  check('el mapa calculado se guarda en el proyecto', claves.some((k) => k.endsWith(`:depth:${capaId}`)), claves.join(','))

  // --- Recargar: el mapa tiene que venir del disco, sin modelo -------------
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(
    () => window.__store?.getState().layers[0]?.imageUrl,
    null,
    { timeout: 15000 },
  )
  const trasRecargar = await pagina.evaluate(() => {
    const capa = window.__store.getState().layers[0]
    return { estado: window.__depth.status(capa.imageUrl), efectos: capa.effects.length }
  })
  check('al reabrir, el mapa ya está listo sin calcular nada', trasRecargar.estado === 'ready', String(trasRecargar.estado))
  check('y el efecto de profundidad sigue en la capa', trasRecargar.efectos === 1)

  // --- Duplicar y borrar ---------------------------------------------------
  // Con ⌘D, que es el camino de verdad: duplicar la capa es cosa del atajo, que
  // además copia sus ficheros guardados bajo el id nuevo.
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.selectLayer(s.layers[0].id)
    document.body.focus()
  })
  await pagina.keyboard.press('Meta+d')
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 2, null, { timeout: 5000 })
  const copiaId = await pagina.evaluate(() => window.__store.getState().selectedLayerId)
  // Copying the files takes from a fraction of a second to a few: wait for it.
  let conCopia = []
  for (let i = 0; i < 100; i++) {
    conCopia = await clavesGuardadas()
    if (conCopia.some((k) => k.endsWith(`:depth:${copiaId}`))) break
    await pagina.waitForTimeout(100)
  }
  check('la copia de la capa se lleva su mapa', conCopia.some((k) => k.endsWith(`:depth:${copiaId}`)), conCopia.join(','))

  // Borrar también es cosa del panel (o de ⌫), que es quien olvida los ficheros.
  await pagina.evaluate((id) => {
    window.__store.getState().selectLayer(id)
    document.body.focus()
  }, copiaId)
  await pagina.keyboard.press('Backspace')
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 5000 })
  await pagina.waitForTimeout(800)
  // El fichero se conserva mientras se pueda deshacer y se limpia al reabrir.
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => window.__projects?.getState().loadedId)
  const trasBorrar = await clavesGuardadas()
  check('borrar la capa se lleva su mapa al reabrir', !trasBorrar.some((k) => k.endsWith(`:depth:${copiaId}`)), trasBorrar.join(','))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

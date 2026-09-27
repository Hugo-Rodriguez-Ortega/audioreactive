/**
 * Migración de un proyecto REAL guardado con el esquema anterior.
 *
 * Los tests de Vitest comprueban `migrateDoc` como función pura, pero el camino
 * que de verdad importa es otro: un registro que ya está en IndexedDB, escrito
 * por una versión anterior de la aplicación, que hay que abrir sin perder nada.
 * Ahí intervienen la base de datos, el store, el registro de efectos y el motor
 * — y es exactamente donde se pierde el trabajo de un usuario si algo falla.
 *
 * Siembra un proyecto v1 (un efecto = un mando), recarga y comprueba que:
 *   - el ajuste del usuario sobrevive con su banda y su respuesta,
 *   - el mando que la v2 añadió aparece ESTÁTICO (abrir un proyecto no puede
 *     cambiar cómo se ve),
 *   - el documento queda guardado ya en la versión nueva.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/migrate-v1.mjs 5199
 */

import { chromium } from 'playwright'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

/** Proyecto tal como lo escribía la versión anterior: sin `version`, sin `params`. */
const PROYECTO_V1 = {
  id: 'pr_test_v1',
  name: 'Proyecto v1',
  createdAt: 1000,
  updatedAt: 1000,
  thumbnail: null,
  doc: {
    formatId: '1:1',
    formatWidth: 1080,
    formatHeight: 1080,
    canvasColor: '#123456',
    selectedLayerId: 'ly1',
    audioName: null,
    layers: [
      {
        kind: 'layer',
        id: 'ly1',
        name: 'capa vieja',
        visible: true,
        opacity: 0.8,
        blend: 'screen',
        imageName: null,
        mediaType: 'image',
        maskMode: null,
        maskInvert: false,
        effects: [
          {
            id: 'fx1',
            type: 'glitch',
            enabled: true,
            base: 40,
            amount: 150,
            band: { low: 60, high: 250 },
            shape: {
              mode: 'trigger',
              gain: 3.5,
              attack: 20,
              release: 320,
              curve: 2.1,
              threshold: 0.25,
            },
          },
        ],
      },
    ],
  },
}

const fallos = []
const check = (nombre, condicion, detalle = '') => {
  if (condicion) {
    console.log(`  ok    ${nombre}`)
  } else {
    console.error(`  FAIL  ${nombre}${detalle ? ` — ${detalle}` : ''}`)
    fallos.push(nombre)
  }
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage()
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects, null, { timeout: 15000 })

  // --- Sembrar el proyecto viejo directamente en IndexedDB ------------------
  await pagina.evaluate(async (registro) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('audioreactive', 2)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    await new Promise((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite')
      tx.objectStore('projects').put(registro, registro.id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
    localStorage.setItem('audioreactive:activeProject:v1', registro.id)
  }, PROYECTO_V1)

  // Recargar: la aplicación tiene que abrirlo como si fuera lo normal.
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(
    () => window.__projects?.getState().loadedId === 'pr_test_v1',
    null,
    { timeout: 15000 },
  )

  const estado = await pagina.evaluate(() => {
    const s = window.__store.getState()
    return { format: s.format, canvasColor: s.canvasColor, layers: s.layers }
  })

  console.log('Documento migrado:')
  check('abre el proyecto sin reventar', estado.layers.length === 1)

  const capa = estado.layers[0]
  check('conserva las propiedades de la capa', capa?.blend === 'screen')
  // La v6 bajó la opacidad a la colocación y la pasó a %: 0.8 → 80.
  check(
    'la opacidad vieja aterriza en el canal de colocación',
    capa?.transform?.opacity?.base === 80 && capa?.transform?.opacity?.mod?.amount === 0,
    JSON.stringify(capa?.transform?.opacity ?? null),
  )
  check('conserva el color de mesa', estado.canvasColor === '#123456')
  check('conserva el formato', estado.format?.width === 1080)

  const fx = capa?.effects?.[0]
  check('conserva el efecto', fx?.type === 'glitch')

  const offset = fx?.params?.offset
  check('el mando de la v1 pasa a `params`', !!offset, JSON.stringify(fx?.params ?? null))
  check('conserva el valor estático', offset?.base === 40)
  check('conserva la sensibilidad', offset?.mod?.amount === 150)
  check(
    'conserva la banda del ecualizador',
    offset?.mod?.band?.low === 60 && offset?.mod?.band?.high === 250,
  )
  check(
    'conserva la respuesta ajustada a mano',
    offset?.mod?.shape?.mode === 'trigger' &&
      offset?.mod?.shape?.gain === 3.5 &&
      offset?.mod?.shape?.threshold === 0.25,
  )

  // El mando que la v2 añadió a 'glitch'.
  const slices = fx?.params?.slices
  check('aparece el mando nuevo del efecto', !!slices)
  check('el mando nuevo entra en su valor neutro', slices?.base === 5)
  check(
    'el mando nuevo entra ESTÁTICO (abrir un proyecto no lo cambia solo)',
    slices?.mod?.amount === 0,
    `amount = ${slices?.mod?.amount}`,
  )

  // --- El documento debe quedar guardado ya en la versión nueva -------------
  await pagina.evaluate(() => window.__store.getState().setCanvasColor('#654321'))
  await pagina.waitForTimeout(1200) // el autoguardado espera 400 ms de calma

  const guardado = await pagina.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('audioreactive', 2)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const registro = await new Promise((resolve, reject) => {
      const tx = db.transaction('projects', 'readonly')
      const req = tx.objectStore('projects').get('pr_test_v1')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    db.close()
    return registro?.doc ?? null
  })

  // Se compara con el número EXACTO y no con "≥ 6" a propósito: es lo que caza
  // haber cambiado la forma del documento sin subir `DOC_VERSION`, que es el
  // fallo que deja a los proyectos guardados sin migrar. Hay que actualizarlo a
  // mano en cada salto de versión, y ese trámite es justo el punto de control.
  check('se reguarda con el número de versión nuevo', guardado?.version === 23)
  // v10: el estado de un mando es una unión discriminada. Un proyecto migrado
  // tiene que reguardarse CON el discriminante puesto — si saliera sin él, el
  // fichero quedaría a medio camino y la próxima carga tendría que adivinarlo.
  check(
    'se reguarda con el tipo de cada mando',
    guardado?.layers?.[0]?.effects?.[0]?.params?.offset?.kind === 'number',
    `salió ${JSON.stringify(guardado?.layers?.[0]?.effects?.[0]?.params?.offset?.kind)}`,
  )
  check(
    'y también en los canales de colocación',
    guardado?.layers?.[0]?.transform?.opacity?.kind === 'number',
  )
  check(
    'se reguarda ya en el esquema multi-parámetro',
    !!guardado?.layers?.[0]?.effects?.[0]?.params?.offset,
  )
  // La v7 añade el pulso y los osciladores: un proyecto viejo tiene que salir
  // reguardado con los dos, o al reabrirlo no habría a qué enganchar un mando.
  check('se reguarda con el pulso de la canción', typeof guardado?.tempo?.bpm === 'number')
  check('se reguarda con al menos un oscilador', (guardado?.lfos?.length ?? 0) >= 1)
  // La v9 añade el auto-gain por sonoridad. Un proyecto viejo tiene que salir
  // reguardado CON el campo: si se perdiera, al reabrirlo volvería a rellenarse
  // por defecto y apagarlo no se recordaría de una sesión a otra.
  check('se reguarda con el ajuste de auto-gain', typeof guardado?.autoGain === 'boolean')

  // --- Limpieza -------------------------------------------------------------
  await pagina.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const req = indexedDB.open('audioreactive', 2)
      req.onsuccess = () => resolve(req.result)
    })
    await new Promise((resolve) => {
      const tx = db.transaction('projects', 'readwrite')
      tx.objectStore('projects').delete('pr_test_v1')
      tx.oncomplete = () => resolve()
    })
    db.close()
    localStorage.removeItem('audioreactive:activeProject:v1')
  })
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  un proyecto de la v1 se abre, se conserva y se reguarda al día')

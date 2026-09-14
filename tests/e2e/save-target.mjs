/**
 * El destino del fichero se elige ANTES de renderizar.
 *
 * No es un detalle cosmético: `showSaveFilePicker` exige una activación del
 * usuario reciente. Si el diálogo se abriera al terminar un render de varios
 * minutos, el navegador lo rechazaría con `SecurityError` y el vídeo se
 * perdería justo en los exports que más cuesta rehacer.
 *
 * El diálogo del sistema no se puede automatizar, así que se sustituye
 * `showSaveFilePicker` por un doble que apunta CUÁNDO se le llama. Lo que se
 * comprueba es el orden y el comportamiento al cancelar, que es lo que puede
 * romperse sin que nadie se entere.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/save-target.mjs 5199
 */

import { chromium } from 'playwright'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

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
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  // Hasta que el proyecto está cargado: su carga pisaría lo que se monte antes.
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })

  // Una capa cualquiera, para que haya algo que exportar.
  await pagina.evaluate(() => {
    const lienzo = document.createElement('canvas')
    lienzo.width = 64
    lienzo.height = 64
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#40e0d0'
    ctx.fillRect(0, 0, 64, 64)
    window.__store.getState().addLayer(lienzo.toDataURL('image/png'), 'test.png', 'image')
  })
  await pagina.waitForTimeout(400)

  // --- Doble del selector, que deja constancia del orden --------------------
  await pagina.evaluate(() => {
    window.__saveLog = []
    window.__saveCancel = false
    window.showSaveFilePicker = async (opciones) => {
      window.__saveLog.push({ evento: 'picker', nombre: opciones?.suggestedName })
      if (window.__saveCancel) {
        const err = new DOMException('cancelado', 'AbortError')
        throw err
      }
      return {
        name: opciones?.suggestedName ?? 'salida',
        createWritable: async () => ({
          write: async (blob) => {
            window.__saveLog.push({ evento: 'write', bytes: blob.size })
          },
          close: async () => {
            window.__saveLog.push({ evento: 'close' })
          },
        }),
      }
    }
    // El render deja su marca en el mismo registro, para poder comparar.
    const engine = window.__engine
    const original = engine.snapshot.bind(engine)
    engine.snapshot = async (...args) => {
      window.__saveLog.push({ evento: 'render' })
      return original(...args)
    }
  })

  // --- Caso 1: guardar un fotograma ----------------------------------------
  await pagina.evaluate(() => {
    window.__saveLog = []
    window.__saveCancel = false
  })
  // Coincidencia EXACTA: desde que existe «Secuencia PNG», un nombre parcial
  // casa con dos botones y Playwright se planta.
  await pagina.getByRole('button', { name: 'PNG', exact: true }).click()
  await pagina.getByRole('button', { name: /Guardar fotograma/ }).click()
  await pagina.waitForFunction(
    () => window.__saveLog.some((e) => e.evento === 'close'),
    null,
    { timeout: 15000 },
  )

  const registro = await pagina.evaluate(() => window.__saveLog)
  const orden = registro.map((e) => e.evento)
  console.log('Guardar un fotograma:')
  check('se pide el destino antes de renderizar', orden.indexOf('picker') < orden.indexOf('render'), orden.join(' → '))
  check('se escribe después de renderizar', orden.indexOf('render') < orden.indexOf('write'), orden.join(' → '))
  check('el fichero tiene contenido', (registro.find((e) => e.evento === 'write')?.bytes ?? 0) > 0)
  check(
    'el nombre propuesto lleva tamaño y extensión',
    /audioreactive-\d+x\d+\.png$/.test(registro[0]?.nombre ?? ''),
    registro[0]?.nombre,
  )

  // --- Caso 2: cancelar el diálogo -----------------------------------------
  await pagina.evaluate(() => {
    window.__saveLog = []
    window.__saveCancel = true
  })
  await pagina.getByRole('button', { name: /Guardar fotograma/ }).click()
  await pagina.waitForTimeout(1200)

  const trasCancelar = await pagina.evaluate(() => ({
    log: window.__saveLog,
    error: document.querySelector('.export-error')?.textContent ?? null,
  }))
  console.log('\nCancelar el diálogo:')
  check(
    'no se renderiza nada',
    !trasCancelar.log.some((e) => e.evento === 'render'),
    trasCancelar.log.map((e) => e.evento).join(' → '),
  )
  check('no se escribe nada', !trasCancelar.log.some((e) => e.evento === 'write'))
  check('no se muestra ningún error (cancelar no es fallar)', trasCancelar.error === null, trasCancelar.error ?? '')
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  el destino se elige antes de exportar y cancelar aborta limpio')

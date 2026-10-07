/**
 * Guardar el proyecto en un `.arproj` no puede fallar en silencio.
 *
 * El caso real (2026-09-28): «⤓ Exportar» abrió el diálogo, el diálogo creó el
 * fichero en disco —vacío, así lo hace Chrome— y la escritura de 1,3 GB no llegó
 * a terminar. La interfaz no decía nada ni al empezar, ni al fallar, ni al
 * acabar: quedó un `PIKOTEO.arproj` de 0 bytes que parecía un guardado bueno.
 *
 * Lo que se exige:
 *   - mientras escribe, se ve que está guardando y cerrar la pestaña pide
 *     confirmación (`beforeunload`);
 *   - si la escritura falla, se dice, y se dice que el proyecto sigue a salvo
 *     en el navegador;
 *   - si el fichero queda más corto que lo que se mandó, también es un fallo;
 *   - si sale bien, se dice con el nombre y el tamaño.
 *
 * El diálogo del sistema no se automatiza: se sustituye `showSaveFilePicker`
 * por un doble con un fallo a elegir.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/arproj-guardar.mjs 5199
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

/** El texto del aviso de guardado del panel de proyectos, o null. */
const aviso = () =>
  pagina.evaluate(() => document.querySelector('.project-save')?.textContent ?? null)

/** Espera a que el guardado deje de estar «Guardando…» y devuelve el aviso. */
async function avisoFinal() {
  await pagina.waitForFunction(
    () => {
      const t = document.querySelector('.project-save')?.textContent ?? ''
      return t !== '' && !/guardando/i.test(t)
    },
    null,
    { timeout: 30000 },
  )
  return aviso()
}

/** Pulsa «Exportar» con el doble configurado en `modo`. */
async function exportar(modo) {
  await pagina.evaluate((m) => {
    window.__modo = m
    window.__escrito = null
  }, modo)
  await pagina.getByRole('button', { name: /Exportar/ }).first().click()
}

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  // --- El doble del diálogo --------------------------------------------------
  //   'falla'   → write() lanza, como una escritura que no termina.
  //   'corto'   → write() «acaba» pero en disco quedan 0 bytes.
  //   'lento'   → write() no vuelve hasta que el test lo suelta.
  //   'bien'    → todo correcto.
  await pagina.evaluate(() => {
    window.showSaveFilePicker = async (opciones) => {
      const modo = window.__modo
      let tam = 0
      return {
        name: opciones?.suggestedName ?? 'salida.arproj',
        getFile: async () => ({ size: modo === 'corto' ? 0 : tam }),
        createWritable: async () => ({
          write: async (blob) => {
            if (modo === 'falla') throw new DOMException('disco', 'NotReadableError')
            if (modo === 'lento') await new Promise((r) => (window.__soltar = r))
            tam = blob.size
            window.__escrito = blob.size
          },
          close: async () => {},
          abort: async () => {},
        }),
      }
    }
  })

  console.log('La escritura falla:')
  await exportar('falla')
  const trasFallo = await avisoFinal()
  check('se avisa de que NO se ha guardado', /no se ha guardado/i.test(trasFallo ?? ''), trasFallo ?? '(nada)')
  check('se dice que el proyecto sigue en el navegador', /navegador/i.test(trasFallo ?? ''), trasFallo ?? '(nada)')

  console.log('\nEl fichero queda vacío:')
  await exportar('corto')
  const trasCorto = await avisoFinal()
  check('un fichero incompleto cuenta como fallo', /no se ha guardado/i.test(trasCorto ?? ''), trasCorto ?? '(nada)')

  console.log('\nMientras escribe:')
  await exportar('lento')
  await pagina.waitForFunction(() => typeof window.__soltar === 'function', null, { timeout: 15000 })
  const durante = await aviso()
  check('se ve que está guardando', /guardando/i.test(durante ?? ''), durante ?? '(nada)')
  const bloqueaCierre = await pagina.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  })
  check('cerrar la pestaña pide confirmación', bloqueaCierre)
  await pagina.evaluate(() => window.__soltar())
  const trasLento = await avisoFinal()
  check('al acabar, se dice que está guardado', /guardado/i.test(trasLento ?? '') && !/no se ha/i.test(trasLento ?? ''), trasLento ?? '(nada)')
  const libre = await pagina.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return !e.defaultPrevented
  })
  check('al acabar, cerrar ya no pide nada', libre)

  console.log('\nTodo bien:')
  await exportar('bien')
  const trasBien = await avisoFinal()
  check('dice el nombre del fichero', /\.arproj/.test(trasBien ?? ''), trasBien ?? '(nada)')
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  guardar el .arproj avisa al empezar, al fallar y al acabar')

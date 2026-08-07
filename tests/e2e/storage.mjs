/**
 * El almacenamiento se pide persistente, y lo que salga se CUENTA.
 *
 * Todo el trabajo vive en IndexedDB, que por defecto el navegador puede vaciar
 * si le aprieta el disco. Aquí se comprueba lo que de verdad importa:
 *
 *   - que se llame a `navigator.storage.persist()` al arrancar;
 *   - que si el navegador CONCEDE, el aviso lo diga y sea tranquilizador;
 *   - que si DENIEGA, el aviso avise de verdad y recomiende exportar — es el
 *     caso en el que callarse sería lo cómodo y lo peor.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/storage.mjs 5199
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

/** Abre la app con `persist()` sustituido para forzar concesión o denegación. */
async function conRespuesta(navegador, concede) {
  const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
  await pagina.addInitScript((concede) => {
    window.__persistLlamado = false
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        persist: async () => {
          window.__persistLlamado = true
          return concede
        },
        persisted: async () => false,
        estimate: async () => ({ usage: 340 * 1024 * 1024, quota: 2 * 1024 * 1024 * 1024 }),
      },
    })
  }, concede)
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForSelector('.storage-note', { timeout: 15000 })
  return pagina
}

const navegador = await chromium.launch()
try {
  // --- El navegador concede -------------------------------------------------
  let pagina = await conRespuesta(navegador, true)
  let llamado = await pagina.evaluate(() => window.__persistLlamado)
  let nota = await pagina.locator('.storage-note').innerText()
  let clase = await pagina.locator('.storage-note').getAttribute('class')

  console.log('Cuando el navegador PROTEGE:')
  check('se pide almacenamiento persistente', llamado)
  check('el aviso sale en verde', clase.includes('ok'), clase)
  check('dice que no lo borrará', /no lo borrará/i.test(nota), nota)
  check('muestra cuánto ocupa', /340 MB/.test(nota), nota)
  await pagina.close()

  // --- El navegador deniega -------------------------------------------------
  pagina = await conRespuesta(navegador, false)
  llamado = await pagina.evaluate(() => window.__persistLlamado)
  nota = await pagina.locator('.storage-note').innerText()
  clase = await pagina.locator('.storage-note').getAttribute('class')

  console.log('\nCuando el navegador NO lo garantiza:')
  check('se pide igualmente', llamado)
  check('el aviso sale como advertencia', clase.includes('warn'), clase)
  check('avisa de que podría borrarlos', /podría borrar/i.test(nota), nota)
  check('recomienda exportar un .arproj', /\.arproj/.test(nota), nota)
  await pagina.close()

  // --- Navegador sin la API -------------------------------------------------
  pagina = await navegador.newPage()
  await pagina.addInitScript(() => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined })
  })
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForSelector('.storage-note', { timeout: 15000 })
  nota = await pagina.locator('.storage-note').innerText()

  console.log('\nNavegador sin la API:')
  check('no revienta y avisa', /no permite proteger/i.test(nota), nota)
  await pagina.close()
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  el almacenamiento se pide persistente y el aviso dice la verdad')

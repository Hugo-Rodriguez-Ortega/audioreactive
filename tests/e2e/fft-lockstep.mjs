/**
 * El analizador en vivo y la FFT offline miden con la MISMA resolución.
 *
 * El espectro se calcula en dos sitios: el `AnalyserNode` para la vista previa
 * y `spectrogramOfMono` para el render offline, escrito expresamente para
 * imitar al primero. Si sus ventanas se separan, cada bin pasa a cubrir un
 * rango de hercios distinto en cada camino — y entonces una banda ajustada a
 * ojo sobre la preview mide OTRA COSA al exportar. El vídeo sale reaccionando
 * distinto a lo que viste, sin un solo error por consola, y te enteras al
 * abrirlo.
 *
 * En el código ya no pueden divergir: `audio.ts` importa `FFT_SIZE` de `fft.ts`
 * en vez de repetir el número. Lo que este test añade es lo que un import no
 * puede garantizar — que el NAVEGADOR haya aceptado ese tamaño. `fftSize` solo
 * admite potencias de dos dentro de un rango, y ante un valor que no le vale
 * el navegador lo ajusta por su cuenta, sin lanzar nada.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/fft-lockstep.mjs 5199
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
  await pagina.waitForFunction(() => !!window.__store && !!window.__fft, null, { timeout: 15000 })

  const medida = await pagina.evaluate(() => ({
    vivo: window.__audio.binCount,
    offline: window.__fft.BINS,
    ventana: window.__fft.FFT_SIZE,
    rate: window.__audio.sampleRate,
  }))

  check(
    'el analizador tiene los mismos bins que la FFT offline',
    medida.vivo === medida.offline,
    `en vivo ${medida.vivo}, offline ${medida.offline}`,
  )

  check(
    'el navegador aceptó la ventana pedida',
    medida.vivo * 2 === medida.ventana,
    `pidió ${medida.ventana}, quedó en ${medida.vivo * 2}`,
  )

  // La resolución que de verdad importa, dicha en hercios: es el número que
  // decide si un bombo y un bajo se pueden separar o no.
  const hzPorBin = medida.rate / 2 / medida.vivo
  check(
    `cada bin cubre ${hzPorBin.toFixed(1)} Hz, suficiente para separar graves`,
    hzPorBin < 15,
    `${hzPorBin.toFixed(1)} Hz por bin: un bombo y un bajo vuelven a caer juntos`,
  )
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  vivo y offline miden con la misma ventana')

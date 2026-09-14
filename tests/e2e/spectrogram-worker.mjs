/**
 * El worker da EXACTAMENTE los mismos bytes que la FFT del hilo principal.
 *
 * De esto cuelga el render offline entero. El espectrograma decide cuánto se
 * mueve cada mando en cada fotograma del vídeo exportado, así que si el worker
 * se desviara aunque fuera un bit, el export dejaría de coincidir con lo que se
 * ajustó mirando la preview — y dos exports del mismo proyecto podrían no
 * coincidir entre sí. Es el tipo de fallo que no da ningún error y solo se ve
 * abriendo el vídeo terminado.
 *
 * No basta con que "se parezca": se comparan los bytes uno a uno. El worker
 * importa la MISMA función que el hilo principal justamente para que esto sea
 * cierto por construcción; el test vigila que siga siéndolo.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/spectrogram-worker.mjs 5199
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
  await pagina.waitForFunction(() => !!window.__store && !!window.__spectrogram, null, {
    timeout: 15000,
  })

  // --- Una pista de verdad, con contenido que cambia a lo largo del tiempo --
  // Un tono fijo daría un espectrograma casi constante, y entonces comparar
  // filas no probaría gran cosa: casi cualquier desfase pasaría. Con un barrido
  // de frecuencia cada fila es distinta de la anterior.
  await pagina.evaluate(async () => {
    const sr = 44100
    const segundos = 20 // más de los 15 s del troceo que había antes
    const n = sr * segundos
    const buf = new ArrayBuffer(44 + n * 2)
    const dv = new DataView(buf)
    const escribir = (off, texto) => {
      for (let i = 0; i < texto.length; i++) dv.setUint8(off + i, texto.charCodeAt(i))
    }
    escribir(0, 'RIFF')
    dv.setUint32(4, 36 + n * 2, true)
    escribir(8, 'WAVEfmt ')
    dv.setUint32(16, 16, true)
    dv.setUint16(20, 1, true)
    dv.setUint16(22, 1, true)
    dv.setUint32(24, sr, true)
    dv.setUint32(28, sr * 2, true)
    dv.setUint16(32, 2, true)
    dv.setUint16(34, 16, true)
    escribir(36, 'data')
    dv.setUint32(40, n * 2, true)
    let fase = 0
    for (let i = 0; i < n; i++) {
      const hz = 80 + (i / n) * 4000 // barrido de 80 Hz a 4 kHz
      fase += (2 * Math.PI * hz) / sr
      dv.setInt16(44 + i * 2, Math.sin(fase) * 29000, true)
    }
    window.__audio.loadFile(new Blob([buf], { type: 'audio/wav' }))
    for (let i = 0; i < 100; i++) {
      if (window.__store.getState().duration > 19) return
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('el WAV no publicó su duración')
  })

  const comparar = async (start, end, fps) =>
    pagina.evaluate(
      async ([start, end, fps]) => {
        const buffer = await window.__audio.decode()
        // El hilo principal, a mano: la referencia contra la que se compara.
        // Lleva la MISMA corrección de sonoridad que el cliente le pasa al
        // worker; si el desplazamiento de la ventana no viajara igual por los
        // dos caminos, esta comparación lo cazaría.
        const offsetDb = window.__audio.autoGainDb
        const mono = window.__fft.toMono(buffer)
        const esperado = window.__fft.spectrogramOfMono(
          mono,
          buffer.sampleRate,
          start,
          end,
          fps,
          offsetDb,
        )
        const obtenido = await window.__spectrogram.rows(start, end, fps)

        if (esperado.length !== obtenido.length) {
          return { ok: false, motivo: `${obtenido.length} filas, se esperaban ${esperado.length}` }
        }
        for (let f = 0; f < esperado.length; f++) {
          if (esperado[f].length !== obtenido[f].length) {
            return { ok: false, motivo: `la fila ${f} mide ${obtenido[f].length}` }
          }
          for (let i = 0; i < esperado[f].length; i++) {
            if (esperado[f][i] !== obtenido[f][i]) {
              return {
                ok: false,
                motivo: `fila ${f}, bin ${i}: ${obtenido[f][i]} en vez de ${esperado[f][i]}`,
              }
            }
          }
        }
        return { ok: true, filas: esperado.length }
      },
      [start, end, fps],
    )

  // Un rango corto, como el del arrastre de la cabeza.
  const corto = await comparar(3, 4.5, 60)
  check(`rango corto idéntico byte a byte (${corto.filas ?? 0} filas)`, corto.ok, corto.motivo)

  // Y el rango entero, que es el del export. Cruza de largo los 15 s en los que
  // el análisis se troceaba antes: si aquellas costuras hubieran dejado algún
  // rastro en el resultado, aparecería justo aquí.
  const largo = await comparar(0, 20, 30)
  check(`la pista entera, idéntica byte a byte (${largo.filas ?? 0} filas)`, largo.ok, largo.motivo)

  // Dos peticiones seguidas dan lo mismo: el worker guarda las muestras entre
  // llamadas, así que un estado mal reiniciado se vería aquí y no en la primera.
  const repetido = await pagina.evaluate(async () => {
    const a = await window.__spectrogram.rows(2, 3, 60)
    const b = await window.__spectrogram.rows(2, 3, 60)
    if (a.length !== b.length) return false
    for (let f = 0; f < a.length; f++) {
      for (let i = 0; i < a[f].length; i++) if (a[f][i] !== b[f][i]) return false
    }
    return true
  })
  check('dos análisis del mismo rango dan lo mismo', repetido)

  await pagina.evaluate(() => window.__audio.clear())
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  el worker calcula lo mismo que el hilo principal')

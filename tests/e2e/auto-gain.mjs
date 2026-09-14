/**
 * Un preset ajustado con un tema tiene que funcionar con el siguiente.
 *
 * Es la promesa entera del auto-gain, y hasta ahora no se cumplía: la señal que
 * mueve los efectos salía directamente de lo alto que viniera el máster, así que
 * al cambiar de canción había que retocar la ganancia de TODOS los controles. Lo
 * que se iguala es cuánto reaccionan los efectos, nunca el volumen al que suena
 * la música.
 *
 * Se comprueba con la misma señal grabada a dos volúmenes: la energía corregida
 * tiene que salir casi igual, y la de antes de corregir muy distinta — si las
 * dos salieran iguales, el test estaría pasando porque no mide nada.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/auto-gain.mjs 5199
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

  /**
   * Carga una señal de prueba a la amplitud pedida y devuelve, para el mismo
   * instante, la energía con corrección y sin ella.
   */
  const medir = (amplitud) =>
    pagina.evaluate(async (amplitud) => {
      const sr = 44100
      const segundos = 6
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
      // Mezcla de un grave y un medio: más parecido a música que un tono suelto,
      // y hace trabajar de verdad a la ponderación de la medida.
      for (let i = 0; i < n; i++) {
        const v =
          amplitud *
          (0.6 * Math.sin((2 * Math.PI * 80 * i) / sr) + 0.4 * Math.sin((2 * Math.PI * 900 * i) / sr))
        dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32000, true)
      }

      window.__audio.loadFile(new Blob([buf], { type: 'audio/wav' }))
      for (let i = 0; i < 100; i++) {
        if (window.__store.getState().duration > 5) break
        await new Promise((r) => setTimeout(r, 100))
      }

      // La medida de sonoridad se lanza sola al cargar, pero es asíncrona.
      let correccion = 0
      for (let i = 0; i < 150; i++) {
        correccion = window.__audio.autoGainDb
        if (correccion !== 0) break
        await new Promise((r) => setTimeout(r, 100))
      }

      // Se mide sobre la banda donde de verdad está el sonido (60-1000 Hz), que es
      // lo que haria un usuario. Sobre 20-20000 la media se llena de bins vacios
      // que aplastan cualquier diferencia y el test dejaria de distinguir nada.
      // El espectro de un instante concreto de ESA pista, por el camino offline.
      // La corrección va DENTRO del análisis (desplaza la ventana de
      // decibelios), así que para tener la versión sin corregir hay que volver a
      // pedir el espectro con la corrección a cero, no retocar el resultado.
      const energiaDe = (filas) => {
        window.__audio.setFrozenSpectrum(filas[0], window.__audio.sampleRate)
        try {
          return window.__audio.getEnergy(60, 1000)
        } finally {
          window.__audio.setFrozenSpectrum(null)
        }
      }

      const conCorreccion = energiaDe(await window.__spectrogram.rows(3, 3.1, 10))
      window.__audio.setAutoGainDb(0)
      const sinCorreccion = energiaDe(await window.__spectrogram.rows(3, 3.1, 10))
      window.__audio.setAutoGainDb(correccion)

      return { correccion, conCorreccion, sinCorreccion }
    }, amplitud)

  const fuerte = await medir(0.9)
  const flojo = await medir(0.25)

  check(
    'cada pista recibe una corrección distinta',
    fuerte.correccion !== 0 && flojo.correccion !== 0 && flojo.correccion > fuerte.correccion,
    `fuerte ${fuerte.correccion.toFixed(1)} dB, flojo ${flojo.correccion.toFixed(1)} dB`,
  )

  // Sin corregir, las dos señales son claramente distintas: es lo que obligaba a
  // retocar los presets al cambiar de tema.
  //
  // El listón se pone en proporción a la PROPIA señal en vez de en un número
  // suelto. Un umbral absoluto habría que reajustarlo cada vez que cambie algo
  // del análisis, y reajustar el listón de un test hasta que pase es la manera
  // de acabar sin test.
  const brecha = Math.abs(fuerte.sinCorreccion - flojo.sinCorreccion)
  const minimo = 0.2 * Math.min(fuerte.sinCorreccion, flojo.sinCorreccion)
  check(
    'sin corregir, las dos pistas dan señales muy distintas',
    brecha > minimo,
    `${brecha.toFixed(3)} de diferencia sobre señales de ~${flojo.sinCorreccion.toFixed(3)}: muy poco para probar nada`,
  )

  // Y corregidas coinciden. Medido: 0,281 contra 0,281 — la diferencia que queda
  // está tres órdenes de magnitud por debajo de la que había.
  const restante = Math.abs(fuerte.conCorreccion - flojo.conCorreccion)
  check(
    'corregidas, las dos pistas mueven los efectos igual',
    restante < brecha / 10,
    `queda ${restante.toFixed(4)} frente a ${brecha.toFixed(4)} sin corregir`,
  )

  // --- El ajuste se ve y se puede apagar ---------------------------------
  // Un ajuste que cambia el resultado y no se puede ni ver ni desactivar es
  // indistinguible de un fallo: el usuario nota que los efectos reaccionan
  // distinto y no tiene forma de saber por qué.
  const enPantalla = await pagina.evaluate(() => {
    const p = [...document.querySelectorAll('p')].find((el) => el.textContent?.includes('LUFS'))
    return p?.textContent ?? null
  })
  check(
    'la sonoridad medida y la corrección se enseñan',
    !!enPantalla && /LUFS/.test(enPantalla) && /dB/.test(enPantalla),
    enPantalla ? `dice: ${enPantalla}` : 'no aparece por ninguna parte',
  )

  const apagado = await pagina.evaluate(async () => {
    window.__store.getState().setAutoGain(false)
    await new Promise((r) => setTimeout(r, 300))
    return {
      correccion: window.__audio.autoGainDb,
      texto:
        [...document.querySelectorAll('p')].find((el) => el.textContent?.includes('LUFS'))
          ?.textContent ?? '',
    }
  })
  check('apagarlo deja de corregir', apagado.correccion === 0, `sigue en ${apagado.correccion}`)
  check(
    'y la interfaz lo dice',
    apagado.texto.includes('sin corregir'),
    `dice: ${apagado.texto}`,
  )

  const encendido = await pagina.evaluate(async () => {
    window.__store.getState().setAutoGain(true)
    await new Promise((r) => setTimeout(r, 300))
    return window.__audio.autoGainDb
  })
  check('volver a encenderlo restaura la corrección', encendido !== 0, `quedó en ${encendido}`)

  // El ajuste viaja en el DOCUMENTO, no en las preferencias de la máquina: si
  // dependiera del ordenador, el mismo proyecto exportaría vídeos distintos en
  // dos sitios.
  check(
    'el ajuste forma parte del documento',
    await pagina.evaluate(() => typeof window.__store.getState().autoGain === 'boolean'),
  )

  await pagina.evaluate(() => window.__audio.clear())

  check(
    'al quitar la pista la corrección vuelve a cero',
    (await pagina.evaluate(() => window.__audio.autoGainDb)) === 0,
  )
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  dos temas de volumen distinto mueven los efectos igual')

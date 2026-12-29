/**
 * La secuencia PNG sale idéntica al render del vídeo, fotograma a fotograma.
 *
 * Es lo primero que se pide para meter esto en After Effects o Resolve. Por
 * dentro reutiliza el MISMO bucle determinista que el vídeo —mismo
 * espectrograma, mismos instantes de canción, mismos mapas de tiempo—, y esa
 * igualdad es justo lo que hay que vigilar: dos bucles distintos acabarían
 * dando dos resultados distintos, y descubrirlo costaría comparar un vídeo con
 * una secuencia fotograma a fotograma con el ojo.
 *
 * Se comprueba además la numeración, que parece cosmética y no lo es: con menos
 * dígitos de los debidos, el explorador ordena el 10 antes que el 2 y la
 * secuencia entra desordenada en el montaje.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/secuencia-png.mjs 5199
 */

import { chromium } from 'playwright'
import { createHash } from 'node:crypto'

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
  await pagina.waitForFunction(() => !!window.__store && !!window.__engine, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  // Escena con audio: la secuencia recorre el fragmento, así que necesita pista.
  await pagina.evaluate(async () => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))

    const lienzo = document.createElement('canvas')
    lienzo.width = 128
    lienzo.height = 128
    const ctx = lienzo.getContext('2d')
    const grad = ctx.createLinearGradient(0, 0, 128, 128)
    grad.addColorStop(0, '#ff0055')
    grad.addColorStop(1, '#22ddff')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 128, 128)

    store.setState({ format: { id: 'test', label: 'test', width: 160, height: 160 } })
    store.getState().addLayer(lienzo.toDataURL('image/png'), 'seq.png', 'image')

    const mando = (base, amount) => ({
      base,
      mod: {
        kind: 'audio',
        amount,
        band: { low: 20, high: 20000 },
        shape: { mode: 'follow', gain: 1, attack: 20, release: 180, curve: 1, threshold: 0 },
      },
    })
    // Un efecto MODULADO: si el fotograma no cambiara con el sonido, comparar
    // secuencia contra vídeo no probaría que los instantes coinciden.
    store.getState().applyChain([
      { id: 'fxS', type: 'pixelate', params: { size: mando(4, 60) } },
    ])

    // WAV de 2 s con un barrido: cada fotograma distinto del anterior.
    const sr = 44100
    const n = sr * 2
    const buf = new ArrayBuffer(44 + n * 2)
    const dv = new DataView(buf)
    const w = (o, t) => {
      for (let i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i))
    }
    w(0, 'RIFF')
    dv.setUint32(4, 36 + n * 2, true)
    w(8, 'WAVEfmt ')
    dv.setUint32(16, 16, true)
    dv.setUint16(20, 1, true)
    dv.setUint16(22, 1, true)
    dv.setUint32(24, sr, true)
    dv.setUint32(28, sr * 2, true)
    dv.setUint16(32, 2, true)
    dv.setUint16(34, 16, true)
    w(36, 'data')
    dv.setUint32(40, n * 2, true)
    let fase = 0
    for (let i = 0; i < n; i++) {
      fase += (2 * Math.PI * (100 + (i / n) * 3000)) / sr
      dv.setInt16(44 + i * 2, Math.sin(fase) * 29000, true)
    }
    window.__audio.loadFile(new Blob([buf], { type: 'audio/wav' }))
    for (let i = 0; i < 100; i++) {
      if (window.__store.getState().duration > 1.9) return
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('el WAV no publicó su duración')
  })
  await pagina.waitForTimeout(600)

  // Carpeta de mentira: se queda con lo que le escriban, para poder mirarlo.
  const resultado = await pagina.evaluate(async () => {
    const escritos = []
    const carpeta = {
      folderName: 'prueba',
      async writeFrame(fileName, blob) {
        const buf = new Uint8Array(await blob.arrayBuffer())
        escritos.push({ fileName, bytes: Array.from(buf) })
      },
    }
    const total = await window.__exportar.secuencia({
      range: { start: 0, end: 0.5 },
      fps: 10,
      scale: 1,
      baseName: 'prueba',
      target: carpeta,
      onStage: () => {},
      onProgress: () => {},
      isCancelled: () => false,
    })
    return { total, escritos }
  })

  check('escribe un fichero por fotograma', resultado.escritos.length === 5, `${resultado.escritos.length}`)
  check('y devuelve cuántos escribió', resultado.total === 5, `${resultado.total}`)

  const nombres = resultado.escritos.map((e) => e.fileName)
  check(
    'los nombres van numerados con ceros a la izquierda',
    nombres[0] === 'prueba_0001.png' && nombres[4] === 'prueba_0005.png',
    JSON.stringify(nombres),
  )
  check(
    'y ordenan igual alfabéticamente que por número',
    JSON.stringify([...nombres].sort()) === JSON.stringify(nombres),
    'el explorador los metería desordenados en el montaje',
  )

  const png = (e) => Buffer.from(e.bytes)
  check(
    'son PNG de verdad',
    png(resultado.escritos[0]).subarray(1, 4).toString() === 'PNG',
    'la cabecera no es la de un PNG',
  )

  const hashes = resultado.escritos.map((e) => createHash('sha256').update(png(e)).digest('hex'))
  check(
    'los fotogramas no son todos iguales',
    new Set(hashes).size > 1,
    'la modulación no llegó: el render no avanza con el sonido',
  )

  // --- Lo que de verdad importa: mismo píxel que el vídeo -----------------
  const delRender = await pagina.evaluate(async () => {
    const engine = window.__engine
    const filas = await window.__spectrogram.rows(0, 0.5, 10)
    // La MISMA frecuencia que usa el exportador: la del buffer decodificado.
    const rate = (await window.__audio.decode()).sampleRate
    const dt = 1 / 10
    engine.beginOffline(1, 0)
    try {
      window.__audio.setFrozenSpectrum(filas[0], rate)
      await engine.timeMapsReady()
      engine.warmUp()
      engine.rewindOffline(0)
      const salida = []
      for (let i = 0; i < filas.length; i++) {
        window.__audio.setFrozenSpectrum(filas[i], rate)
        await engine.seekVideos(i * dt)
        engine.renderFrame(dt, i * dt)
        // Por `toBlob`, el MISMO camino que usa el exportador: `toDataURL` es
        // otro codificador de PNG y daría bytes distintos con los mismos
        // píxeles, que es una diferencia del test y no del render.
        const blob = await new Promise((r) => engine.app.canvas.toBlob(r, 'image/png'))
        salida.push(Array.from(new Uint8Array(await blob.arrayBuffer())))
      }
      return salida
    } finally {
      window.__audio.setFrozenSpectrum(null)
      engine.endOffline()
    }
  })

  const hashesRender = delRender.map((d) =>
    createHash('sha256').update(Buffer.from(d)).digest('hex'),
  )
  check(
    'cada fotograma de la secuencia es el MISMO que el del render',
    JSON.stringify(hashes) === JSON.stringify(hashesRender),
    'la secuencia y el vídeo se han separado: son dos bucles distintos',
  )

  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))
    window.__audio.clear()
  })
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  la secuencia PNG sale igual que el render del vídeo')

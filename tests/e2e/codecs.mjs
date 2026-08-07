/**
 * Solo se ofrece lo que esta máquina puede codificar DE VERDAD, y funciona.
 *
 * La tentación era leer la lista de códecs que el contenedor sabe empaquetar
 * (`mediabunny` declara avc, hevc, vp9, av1, vp8 y prores) y enseñarla tal cual.
 * Sería mentir: el contenedor solo pone el sobre, quien codifica es el
 * navegador, y ahí Chrome no hace ProRes y casi nunca HEVC. Se le pregunta con
 * `VideoEncoder.isConfigSupported` y se ofrece lo que conteste.
 *
 * Preguntar no basta, porque una respuesta afirmativa tampoco garantiza que el
 * camino entero funcione: el contenedor tiene que aceptar ese códec y el códec
 * de audio que le acompaña (AAC no va en WebM; ahí toca Opus). Así que aquí se
 * exporta un fragmento de verdad con CADA códec ofrecido y se comprueba que sale
 * un fichero con su firma correcta.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/codecs.mjs 5199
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
  await pagina.waitForFunction(() => !!window.__store && !!window.__engine, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, {
    timeout: 15000,
  })

  const codecs = await pagina.evaluate(() => window.__exportar.codecs())
  check(`hay al menos un códec disponible (${codecs.map((c) => c.id).join(', ')})`, codecs.length > 0)
  check(
    'H.264 siempre está: es el mínimo común',
    codecs.some((c) => c.id === 'avc'),
  )
  // No se exige que HEVC falte —algún día Chrome podría codificarlo— pero sí que
  // la lista salga de preguntar y no de una tabla escrita a mano: si apareciera
  // un códec que el navegador rechaza, el export de abajo lo cazaría.

  // Escena mínima con audio: `exportVideoOffline` recorre el fragmento.
  await pagina.evaluate(async () => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))

    const lienzo = document.createElement('canvas')
    lienzo.width = 64
    lienzo.height = 64
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#66ddaa'
    ctx.fillRect(0, 0, 64, 64)
    store.setState({ format: { id: 'test', label: 'test', width: 160, height: 160 } })
    store.getState().addLayer(lienzo.toDataURL('image/png'), 'codec.png', 'image')

    const sr = 44100
    const n = sr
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
    for (let i = 0; i < n; i++) {
      dv.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 440 * i) / sr) * 25000, true)
    }
    window.__audio.loadFile(new Blob([buf], { type: 'audio/wav' }))
    for (let i = 0; i < 100; i++) {
      if (window.__store.getState().duration > 0.9) return
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error('el WAV no publicó su duración')
  })
  await pagina.waitForTimeout(700)

  for (const c of codecs) {
    const r = await pagina.evaluate(async (codec) => {
      try {
        const blob = await window.__exportar.video({
          range: { start: 0, end: 0.4 },
          fps: 10,
          withAudio: true,
          scale: 1,
          bitrate: 2_000_000,
          codec,
          onStage: () => {},
          onProgress: () => {},
          isCancelled: () => false,
        })
        if (!blob) return { error: 'no devolvió fichero' }
        const cab = new Uint8Array(await blob.slice(0, 16).arrayBuffer())
        return { tipo: blob.type, bytes: blob.size, cabecera: Array.from(cab) }
      } catch (e) {
        return { error: String(e?.message ?? e) }
      }
    }, c)

    if (r.error) {
      check(`${c.label} (${c.container}) exporta`, false, r.error)
      continue
    }

    // Firma del contenedor: un WebM empieza por EBML (0x1A45DFA3) y un MP4
    // lleva 'ftyp' en el byte 4. Comprobar solo el tamaño dejaría pasar un
    // fichero con la extensión equivocada, que es justo lo que rompe al abrirlo.
    const esWebm = r.cabecera[0] === 0x1a && r.cabecera[1] === 0x45
    const esMp4 = String.fromCharCode(...r.cabecera.slice(4, 8)) === 'ftyp'
    const correcto = c.container === 'webm' ? esWebm : esMp4

    check(
      `${c.label} exporta un ${c.container.toUpperCase()} de verdad (${Math.round(r.bytes / 1024)} KB)`,
      r.bytes > 1000 && correcto,
      `tipo ${r.tipo}, cabecera ${r.cabecera.slice(0, 8).join(',')}`,
    )
  }

  const alfa = await pagina.evaluate(() => window.__exportar.alfa())
  console.log(
    `  --    vídeo con transparencia: ${alfa ? 'disponible' : 'NO disponible en este navegador (se usa la secuencia PNG)'}`,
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
console.log('\nPASS  cada códec ofrecido produce un fichero válido')

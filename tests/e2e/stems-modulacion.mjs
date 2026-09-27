/**
 * Un mando que escucha UN instrumento (paso 3 de los stems, 2026-09-26).
 *
 * Lo que se vigila:
 *  - que el selector «Lo mueve» ofrece los cuatro instrumentos y elegir uno lo
 *    guarda en la modulación sin perder la banda;
 *  - que el motor lee la señal de la tabla del stem, no del analizador de la
 *    mezcla: con el mismo tema, el mismo mando da otra curva;
 *  - que es DETERMINISTA: dos pasadas del render offline sobre los mismos
 *    instantes dan exactamente los mismos niveles (lo que exige el export);
 *  - que el export espera a las tablas (`stemsReady`) en vez de empezar con el
 *    mando quieto.
 *
 * La CALIDAD de la separación no se juzga aquí: con una señal sintética el
 * modelo reparte como quiere. Por eso no se afirma a qué instrumento va el bombo,
 * solo que alguno lo recibe y que la curva no es la de la mezcla.
 *
 * Necesita los cuatro `.onnx` en `public/modelos/stems/` (ver `docs/SPIKE-STEMS.md`).
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/stems-modulacion.mjs 5199
 */

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

/** Seis segundos: un bombo de 60 Hz cada medio segundo sobre un tono de 3 kHz. */
function escribirWav(ruta, segundos) {
  const sr = 44100
  const n = sr * segundos
  const buf = Buffer.alloc(44 + n * 4)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + n * 4, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(2, 22)
  buf.writeUInt32LE(sr, 24)
  buf.writeUInt32LE(sr * 4, 28)
  buf.writeUInt16LE(4, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const golpe = Math.exp(-(t % 0.5) * 18) * Math.sin(2 * Math.PI * 60 * t)
    const v = 0.6 * golpe + 0.15 * Math.sin(2 * Math.PI * 3000 * t)
    const m = Math.round(Math.max(-1, Math.min(1, v)) * 32000)
    buf.writeInt16LE(m, 44 + i * 4)
    buf.writeInt16LE(m, 46 + i * 4)
  }
  writeFileSync(ruta, buf)
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId && !!window.__engine, null, {
    timeout: 15000,
  })

  // Sin caché de una pasada anterior: lo que se prueba es la separación de verdad.
  await pagina.evaluate(
    () =>
      new Promise((ok) => {
        const r = indexedDB.deleteDatabase('audioreactive-stems')
        r.onsuccess = r.onerror = r.onblocked = () => ok()
      }),
  )

  const dir = mkdtempSync(join(tmpdir(), 'stems-mod-'))
  escribirWav(join(dir, 'golpes.wav'), 6)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'golpes.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 5, null, { timeout: 15000 })

  // Una capa con un efecto cuyo mando escucha el sonido, con respuesta rápida.
  await pagina.evaluate(() => {
    const store = window.__store
    store.getState().layers.slice().forEach((n) => store.getState().removeNode(n.id))
    const lienzo = document.createElement('canvas')
    lienzo.width = 64
    lienzo.height = 64
    lienzo.getContext('2d').fillRect(0, 0, 64, 64)
    store.setState({ format: { id: 'test', label: 'test', width: 160, height: 160 } })
    store.getState().addLayer(lienzo.toDataURL('image/png'), 'capa.png', 'image')
    store.getState().applyChain([
      {
        id: 'fxS',
        type: 'pixelate',
        params: {
          size: {
            kind: 'number',
            base: 2,
            mod: {
              kind: 'audio',
              amount: 100,
              band: { low: 20, high: 20000 },
              shape: { mode: 'follow', gain: 1, attack: 5, release: 60, curve: 1, threshold: 0 },
            },
          },
        },
      },
    ])
  })
  await pagina.waitForTimeout(500)

  // --- 1· El selector ofrece los instrumentos y guarda la elección ---------
  // La tarjeta del efecto nace plegada: se abre por su nombre.
  const nombre = pagina.locator('.effect-card .effect-name-btn').first()
  await nombre.waitFor({ timeout: 10000 })
  if ((await pagina.locator('.effect-card select.source-select').count()) === 0) await nombre.click()
  const selector = pagina.locator('.effect-card select.source-select').first()
  await selector.waitFor({ timeout: 10000 })
  const opciones = await selector.locator('option').allTextContents()
  check(
    '«Lo mueve» ofrece los cuatro instrumentos',
    ['Batería', 'Bajo', 'Voz', 'Resto'].every((o) => opciones.includes(o)),
    opciones.join(', '),
  )

  // Una banda distinta de la de fábrica, para ver que sobrevive al cambio.
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    const fx = s.layers[0].effects[0]
    s.setParamBand(fx.id, 'size', { low: 30, high: 200 }, false)
  })
  await selector.selectOption('audio:drums')
  const tras = await pagina.evaluate(() => window.__store.getState().layers[0].effects[0].params.size.mod)
  check('elegir «Batería» lo guarda en la modulación', tras.kind === 'audio' && tras.stem === 'drums', JSON.stringify(tras))
  check(
    'y la banda se conserva',
    tras.band?.low === 30 && tras.band?.high === 200,
    JSON.stringify(tras.band),
  )
  check(
    'el panel explica que hace falta separar',
    await pagina.locator('text=/separar la canción|Separando la canción|Escucha solo/').first().isVisible(),
  )

  // --- 2· El export espera a las tablas ---------------------------------------
  const inicio = Date.now()
  await pagina.evaluate(() => window.__engine.stemsReady())
  console.log(`   tablas listas en ${((Date.now() - inicio) / 1000).toFixed(1)} s`)
  check('la separación terminó', await pagina.evaluate(() => window.__stems.estado.fase === 'lista'))
  check(
    'el panel dice que ya escucha el instrumento',
    await pagina.locator('text=/Escucha solo batería/').first().isVisible({ timeout: 5000 }),
  )

  /**
   * Los niveles del mando en 90 instantes del render offline, con la fuente
   * indicada. Es el camino del export: lo que sale aquí es lo que va al vídeo.
   */
  const curva = (stem) =>
    pagina.evaluate(async (st) => {
      const s = window.__store.getState()
      const fx = s.layers[0].effects[0]
      s.setParamSource(fx.id, 'size', st ? { kind: 'audio', stem: st } : { kind: 'audio' })
      await window.__engine.stemsReady()
      const id = window.__store.getState().layers[0].effects[0].id
      const clave = `${id}:size`
      const engine = window.__engine
      // The same history before every pass: `previewAt` clears the envelopes
      // and warms them up from the same instant, so two passes start equal.
      await engine.previewAt(0.5)
      engine.beginOffline(1, 0)
      const salida = []
      try {
        for (let i = 0; i < 90; i++) {
          window.__audio.setFrozenSpectrum(new Uint8Array(window.__audio.binCount), 44100)
          engine.renderFrame(1 / 30, 0.5 + i / 30)
          salida.push(window.__niveles.get(clave) ?? 0)
        }
      } finally {
        window.__audio.setFrozenSpectrum(null)
        engine.endOffline()
      }
      return salida
    }, stem)

  // --- 3· Lee el stem, no la mezcla --------------------------------------------
  // La mezcla, impuesta en silencio: da cero. Cualquier nivel que aparezca con
  // un instrumento viene por fuerza de su tabla.
  const mezcla = await curva(null)
  // The first frames still carry the warm-up's real mix and fall with the
  // release (60 ms): after half a second it has to be still.
  check(
    'con la mezcla en silencio impuesto, el mando se queda quieto',
    Math.max(...mezcla.slice(15)) < 1e-3,
    `máximo ${Math.max(...mezcla.slice(15))}`,
  )

  const porStem = {}
  for (const st of ['drums', 'bass', 'vocals', 'other']) porStem[st] = await curva(st)
  const picos = Object.fromEntries(Object.entries(porStem).map(([k, v]) => [k, Math.max(...v)]))
  console.log('   picos por instrumento:', JSON.stringify(Object.fromEntries(Object.entries(picos).map(([k, v]) => [k, +v.toFixed(3)]))))
  check(
    'algún instrumento mueve el mando aunque la mezcla impuesta esté en silencio',
    Math.max(...Object.values(picos)) > 0.05,
  )

  // --- 4· Determinista ------------------------------------------------------------
  const mejor = Object.entries(picos).sort((a, b) => b[1] - a[1])[0][0]
  const otraVez = await curva(mejor)
  check(
    'dos pasadas dan exactamente los mismos niveles',
    otraVez.every((v, i) => v === porStem[mejor][i]),
  )

  // --- 5· Sigue al golpe: más nivel justo tras cada bombo que antes del siguiente
  const c = porStem[mejor]
  // Instantes 0.5 + i/30: los bombos caen en i = 0, 15, 30, 45, 60, 75.
  const enGolpe = [0, 15, 30, 45, 60, 75].map((i) => Math.max(...c.slice(i, i + 4)))
  const antes = [12, 27, 42, 57, 72, 87].map((i) => c[i])
  const media = (a) => a.reduce((x, y) => x + y, 0) / a.length
  check(
    `la curva de «${mejor}» late con el bombo`,
    media(enGolpe) > media(antes) * 1.2,
    `en golpe ${media(enGolpe).toFixed(3)}, antes del siguiente ${media(antes).toFixed(3)}`,
  )
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\n${fallos.length} fallo(s)`)
  process.exit(1)
}
console.log('\nstems-modulacion: todo bien')

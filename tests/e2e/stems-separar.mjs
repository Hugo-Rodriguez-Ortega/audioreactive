/**
 * Separar en pistas, de punta a punta y con los modelos de verdad.
 *
 * Lo que se vigila es que el camino entero funcione en el navegador: el
 * aislamiento entre orígenes, el worker con onnxruntime en WASM, el remuestreo a
 * 44,1 kHz, la entrega al worker de espectrograma y la escucha. La CALIDAD de la
 * separación no se puede juzgar aquí — eso lo hace Hugo con sus temas.
 *
 * Necesita los cuatro `.onnx` en `public/modelos/stems/` (fuera de Git, ver
 * `docs/SPIKE-STEMS.md`). Tarda: la primera vez carga los cuatro modelos.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/stems-separar.mjs 5199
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

/**
 * Ocho segundos en estéreo a 48 kHz: un bombo de 60 Hz cada medio segundo y un
 * tono de 3 kHz de fondo. A 48 kHz a propósito, para que el remuestreo a la tasa
 * del modelo tenga trabajo sea cual sea la del contexto de la máquina.
 */
function escribirWav(ruta, segundos) {
  const sr = 48000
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
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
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

  check(
    'la página está aislada (hilos para WASM)',
    await pagina.evaluate(() => self.crossOriginIsolated),
  )

  const dir = mkdtempSync(join(tmpdir(), 'stems-'))
  escribirWav(join(dir, 'prueba.wav'), 8)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'prueba.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 7, null, {
    timeout: 15000,
  })

  const boton = pagina.getByRole('button', { name: 'Separar batería, bajo, voz y resto' })
  check('el botón de separar sale con un tema cargado', await boton.isVisible())

  const inicio = Date.now()
  await boton.click()
  // Mientras separa, la barra de progreso.
  await pagina.waitForSelector('text=/Separando…/', { timeout: 10000 })
  check('enseña el progreso mientras separa', true)

  await pagina.waitForSelector('.stem-grid button', { timeout: 240000 })
  console.log(`   separado en ${((Date.now() - inicio) / 1000).toFixed(1)} s`)

  const pistas = await pagina.evaluate(() => {
    const out = {}
    for (const s of ['drums', 'bass', 'vocals', 'other']) {
      const p = window.__stems.pistaDe(s)
      let pico = 0
      let finitas = true
      for (let i = 0; i < p.length; i++) {
        if (!Number.isFinite(p[i])) finitas = false
        pico = Math.max(pico, Math.abs(p[i]))
      }
      out[s] = { largo: p.length, pico, finitas }
    }
    return { out, duracion: window.__store.getState().duration }
  })

  const esperado = Math.round(pistas.duracion * 44100)
  for (const [s, p] of Object.entries(pistas.out)) {
    check(
      `${s}: dura lo mismo que el tema, a 44,1 kHz`,
      Math.abs(p.largo - esperado) <= 64,
      `${p.largo} muestras, se esperaban ~${esperado}`,
    )
    check(`${s}: sin NaN ni infinitos`, p.finitas)
  }
  check(
    'alguna pista trae sonido',
    Object.values(pistas.out).some((p) => p.pico > 0.01),
    JSON.stringify(pistas.out),
  )

  // La entrega al espectrograma: filas de un stem por el mismo camino que la mezcla.
  const filas = await pagina.evaluate(async () => {
    const f = await window.__stems.filas('bass', 0, 2, 30)
    const mezcla = await window.__spectrogram.rows(0, 2, 30)
    return { stem: f.length, bins: f[0]?.length ?? 0, mezcla: mezcla.length }
  })
  check('el espectrograma de un stem tiene sus filas', filas.stem === 60, `${filas.stem} filas`)
  check(
    'y la mezcla sigue disponible a la vez',
    filas.mezcla === 60,
    `${filas.mezcla} filas de la mezcla`,
  )

  // Escuchar: el botón se marca y se desmarca.
  const bateria = pagina.getByRole('button', { name: 'Batería' })
  await bateria.click()
  await pagina.waitForSelector('.stem-grid [aria-pressed="true"]', { timeout: 5000 })
  check(
    'al escuchar la batería, su botón queda marcado',
    (await pagina.locator('.stem-grid [aria-pressed="true"]').textContent())?.includes('Batería'),
  )
  await pagina.getByRole('button', { name: 'Parar Batería' }).click()
  await pagina.waitForFunction(
    () => !document.querySelector('.stem-grid [aria-pressed="true"]'),
    null,
    { timeout: 5000 },
  )
  check('al pararla se desmarca', true)

  // Segunda vez: no se vuelve a separar.
  const otra = await pagina.evaluate(async () => {
    const t = performance.now()
    await window.__stems.separar()
    return performance.now() - t
  })
  check('pedirlo otra vez no vuelve a separar', otra < 200, `${otra.toFixed(0)} ms`)

  // --- La caché en disco (2026-09-26) ------------------------------------------
  // Otra sesión con el mismo fichero: las pistas salen de IndexedDB, en mucho
  // menos que separando, y son EXACTAMENTE las mismas (la separación fresca ya
  // se redondea a 16 bits como la copia guardada).
  const huella = () =>
    pagina.evaluate(() => {
      let h = 0
      for (const s of ['drums', 'bass', 'vocals', 'other']) {
        const p = window.__stems.pistaDe(s)
        for (let i = 0; i < p.length; i += 7) h = (h * 31 + Math.round(p[i] * 32767)) | 0
      }
      return h
    })
  const antes = await huella()
  // The disk write is fire-and-forget: give it a moment before leaving the page.
  await pagina.waitForTimeout(1500)
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'prueba.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 7, null, {
    timeout: 15000,
  })
  const deDisco = await pagina.evaluate(async () => {
    const t = performance.now()
    await window.__stems.separar()
    return performance.now() - t
  })
  console.log(`   de la caché en ${(deDisco / 1000).toFixed(2)} s`)
  check('en otra sesión salen de la caché, sin separar', deDisco < 3000, `${deDisco.toFixed(0)} ms`)
  check('y son exactamente las mismas pistas', (await huella()) === antes)
} catch (error) {
  console.error(error)
  fallos.push('excepción')
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\n${fallos.length} fallo(s)`)
  process.exit(1)
}
console.log('\nstems-separar: todo bien')

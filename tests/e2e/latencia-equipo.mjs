/**
 * Latencia del equipo de salida (2026-09-19, lo que quedaba de la 2.4).
 *
 * Con auriculares Bluetooth el sonido llega tarde; el mando hace que la IMAGEN
 * espere. Se comprueba de verdad, reproduciendo un WAV con un golpe en el
 * segundo 1 y mirando en qué instante del reproductor lo ve el análisis:
 *
 *  - con 300 ms, el análisis lo ve ~300 ms más tarde que con 0;
 *  - el reloj visual (`visualLatency`) suma esos 300 ms;
 *  - es una preferencia de la máquina: sobrevive a recargar.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/latencia-equipo.mjs 5199
 */

import { chromium } from 'playwright'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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

/** 4 s de silencio con un golpe de ruido de 0,15 s en el segundo 1. */
function escribirWav(ruta) {
  const RATE = 44100
  const n = RATE * 4
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVE', 8)
  b.write('fmt ', 12)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = RATE; i < RATE * 1.15; i++) b.writeInt16LE(Math.round((Math.random() * 2 - 1) * 28000), 44 + i * 2)
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const contexto = await navegador.newContext({ viewport: { width: 1400, height: 900 } })
const pagina = await contexto.newPage()
const erroresConsola = []
pagina.on('console', (m) => m.type() === 'error' && erroresConsola.push(m.text()))

/** Reproduce desde 0 y devuelve el instante del reproductor en que el análisis ve el golpe. */
const cuandoSeVe = () =>
  pagina.evaluate(async () => {
    const a = window.__audio
    // El analizador SUAVIZA (0,8 por lectura): guarda el golpe de la medida
    // anterior hasta que se lee varias veces en silencio. La aplicación lo lee
    // en cada fotograma; aquí hay que dejarlo decaer a mano antes de medir.
    const vacio = new Uint8Array(a.binCount)
    for (let i = 0; i < 90; i++) {
      a.readSpectrum(vacio)
      await new Promise((r) => requestAnimationFrame(r))
    }
    a.seek(0)
    await window.__store.getState().setPlaying?.(true)
    await a.play?.()
    const out = new Uint8Array(a.binCount)
    const t0 = performance.now()
    return await new Promise((res) => {
      const mirar = () => {
        a.readSpectrum(out)
        let suma = 0
        for (let i = 0; i < out.length; i++) suma += out[i]
        if (suma / out.length > 40) {
          const t = a.currentTime
          a.pause()
          window.__store.getState().setPlaying?.(false)
          return res(t)
        }
        if (performance.now() - t0 > 6000) return res(null)
        requestAnimationFrame(mirar)
      }
      requestAnimationFrame(mirar)
    })
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const dir = mkdtempSync(join(tmpdir(), 'latencia-'))
  escribirWav(join(dir, 'golpe.wav'))
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'golpe.wav'))
  await pagina.waitForFunction(() => window.__store.getState().duration > 3, null, { timeout: 15000 })
  await pagina.waitForTimeout(300)

  await pagina.evaluate(() => window.__store.getState().setDeviceLatencyMs(0))
  const base = await pagina.evaluate(() => window.__audio.visualLatency)
  const sin = await cuandoSeVe()
  await pagina.evaluate(() => window.__store.getState().setDeviceLatencyMs(300))
  await pagina.waitForTimeout(100)
  const conLatencia = await cuandoSeVe()
  const reloj = await pagina.evaluate(() => window.__audio.visualLatency)

  check('sin latencia, el análisis ve el golpe hacia el segundo 1', sin !== null && sin > 0.85 && sin < 1.3, String(sin))
  check(
    'con 300 ms, lo ve unos 300 ms más tarde',
    sin !== null && conLatencia !== null && Math.abs(conLatencia - sin - 0.3) < 0.1,
    `${sin?.toFixed(3)} → ${conLatencia?.toFixed(3)}`,
  )
  check('y el reloj visual suma esos 300 ms', Math.abs(reloj - base - 0.3) < 1e-6, `${base} → ${reloj}`)

  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  const tras = await pagina.evaluate(() => ({ ms: window.__store.getState().deviceLatencyMs, audio: window.__audio.visualLatency }))
  check('es de la máquina: sobrevive a recargar', tras.ms === 300 && tras.audio > 0.3, JSON.stringify(tras))
  await pagina.evaluate(() => window.__store.getState().setDeviceLatencyMs(0))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

/**
 * Un audio que el navegador no sabe leer TIENE que decirlo.
 *
 * La primera persona ajena que usó la aplicación se quedó sin sonido y sin
 * saber por qué: Chrome no decodifica AIFF, CAF ni ALAC —lo que exportan
 * rekordbox, Logic y Apple Music— y la carga se daba por buena en cuanto se
 * asignaba el `src`. El resultado era el nombre del archivo puesto, la duración
 * a cero, el botón de reproducir apagado para siempre y ni un mensaje: desde
 * fuera, una aplicación rota.
 *
 * Aquí se comprueban las dos mitades del arreglo:
 *   - lo que SE PUEDE rescatar (AIFF/CAF sin comprimir, que son PCM con otra
 *     cabecera) se convierte solo y suena;
 *   - lo que NO (ALAC), sale escrito en pantalla con qué hacer.
 *
 * Los ficheros se fabrican con `afconvert`, que viene con macOS: así el
 * repositorio no arrastra binarios y cada formato se genera con sus opciones a
 * la vista.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/audio-formatos.mjs 5199
 */

import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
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

// --- Los ficheros de prueba -------------------------------------------------

const dir = mkdtempSync(join(tmpdir(), 'ar-formatos-'))
const RATE = 44100
const SEGUNDOS = 3

/** WAV PCM 16 bits estéreo con un tono de 220 Hz: el punto de partida de todo. */
function escribirWav(ruta) {
  const n = RATE * SEGUNDOS
  const b = Buffer.alloc(44 + n * 4)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 4, 4)
  b.write('WAVE', 8)
  b.write('fmt ', 12)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(2, 22)
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 4, 28)
  b.writeUInt16LE(4, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 20000)
    b.writeInt16LE(v, 44 + i * 4)
    b.writeInt16LE(v, 44 + i * 4 + 2)
  }
  writeFileSync(ruta, b)
}

const wav = join(dir, 'tono.wav')
const aiff = join(dir, 'tono.aiff')
const alac = join(dir, 'tono-alac.m4a')
escribirWav(wav)
execFileSync('afconvert', ['-f', 'AIFF', '-d', 'BEI16', wav, aiff])
execFileSync('afconvert', ['-f', 'm4af', '-d', 'alac', wav, alac])

// --- El navegador -----------------------------------------------------------

const navegador = await chromium.launch()
const page = await navegador.newPage()
await page.goto(URL)
// Hasta que el proyecto está cargado: su carga pisaría lo que se monte antes.
await page.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
  timeout: 15000,
})
await page.waitForFunction(() => window.__audio !== undefined)

/** Carga un audio por el mismo input que usa la persona y espera al veredicto. */
async function cargar(ruta) {
  await page.setInputFiles('input[type=file][accept="audio/*"]', ruta)
  // La carga ya no es instantánea: espera a que el navegador acepte el archivo
  // (duración publicada) o a que aparezca el aviso.
  await page
    .waitForFunction(
      () => {
        const s = window.__store.getState()
        return s.audioError !== null || s.duration > 0
      },
      { timeout: 30000 },
    )
    .catch(() => {})
  return page.evaluate(() => {
    const s = window.__store.getState()
    return { error: s.audioError, nombre: s.audioName, duracion: s.duration }
  })
}

/** ¿Sale sonido de verdad? Se mide la energía del espectro con la pista sonando. */
async function suena() {
  await page.click('button[aria-label="Reproducir"]')
  await page.waitForTimeout(800)
  return page.evaluate(() => {
    let pico = 0
    for (let i = 0; i < 20; i++) pico = Math.max(pico, window.__audio.getEnergy(20, 20000))
    return { pico, tiempo: window.__audio.currentTime }
  })
}

console.log('\nWAV — el caso que ya iba')
{
  const r = await cargar(wav)
  check('carga sin aviso', r.error === null, r.error ?? '')
  check('publica la duración', r.duracion > 2.5, `duración=${r.duracion}`)
  const s = await suena()
  check('suena', s.pico > 0 && s.tiempo > 0.2, JSON.stringify(s))
}

console.log('\nAIFF — Chrome no lo lee; se rescata como WAV')
{
  const r = await cargar(aiff)
  check('carga sin aviso', r.error === null, r.error ?? '')
  check('conserva el nombre del archivo', r.nombre === 'tono.aiff', String(r.nombre))
  // Lo que fallaba: sin rescate, la duración se quedaba a cero y con ella el
  // botón de reproducir deshabilitado para siempre.
  check('publica la duración', r.duracion > 2.5, `duración=${r.duracion}`)
  const s = await suena()
  check('suena', s.pico > 0 && s.tiempo > 0.2, JSON.stringify(s))
}

console.log('\nALAC — no hay rescate posible: hay que decirlo')
{
  const r = await cargar(alac)
  check('avisa en vez de callar', typeof r.error === 'string' && r.error.length > 0)
  check('nombra el formato', (r.error ?? '').includes('ALAC'), r.error ?? '')
  check('dice qué hacer', /convi[eé]rtelo/i.test(r.error ?? ''), r.error ?? '')
  // La pista no se queda a medias: sin nombre, para que la interfaz no diga que
  // hay audio cargado cuando no lo hay.
  check('no deja media pista cargada', r.nombre === null, String(r.nombre))
  const visible = await page.isVisible('.audio-error')
  check('el aviso se ve en pantalla', visible)
}

await navegador.close()
rmSync(dir, { recursive: true, force: true })

if (fallos.length) {
  console.error(`\n${fallos.length} fallo(s)\n`)
  process.exit(1)
}
console.log('\nTodo correcto\n')

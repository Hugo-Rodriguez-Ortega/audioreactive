/**
 * ⏺ Grabar: una grabación en tiempo real, en directo y con fichero.
 *
 * El diálogo de guardar se sustituye por un doble que va juntando los trozos,
 * igual que haría el disco. Lo que se vigila:
 *
 *  - que el fichero exista de verdad y se pueda abrir (cabecera y duración), no
 *    solo que el botón cambie de estado;
 *  - que se escriba POR TROZOS y se cierre al parar;
 *  - que con un fichero la grabación termine sola al acabar la pista;
 *  - que mientras se graba no se pueda cambiar de proyecto ni de fuente.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/grabar-directo.mjs 5199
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

function escribirWav(ruta, segundos) {
  const RATE = 44100
  const n = Math.round(RATE * segundos)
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
    const v = Math.round(Math.sin((2 * Math.PI * 330 * i) / RATE) * 12000)
    b.writeInt16LE(v, 44 + i * 4)
    b.writeInt16LE(v, 44 + i * 4 + 2)
  }
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const contexto = await navegador.newContext({ viewport: { width: 1500, height: 950 } })
const pagina = await contexto.newPage()
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

// El diálogo de guardar, sustituido por un disco de mentira que junta los trozos.
await pagina.addInitScript(() => {
  const nuevo = () => ({ trozos: [], escrituras: 0, cerrado: false, abortado: false, nombre: null })
  window.__reiniciarGuardado = () => (window.__guardado = nuevo())
  window.__reiniciarGuardado()
  window.showSaveFilePicker = async (opciones) => {
    window.__guardado.nombre = opciones?.suggestedName ?? null
    return {
      name: opciones?.suggestedName ?? 'grabacion',
      createWritable: async () => ({
        write: async (blob) => {
          window.__guardado.escrituras++
          window.__guardado.trozos.push(blob)
        },
        close: async () => {
          window.__guardado.cerrado = true
        },
        abort: async () => {
          window.__guardado.abortado = true
        },
      }),
    }
  }
})

const boton = (nombre) => pagina.getByRole('button', { name: nombre, exact: true })

/** Mira lo guardado: tamaño, cabecera y duración al abrirlo en un <video>. */
const analizarGuardado = () =>
  pagina.evaluate(async () => {
    const g = window.__guardado
    const blob = new Blob(g.trozos, { type: 'video/mp4' })
    const cabecera = new TextDecoder().decode(new Uint8Array(await blob.slice(4, 8).arrayBuffer()))
    const video = document.createElement('video')
    video.muted = true
    video.src = URL.createObjectURL(blob)
    const duracion = await new Promise((resolve) => {
      video.onloadedmetadata = () => resolve(video.duration)
      video.onerror = () => resolve(-1)
      setTimeout(() => resolve(-2), 5000)
    })
    return { bytes: blob.size, escrituras: g.escrituras, cerrado: g.cerrado, abortado: g.abortado, nombre: g.nombre, cabecera, duracion }
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  // --- 1· En directo, hasta pulsar parar ---------------------------------
  await boton('En directo').click()
  await pagina.locator('select').filter({ has: pagina.locator('option[value="device"]') }).selectOption('device')
  await boton('● Activar').click()
  await pagina.waitForFunction(() => window.__audio.liveActive, null, { timeout: 10000 })

  await pagina.getByRole('button', { name: 'Grabar' }).click()
  await pagina.waitForFunction(() => !!window.__store.getState().recording, null, { timeout: 10000 })
  const durante = await pagina.evaluate(() => ({
    exportando: window.__store.getState().isExporting,
  }))
  check('mientras graba cuenta como export en curso', durante.exportando)
  check('no se puede cambiar de fuente mientras graba', await boton('Fichero').isDisabled())
  await pagina.waitForTimeout(3200)
  const contador = await pagina.getByRole('button', { name: 'Parar la grabación' }).textContent()
  check('el botón cuenta tiempo y tamaño', /\d:\d\d · \d+ MB/.test(contador ?? ''), contador)

  await pagina.getByRole('button', { name: 'Parar la grabación' }).click()
  await pagina.waitForFunction(() => window.__guardado.cerrado, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !window.__store.getState().recording, null, { timeout: 5000 })
  const enDirecto = await analizarGuardado()
  check('el fichero se escribe por trozos y se cierra', enDirecto.escrituras >= 2 && enDirecto.cerrado && !enDirecto.abortado, JSON.stringify(enDirecto))
  check('con nombre de grabación en directo', /^audioreactive-directo-\d{8}-\d{4}\.mp4$/.test(enDirecto.nombre ?? ''), enDirecto.nombre)
  check('es un MP4 que se abre', enDirecto.cabecera === 'ftyp' && enDirecto.bytes > 10000)
  check('y dura lo grabado', enDirecto.duracion > 2.5, String(enDirecto.duracion))
  check('al parar deja de contar como export', !(await pagina.evaluate(() => window.__store.getState().isExporting)))

  // --- 2· Con fichero: se para sola al acabar la pista ------------------
  await pagina.evaluate(() => window.__reiniciarGuardado())
  await boton('Fichero').click()
  const dir = mkdtempSync(join(tmpdir(), 'grabar-'))
  const wav = join(dir, 'tono.wav')
  escribirWav(wav, 2)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', wav)
  await pagina.waitForFunction(() => window.__store.getState().duration > 1, null, { timeout: 10000 })

  await pagina.getByRole('button', { name: 'Grabar' }).click()
  await pagina.waitForFunction(() => !!window.__store.getState().recording, null, { timeout: 10000 })
  check('con fichero, grabar lo pone a sonar', await pagina.evaluate(() => window.__store.getState().isPlaying))
  await pagina.waitForFunction(() => !window.__store.getState().recording, null, { timeout: 10000 })
  await pagina.waitForFunction(() => window.__guardado.cerrado, null, { timeout: 5000 })
  const conFichero = await analizarGuardado()
  check('se para sola al acabar la pista', conFichero.cerrado && conFichero.bytes > 5000, JSON.stringify(conFichero))
  check('y dura lo que la pista', conFichero.duracion > 1.5 && conFichero.duracion < 3.5, String(conFichero.duracion))
  check('la reproducción queda parada', !(await pagina.evaluate(() => window.__store.getState().isPlaying)))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

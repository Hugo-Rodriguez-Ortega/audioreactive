/**
 * El export offline se escribe en el fichero SEGÚN SE CODIFICA (2026-09-19).
 *
 * Antes el vídeo entero se juntaba en memoria y se escribía al final: con 4K o
 * un tema largo, cientos de megas de RAM. Aquí se sustituye el selector de
 * guardado por un doble que APUNTA cada escritura por posición y monta el
 * fichero como lo haría el disco, y se comprueba:
 *
 *  - que se escribe en varios trozos y por posición (no un Blob al final);
 *  - que lo que queda en «disco» es un MP4 que el navegador sabe abrir, con la
 *    duración del fragmento;
 *  - que se cierra, y que cancelar a mitad lo ABORTA en vez de dejarlo a medias.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/export-a-disco.mjs 5199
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

/** Un tono de `segundos` s en WAV. */
function escribirWav(ruta, segundos) {
  const RATE = 22050
  const n = RATE * segundos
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
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * 8000), 44 + i * 2)
  writeFileSync(ruta, b)
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
const erroresConsola = []
pagina.on('console', (m) => m.type() === 'error' && erroresConsola.push(m.text()))

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })

  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({ format: { id: 't', label: 't', width: 320, height: 180 } })
    s().selectLayer(s().addShape('ellipse'))
  })
  const dir = mkdtempSync(join(tmpdir(), 'export-a-disco-'))
  const wav = join(dir, 'tono.wav')
  escribirWav(wav, 2)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', wav)
  await pagina.waitForFunction(() => window.__store.getState().duration > 0, null, { timeout: 15000 })

  // --- Doble del disco: un fichero que se escribe por posición ---------------
  await pagina.evaluate(() => {
    window.__disco = { escrituras: 0, porPosicion: 0, blobs: 0, cerrado: false, abortado: false, bytes: new Uint8Array(0) }
    const d = window.__disco
    const poner = (pos, datos) => {
      const fin = pos + datos.byteLength
      if (fin > d.bytes.length) {
        const mayor = new Uint8Array(fin)
        mayor.set(d.bytes)
        d.bytes = mayor
      }
      d.bytes.set(datos, pos)
    }
    window.showSaveFilePicker = async (o) => ({
      name: o?.suggestedName ?? 'salida.mp4',
      createWritable: async () => ({
        write: async (x) => {
          d.escrituras++
          if (x instanceof Blob) {
            d.blobs++
            poner(d.bytes.length, new Uint8Array(await x.arrayBuffer()))
          } else {
            d.porPosicion++
            poner(x.position, new Uint8Array(x.data.buffer ?? x.data, x.data.byteOffset ?? 0, x.data.byteLength))
          }
        },
        close: async () => {
          d.cerrado = true
        },
        abort: async () => {
          d.abortado = true
        },
      }),
    })
  })

  await pagina.getByRole('button', { name: 'MP4', exact: true }).click()
  await pagina.getByRole('button', { name: /Exportar vídeo/ }).click()
  await pagina.waitForFunction(() => window.__disco.cerrado || window.__disco.abortado, null, { timeout: 120000 })

  const r = await pagina.evaluate(async () => {
    const d = window.__disco
    const url = URL.createObjectURL(new Blob([d.bytes], { type: 'video/mp4' }))
    const v = document.createElement('video')
    v.muted = true
    v.src = url
    const duracion = await new Promise((res) => {
      v.onloadedmetadata = () => res(v.duration)
      v.onerror = () => res(-1)
      setTimeout(() => res(-2), 8000)
    })
    const cabecera = String.fromCharCode(...d.bytes.slice(4, 8))
    return { ...d, bytes: d.bytes.length, duracion, cabecera }
  })

  check('se escribe por posición, según se codifica', r.porPosicion >= 1 && r.blobs === 0, JSON.stringify({ porPosicion: r.porPosicion, blobs: r.blobs }))
  check('y se cierra al terminar', r.cerrado && !r.abortado)
  check('el fichero es un MP4', r.cabecera === 'ftyp', r.cabecera)
  check('que el navegador abre, con la duración del fragmento', Math.abs(r.duracion - 2) < 0.2, String(r.duracion))

  // --- Cancelar a mitad aborta el fichero ------------------------------------
  // Un tema más largo, para que dé tiempo a cancelar con el render en marcha.
  const largo = join(dir, 'largo.wav')
  escribirWav(largo, 40)
  await pagina.setInputFiles('input[type=file][accept="audio/*"]', largo)
  await pagina.waitForFunction(() => window.__store.getState().duration > 30, null, { timeout: 15000 })
  await pagina.evaluate(() => Object.assign(window.__disco, { cerrado: false, abortado: false }))
  await pagina.getByRole('button', { name: /Exportar vídeo/ }).click()
  await pagina.locator('.export-bar').waitFor({ timeout: 15000 })
  await pagina.waitForTimeout(500)
  await pagina.locator('.export-bar + button.load-btn').click()
  await pagina.waitForFunction(() => window.__disco.cerrado || window.__disco.abortado, null, { timeout: 60000 })
  const tras = await pagina.evaluate(() => ({ cerrado: window.__disco.cerrado, abortado: window.__disco.abortado }))
  check('cancelar a mitad aborta el fichero en vez de cerrarlo', tras.abortado && !tras.cerrado, JSON.stringify(tras))

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

/**
 * Memory held by a five-minute song with its four stems in use (AUD-7).
 *
 *   node scripts/bench-memory.mjs [port]
 *
 * The stems are planted in the disk cache instead of separating five minutes of
 * audio. `pageMB` covers the page and its workers, with every ArrayBuffer.
 * `processMB` is the renderer's footprint, which also sees AudioBuffers and the
 * WebAssembly of the separation models.
 */
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const port = process.argv[2] ?? '5199'
const SECONDS = 300
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal'] })
const page = await browser.newPage()
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)

const wav = (seconds) => {
  const rate = 44100
  const n = rate * seconds
  const b = Buffer.alloc(44 + n * 4)
  b.write('RIFF', 0)
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(2, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 4, 28)
  b.writeUInt16LE(4, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) {
    const v = Math.round(12000 * Math.sin(i * 0.05) * Math.exp(-((i / rate) % 0.5) * 9))
    b.writeInt16LE(v, 44 + i * 4)
    b.writeInt16LE(v, 46 + i * 4)
  }
  return b
}

const cdp = await browser.newBrowserCDPSession()
const memory = async () => {
  const pageMB = await page.evaluate(async () =>
    Math.round((await performance.measureUserAgentSpecificMemory()).bytes / 1e6),
  )
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  const processMB = processInfo
    .filter((p) => p.type === 'renderer')
    .map((p) => Number(execFileSync('ps', ['-o', 'rss=', '-p', String(p.id)])) / 1024)
  return { pageMB, processMB: Math.round(Math.max(...processMB)) }
}

const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs')
const { tmpdir } = await import('node:os')
const { join } = await import('node:path')
const dir = mkdtempSync(join(tmpdir(), 'bench-memory-'))
const load = async (seconds) => {
  const path = join(dir, `${seconds}.wav`)
  writeFileSync(path, wav(seconds))
  await page.setInputFiles('input[type=file][accept="audio/*"]', path)
  await page.waitForFunction((d) => Math.abs(window.__store.getState().duration - d) < 1, seconds)
  await page.waitForFunction(() => window.__store.getState().trackLufs != null, null, { timeout: 60_000 })
}

// Printed as they come: a crash at the end must not lose the earlier figures.
const out = new Proxy({}, {
  set(target, key, value) {
    console.log(`${key}: ${JSON.stringify(value)}`)
    target[key] = value
    return true
  },
})
page.on('framenavigated', (f) => f === page.mainFrame() && console.log('(the page navigated)'))
page.on('crash', () => console.log('(the page crashed)'))
out.empty = await memory()
await load(SECONDS)
out['song loaded'] = await memory()

await page.evaluate(async () => {
  const { aInt16, huellaDe, guardarPistas } = await import('/src/engine/stemCache.ts')
  const length = Math.round(window.__store.getState().duration * 44100)
  const track = aInt16(new Float32Array(length).map((_, i) => 0.4 * Math.sin(i * 0.03)))
  await guardarPistas(await huellaDe(window.__audio.sourceUrl), { drums: track, bass: track, vocals: track, other: track })
})
out['four tables, ms'] = await page.evaluate(async () => {
  const { stemFrames } = await import('/src/engine/stemFrames.ts')
  const t = performance.now()
  await stemFrames.listas(['drums', 'bass', 'vocals', 'other'])
  return Math.round(performance.now() - t)
})
out['stems in use'] = await memory()
out['four tables after toggling auto-gain, ms'] = await page.evaluate(async () => {
  const { stemFrames } = await import('/src/engine/stemFrames.ts')
  window.__audio.setAutoGainDb(window.__audio.autoGainDb ? 0 : 6)
  const t = performance.now()
  await stemFrames.listas(['drums', 'bass', 'vocals', 'other'])
  return Math.round(performance.now() - t)
})
out['after toggling auto-gain'] = await memory()

// A real separation of a short song: what the models leave behind.
await load(12)
await page.evaluate(() => window.__stems.separar())
await page.waitForTimeout(2000)
out['12 s song, just separated'] = await memory()

out['the same song, separated again, ms'] = await page.evaluate(async () => {
  window.__stems.olvidar()
  const { huellaDe } = await import('/src/engine/stemCache.ts')
  const hash = await huellaDe(window.__audio.sourceUrl)
  await new Promise((done) => {
    indexedDB.open('audioreactive-stems').onsuccess = (e) => {
      const tx = e.target.result.transaction('pistas', 'readwrite')
      tx.objectStore('pistas').delete(hash)
      tx.oncomplete = () => (e.target.result.close(), done())
    }
  })
  const t = performance.now()
  await window.__stems.separar()
  return Math.round(performance.now() - t)
})

await browser.close()
rmSync(dir, { recursive: true })

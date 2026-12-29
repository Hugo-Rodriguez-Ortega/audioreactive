/**
 * Time and memory of separating a synthetic song into its four stems.
 *
 *   node scripts/bench-stems.mjs [port] [seconds]
 *
 * Needs the models in `public/modelos/stems`. `peakMB` is the highest physical
 * footprint of the renderer (page, workers and WebAssembly) sampled every
 * second; it is `top`'s MEM, which also counts what macOS has compressed.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const port = process.argv[2] ?? '5199'
const SECONDS = Number(process.argv[3] ?? 600)

/** A kick twice a second, a bass line, a tone that comes and goes and some noise. */
function wav(seconds) {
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
  let seed = 1
  for (let i = 0; i < n; i++) {
    const t = i / rate
    seed = (seed * 48271) % 2147483647
    const kick = Math.exp(-(t % 0.5) * 18) * Math.sin(2 * Math.PI * 60 * t)
    const bass = Math.sin(2 * Math.PI * [55, 65.4, 73.4, 82.4][Math.floor(t / 2) % 4] * t)
    const tone = Math.sin(2 * Math.PI * 440 * t) * (Math.floor(t / 4) % 2)
    const noise = seed / 2147483647 - 0.5
    const v = 0.5 * kick + 0.2 * bass + 0.15 * tone + 0.05 * noise
    const s = Math.round(Math.max(-1, Math.min(1, v)) * 32000)
    b.writeInt16LE(s, 44 + i * 4)
    b.writeInt16LE(s, 46 + i * 4)
  }
  return b
}

const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal'] })
const dir = mkdtempSync(join(tmpdir(), 'bench-stems-'))
try {
  const page = await browser.newPage()
  page.on('console', (m) => m.type() === 'error' && console.error('[browser]', m.text()))
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)

  const cdp = await browser.newBrowserCDPSession()
  const footprint = async () => {
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
    const units = { B: 1e-6, K: 1e-3, M: 1, G: 1e3 }
    return Math.max(
      ...processInfo
        .filter((p) => p.type === 'renderer')
        .map((p) => {
          const out = execFileSync('top', ['-l', '1', '-pid', String(p.id), '-stats', 'mem'], { encoding: 'utf8' })
          const [, value, unit] = out.trim().split('\n').at(-1).match(/([\d.]+)([BKMG])/)
          return Math.round(value * units[unit])
        }),
    )
  }

  const load = loadavg()[0]
  const idleMB = await footprint()
  writeFileSync(join(dir, 'song.wav'), wav(SECONDS))
  await page.setInputFiles('input[type=file][accept="audio/*"]', join(dir, 'song.wav'))
  await page.waitForFunction((s) => window.__store.getState().duration > s - 1, SECONDS, { timeout: 120_000 })
  await page.waitForTimeout(5000)
  const songMB = await footprint()

  let peakMB = songMB
  let done = false
  const started = Date.now()
  const separation = page.evaluate(() => window.__stems.separar()).finally(() => (done = true))
  while (!done) {
    peakMB = Math.max(peakMB, await footprint())
    await new Promise((ok) => setTimeout(ok, 1000))
  }
  await separation
  const separationS = Math.round((Date.now() - started) / 100) / 10
  const tracks = await page.evaluate(() =>
    ['drums', 'bass', 'vocals', 'other'].map((s) => window.__stems.pistaDe(s)?.length ?? 0),
  )
  if (tracks.some((n) => Math.abs(n - SECONDS * 44100) > 64)) throw new Error(`short tracks: ${tracks}`)
  await page.waitForTimeout(10_000)
  console.log({
    seconds: SECONDS,
    loadBefore: load.toFixed(1),
    loadAfter: loadavg()[0].toFixed(1),
    separationS,
    idleMB,
    songMB,
    peakMB,
    afterMB: await footprint(),
  })
} finally {
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
}

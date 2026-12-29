/**
 * Electron against Chrome: exporting H.264 and separating stems, same build and
 * same scene, alternating who goes first.
 *
 *   pnpm app:mac --test --dev && node scripts/bench-app-mac.mjs [rounds=3] [--wait <minutes>] [--force]
 *
 * About a minute per pass. The numbers only mean something with the Mac quiet:
 * before every pass it waits for the load to drop below 6 and gives up after
 * --wait minutes (5). --force measures anyway and says so.
 * Neither shows a window: Electron hidden, Chrome headless with the real GPU.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, chromium } from 'playwright'

const args = process.argv.slice(2)
const rounds = Number(args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== '--wait') ?? 3)
const patience = Number(args.includes('--wait') ? args[args.indexOf('--wait') + 1] : 5)
const force = args.includes('--force')
const MAX_LOAD = 6
const PORT = 5391
const dir = mkdtempSync(join(tmpdir(), 'ar-bench-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Runs in the page: the scene of the desktop study, then both timings. */
async function measure() {
  const until = async (probe) => {
    for (const t = Date.now(); !probe(); await new Promise((r) => setTimeout(r, 50)))
      if (Date.now() - t > 30_000) throw new Error(`Timed out: ${probe}`)
  }
  await until(() => window.__projects?.getState().loadedId && window.__engine)
  const s = () => window.__store.getState()
  s().layers.slice().forEach((n) => s().removeNode(n.id))
  window.__store.setState({ format: { id: 't', label: 't', width: 1920, height: 1080 } })
  s().selectLayer(s().addShape('ellipse'))
  for (const effect of ['blur', 'balls']) s().addEffect(effect)

  // 8 s of a kick and a high tone.
  const rate = 48000
  const n = rate * 8
  const wav = new DataView(new ArrayBuffer(44 + n * 2))
  const text = (at, value) => [...value].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  wav.setUint32(4, 36 + n * 2, true)
  text(8, 'WAVEfmt ')
  wav.setUint32(16, 16, true)
  wav.setUint16(20, 1, true)
  wav.setUint16(22, 1, true)
  wav.setUint32(24, rate, true)
  wav.setUint32(28, rate * 2, true)
  wav.setUint16(32, 2, true)
  wav.setUint16(34, 16, true)
  text(36, 'data')
  wav.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) {
    const t = i / rate
    const v = 0.6 * Math.exp(-(t % 0.5) * 18) * Math.sin(377 * t) + 0.15 * Math.sin(18850 * t)
    wav.setInt16(44 + i * 2, 32000 * v, true)
  }
  window.__audio.loadFile(new Blob([wav.buffer], { type: 'audio/wav' }))
  await until(() => s().duration > 7)
  await new Promise((r) => setTimeout(r, 1500))

  const codec = (await window.__exportar.codecs()).find((c) => c.id === 'avc')
  const video = (end) =>
    window.__exportar.video({
      range: { start: 0, end }, fps: 30, scale: 1, withAudio: true, bitrate: 14e6, codec,
      onStage() {}, onProgress() {}, isCancelled: () => false,
    })
  await video(0.3) // shaders and encoder warm
  let t = performance.now()
  await video(8)
  const h264 = 240 / ((performance.now() - t) / 1000)
  t = performance.now()
  if (!(await window.__stems.separar())) throw new Error('The stems did not finish')
  const stems = (performance.now() - t) / 1000

  const gl = document.createElement('canvas').getContext('webgl2')
  const hardware = await VideoEncoder.isConfigSupported({
    codec: 'avc1.640028', width: 1920, height: 1080, bitrate: 14e6, framerate: 30, hardwareAcceleration: 'prefer-hardware',
  })
  return {
    h264, stems,
    isolated: crossOriginIsolated,
    hardwareH264: hardware.supported,
    chromium: navigator.userAgent.match(/Chrome\/([\d.]+)/)[1],
    gpu: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
  }
}

const runs = {
  async Electron(profile) {
    const app = await _electron.launch({
      executablePath: 'release/bench/Audio Reactive-darwin-arm64/Audio Reactive.app/Contents/MacOS/Audio Reactive',
      args: [`--user-data-dir=${profile}`],
    })
    const result = await (await app.firstWindow()).evaluate(measure)
    // How long it takes to go away after real work: the study once saw 18 minutes.
    const gone = new Promise((r) => app.process().once('exit', r))
    const t = Date.now()
    app.evaluate(({ app }) => app.quit()).catch(() => {})
    await Promise.race([gone, sleep(60_000).then(() => app.process().kill('SIGKILL'))])
    return { ...result, quit: (Date.now() - t) / 1000 }
  },
  async Chrome(profile) {
    const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, args: ['--use-angle=metal'] })
    const page = context.pages()[0] ?? (await context.newPage())
    await page.goto(`http://localhost:${PORT}/`)
    const result = await page.evaluate(measure)
    await context.close()
    return result
  },
}

const server = spawn('node', ['scripts/paquete/servidor.mjs', 'release/bench/web', String(PORT)])
const results = { Electron: [], Chrome: [] }
let failed = false
try {
  for (let round = 0; round < rounds; round++) {
    for (const who of round % 2 ? ['Chrome', 'Electron'] : ['Electron', 'Chrome']) {
      for (const t = Date.now(); loadavg()[0] >= MAX_LOAD && !force; await sleep(5000))
        if (Date.now() - t > patience * 60_000) throw new Error(`Not measured: the load is ${loadavg()[0].toFixed(1)} and it has to be below ${MAX_LOAD}`)
      const load = loadavg()[0].toFixed(1)
      const r = await runs[who](join(dir, `${who}-${round}`))
      results[who].push(r)
      console.log(
        `${who.padEnd(8)} H.264 ${r.h264.toFixed(0)} fps · stems ${r.stems.toFixed(1)} s${r.quit ? ` · quit ${r.quit.toFixed(1)} s` : ''} · load ${load}` +
          (round ? '' : `\n         Chromium ${r.chromium} · threads ${r.isolated} · hardware H.264 ${r.hardwareH264} · ${r.gpu}`),
      )
    }
  }
  const median = (list) => list.sort((a, b) => a - b)[list.length >> 1]
  for (const who of ['Electron', 'Chrome'])
    console.log(`Median ${who}: H.264 ${median(results[who].map((r) => r.h264)).toFixed(0)} fps, stems ${median(results[who].map((r) => r.stems)).toFixed(1)} s`)
  if (force) console.log('Measured with --force: do not trust it to compare.')
} catch (error) {
  console.error(error.message)
  failed = true
} finally {
  server.kill()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
process.exit(failed ? 1 : 0)

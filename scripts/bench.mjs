/**
 * Performance baseline. Needs the dev server (the app exposes `__store`,
 * `__engine` and `__audio` there):
 *
 *   pnpm dev --port 5199 --strictPort
 *   node scripts/bench.mjs [port] [out.json]
 *
 * Frame cost is the offline render (`renderFrame`) followed by a one-pixel
 * readback, which forces the GPU to finish. It includes engine CPU and GPU work,
 * not video encoding. Numbers are only comparable on the same machine.
 */

import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const out = process.argv.slice(2).find((a) => a.endsWith('.json')) ?? 'bench.json'
const URL = `http://localhost:${port}/`
const FRAMES = 40

const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

const t0 = Date.now()
await page.goto(URL, { waitUntil: 'networkidle' })
await page.waitForFunction(() => window.__projects?.getState().activeId && window.__engine)
const startupMs = Date.now() - t0

const gpu = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2')
  return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
})
if (/swiftshader/i.test(gpu)) throw new Error(`Software renderer (${gpu}): numbers would be meaningless`)

await page.evaluate(() => {
  const image = document.createElement('canvas')
  image.width = 1920
  image.height = 1080
  const ctx = image.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 1920, 1080)
  g.addColorStop(0, '#ff0055')
  g.addColorStop(0.5, '#22ddff')
  g.addColorStop(1, '#ffee00')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 1920, 1080)
  ctx.fillStyle = '#000'
  for (let y = 0; y < 1080; y += 120) for (let x = (y / 120) % 2 ? 0 : 120; x < 1920; x += 240) ctx.fillRect(x, y, 120, 120)
  const url = image.toDataURL('image/png')
  const spectrum = new Uint8Array(window.__audio.binCount)
  spectrum.forEach((_, i) => (spectrum[i] = Math.max(0, 220 - (i / spectrum.length) * 205)))
  window.__audio.setFrozenSpectrum(spectrum, 44100)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  window.__bench = {
    async scene(width, height, layers, effects) {
      const store = window.__store
      for (const n of [...store.getState().layers]) store.getState().removeNode(n.id)
      store.setState({ format: { id: 'bench', label: 'bench', width, height } })
      for (let i = 0; i < layers; i++) {
        store.getState().addLayer(url, `bench-${i}.png`, 'image')
        for (const type of effects) store.getState().addEffect(type)
      }
      await sleep(350)
    },
    async frames(count) {
      const engine = window.__engine
      const canvas = engine.app.canvas
      const probe = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
      const flush = () => {
        probe.drawImage(canvas, 0, 0, 1, 1)
        probe.getImageData(0, 0, 1, 1)
      }
      engine.beginOffline(1)
      try {
        for (let i = 0; i < 6; i++) engine.renderFrame(1 / 60)
        flush()
        const start = performance.now()
        for (let i = 0; i < count; i++) {
          engine.renderFrame(1 / 60)
          flush()
        }
        return +((performance.now() - start) / count).toFixed(2)
      } finally {
        engine.endOffline()
      }
    },
  }
})

const measure = async (width, height, layers, effects) => {
  try {
    await page.evaluate((a) => window.__bench.scene(...a), [width, height, layers, effects])
    return await page.evaluate((n) => window.__bench.frames(n), FRAMES)
  } catch (e) {
    return `error: ${e.message.split('\n')[0]}`
  }
}

const cdp = await page.context().newCDPSession(page)
await cdp.send('Performance.enable')
const heapMB = async () => {
  await cdp.send('HeapProfiler.collectGarbage')
  const { metrics } = await cdp.send('Performance.getMetrics')
  return +(metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1e6).toFixed(1)
}

const result = { gpu, startupMs, layers: {}, effects: {}, errors }
const chain = ['blur', 'rgbSplit']

for (const throttle of [1, 4]) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle })
  for (const [w, h] of [[1920, 1080], [3840, 2160]]) {
    for (const n of [1, 5, 10, 20]) {
      result.layers[`${h}p ${n} layers cpu/${throttle}`] = await measure(w, h, n, chain)
    }
  }
}
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })

result.effects.none = await measure(1920, 1080, 1, [])
const types = await page.evaluate(async () => (await import('/src/effects/registry.ts')).EFFECTS.map((e) => e.type))
for (const type of types) result.effects[type] = await measure(1920, 1080, 1, [type])

// Leak check: the same create/delete cycle twice; growth in the second run is suspicious.
const churn = async () => {
  for (let i = 0; i < 10; i++) await page.evaluate(() => window.__bench.scene(1920, 1080, 10, ['blur']))
  await page.evaluate(() => window.__bench.scene(1920, 1080, 0, []))
  return heapMB()
}
result.heapMB = { start: await heapMB(), after100: await churn(), after200: await churn() }

writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`)
console.log(JSON.stringify(result, null, 1))
await browser.close()

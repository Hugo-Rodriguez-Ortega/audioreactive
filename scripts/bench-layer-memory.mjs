/**
 * Does creating and deleting layers leak? Repeats the cycle and reads the memory
 * after a forced garbage collection: a leak grows with every cycle, while a cache
 * or the undo history levels off.
 *
 *   node scripts/bench-layer-memory.mjs [port] [cycles] [image|mixed|dataurl]
 *
 * `mixed` alternates shapes, texts, gradients, groups and images with effects that
 * keep textures. `dataurl` loads heavy images as `data:` strings, which is what the
 * other benches do and the application does not: the history then holds the files.
 *
 * `rawMB` is the JS heap before collecting and `heapMB` after it, `userTimings` the entries React's development build
 * leaves in the performance timeline (they do not exist in a production build),
 * `gpuMB` the resident memory of the GPU process.
 */
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const port = process.argv[2] ?? '5199'
const cycles = Number(process.argv[3] ?? 4)
const kind = process.argv[4] ?? 'image'
const LAYERS = 100

const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)

const cdp = await page.context().newCDPSession(page)
const browserCdp = await browser.newBrowserCDPSession()
await cdp.send('Performance.enable')
const read = async () => {
  const before = await cdp.send('Performance.getMetrics')
  const rawMB = Math.round(before.metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1e6)
  // Twice: the first pass runs finalizers that free more on the second.
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
  const { metrics } = await cdp.send('Performance.getMetrics')
  const value = (name) => metrics.find((m) => m.name === name).value
  const { processInfo } = await browserCdp.send('SystemInfo.getProcessInfo')
  const gpu = processInfo.find((p) => p.type === 'GPU')
  return {
    rawMB,
    heapMB: +(value('JSHeapUsedSize') / 1e6).toFixed(1),
    domNodes: value('Nodes'),
    gpuMB: Math.round(Number(execFileSync('ps', ['-o', 'rss=', '-p', String(gpu.id)])) / 1024),
    ...(await page.evaluate(() => ({
      userTimings: performance.getEntriesByType('measure').length,
      history: window.__store.getState().past.length,
      views: window.__engine.views.size,
    }))),
  }
}
const show = async (label) => console.log(label.padEnd(24), JSON.stringify(await read()))

const cycle = (count) =>
  page.evaluate(async ({ n, kind }) => {
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    const s = window.__store
    const canvas = document.createElement('canvas')
    canvas.width = kind === 'dataurl' ? 320 : 960
    canvas.height = kind === 'dataurl' ? 180 : 540
    const ctx = canvas.getContext('2d')
    const noise = ctx.createImageData(canvas.width, canvas.height)
    const urls = []
    const addImage = async (i) => {
      ctx.fillStyle = `hsl(${i * 3} 80% 50%)`
      ctx.fillRect(0, 0, 960, 540)
      if (kind === 'dataurl') {
        for (let j = 0; j < noise.data.length; j++) noise.data[j] = Math.random() * 256
        ctx.putImageData(noise, 0, 0)
        s.getState().addLayer(canvas.toDataURL(), `l${i}`, 'image')
        return
      }
      const url = URL.createObjectURL(await new Promise((r) => canvas.toBlob(r)))
      urls.push(url)
      s.getState().addLayer(url, `l${i}`, 'image')
    }
    const others = [
      () => s.getState().addShape('ellipse'),
      () => s.getState().addText(),
      () => s.getState().addGradient(),
      () => s.getState().addGroup(),
    ]
    const effects = ['blur', 'trail', 'glow', 'rgbSplit']
    for (let i = 0; i < n; i++) {
      if (kind === 'mixed' && i % 5) others[(i % 5) - 1]()
      else await addImage(i)
      s.getState().addEffect(kind === 'mixed' ? effects[i % 4] : 'blur')
      await frame()
    }
    const countAll = (nodes) => nodes.reduce((sum, l) => sum + 1 + countAll(l.children ?? []), 0)
    if (countAll(s.getState().layers) !== n) throw new Error('some layers were not created')
    for (const node of [...s.getState().layers]) {
      s.getState().removeNode(node.id)
      await frame()
    }
    for (const url of urls) URL.revokeObjectURL(url)
    await new Promise((r) => setTimeout(r, 1000))
  }, { n: count, kind })

await show('start')
for (let i = 1; i <= cycles; i++) {
  await cycle(LAYERS)
  await show(`cycle ${i}`)
}
await page.evaluate(() => window.__store.setState({ past: [], future: [] }))
await show('history emptied')
await page.evaluate(() => {
  performance.clearMeasures()
  performance.clearMarks()
})
await show('user timings cleared')
await browser.close()

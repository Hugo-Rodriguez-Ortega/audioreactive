/**
 * Work the engine should NOT be doing: effects at their neutral value, invisible
 * layers, filters ignoring the preview quality and redraws while paused.
 *
 *   node scripts/bench-waste.mjs [port]
 */

import { chromium } from 'playwright'

const port = process.argv[2] ?? '5199'
const LAYERS = 10

const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
await page.waitForFunction(() => window.__projects?.getState().activeId && window.__engine)

const result = await page.evaluate(async (count) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const store = window.__store
  const engine = window.__engine
  const image = document.createElement('canvas')
  image.width = 1920
  image.height = 1080
  const ctx = image.getContext('2d')
  const g = ctx.createLinearGradient(0, 0, 1920, 1080)
  g.addColorStop(0, '#f05')
  g.addColorStop(1, '#2df')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 1920, 1080)
  const url = image.toDataURL('image/png')

  const scene = async ({ strength, opacity = 100, quality = 1 }) => {
    for (const n of [...store.getState().layers]) store.getState().removeNode(n.id)
    store.setState({ format: { id: 'bench', label: 'bench', width: 1920, height: 1080 } })
    store.getState().setPreviewQuality(quality)
    for (let i = 0; i < count; i++) {
      store.getState().addLayer(url, `bench-${i}.png`, 'image')
      store.getState().addEffect('blur')
    }
    store.setState({
      layers: store.getState().layers.map((n) => ({
        ...n,
        transform: { ...n.transform, opacity: { ...n.transform.opacity, base: opacity } },
        effects: n.effects.map((e) => ({
          ...e,
          params: { ...e.params, strength: { ...e.params.strength, base: strength } },
        })),
      })),
    })
    await sleep(500)
  }

  /** The preview path (not the export one): that is where quality applies. */
  const frameMs = () => {
    const probe = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
    const draw = () => {
      engine.step(1 / 60)
      engine.app.render()
      probe.drawImage(engine.app.canvas, 0, 0, 1, 1)
      probe.getImageData(0, 0, 1, 1)
    }
    engine.app.ticker.stop()
    try {
      for (let i = 0; i < 6; i++) draw()
      const start = performance.now()
      for (let i = 0; i < 40; i++) draw()
      return +((performance.now() - start) / 40).toFixed(2)
    } finally {
      engine.app.ticker.start()
    }
  }

  const measure = async (options) => {
    const values = []
    for (let i = 0; i < 3; i++) {
      await scene(options)
      values.push(frameMs())
    }
    return values.sort((a, b) => a - b)[1]
  }

  const out = {
    'blur at 0': await measure({ strength: 0 }),
    'blur 20, opacity 0': await measure({ strength: 20, opacity: 0 }),
    'blur 20, quality native': await measure({ strength: 20 }),
    'blur 20, quality low': await measure({ strength: 20, quality: 0.25 }),
  }

  // Redraws per second while nothing moves.
  await scene({ strength: 20 })
  await sleep(1000)
  const renderer = engine.app.renderer
  const original = renderer.render.bind(renderer)
  let renders = 0
  renderer.render = (...args) => {
    renders++
    return original(...args)
  }
  await sleep(3000)
  renderer.render = original
  out['render calls per second, idle'] = Math.round(renders / 3)
  store.getState().setPreviewQuality(1)
  return out
}, LAYERS)

console.log(JSON.stringify({ ...result, errors }, null, 1))
await browser.close()

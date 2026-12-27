/**
 * The engine skips work nobody can see, and goes back to it when needed.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/idle-work.mjs [port]
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
let failures = 0
const check = (ok, what) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}`)
  if (!ok) failures++
}

const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)

try {
  const got = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const store = window.__store
    const engine = window.__engine

    // A short real video, recorded here.
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const ctx = c.getContext('2d')
    const recorder = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm' })
    const chunks = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    recorder.start()
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = i % 2 ? '#f00' : '#00f'
      ctx.fillRect(0, 0, 64, 64)
      await sleep(33)
    }
    await new Promise((r) => {
      recorder.onstop = r
      recorder.stop()
    })
    const url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))

    store.getState().addLayer(url, 'v.webm', 'video')
    store.getState().addEffect('blur')
    await sleep(700)
    const node = () => store.getState().layers[0]
    const view = () => engine.views.get(node().id)
    const filter = () => [...view().filters.values()][0].filter
    const patch = (change) =>
      store.setState({ layers: store.getState().layers.map((n) => ({ ...n, ...change(n) })) })
    const strength = (base) =>
      patch((n) => ({
        effects: n.effects.map((e) => ({
          ...e,
          params: { ...e.params, strength: { ...e.params.strength, base } },
        })),
      }))
    const opacity = (base) =>
      patch((n) => ({ transform: { ...n.transform, opacity: { ...n.transform.opacity, base } } }))

    const out = {}
    out.neutralOff = filter().enabled === false
    strength(10)
    await sleep(300)
    out.activeOn = filter().enabled === true
    opacity(0)
    await sleep(300)
    out.invisibleSkipped = view().surface.renderable === false
    opacity(100)
    await sleep(300)
    out.visibleDrawn = view().surface.renderable === true

    store.getState().setPlaying(true)
    await sleep(500)
    out.playing = !view().video.paused
    patch(() => ({ visible: false }))
    await sleep(500)
    out.hiddenPaused = view().video.paused
    patch(() => ({ visible: true }))
    await sleep(500)
    out.shownPlays = !view().video.paused
    store.getState().setPlaying(false)

    await sleep(1200)
    out.idleFps = engine.app.ticker.maxFPS
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    out.awakeFps = engine.app.ticker.maxFPS
    return out
  })

  check(got.neutralOff && got.activeOn, 'a neutral effect costs nothing, an active one runs')
  check(got.invisibleSkipped && got.visibleDrawn, 'a transparent layer is not drawn')
  check(got.playing && got.hiddenPaused && got.shownPlays, 'a switched-off video stops decoding and comes back')
  check(Math.round(got.idleFps) === 10 && got.awakeFps === 0, `idle redraws slow down and input wakes them (${got.idleFps} → ${got.awakeFps})`)
  if (failures) console.log(got)
} finally {
  await browser.close()
}
console.log(failures ? `\nFAIL  ${failures}` : '\nPASS  no wasted work')
process.exit(failures ? 1 : 0)

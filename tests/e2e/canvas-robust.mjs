/**
 * The canvas survives everyday actions that used to freeze or desync it.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/canvas-robust.mjs [port]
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
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)
await page.evaluate(() => {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  c.getContext('2d').fillRect(0, 0, 64, 64)
  const url = c.toDataURL()
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  window.__t = {
    sleep,
    async layers(n, type = 'image') {
      const s = window.__store
      for (const l of [...s.getState().layers]) s.getState().removeNode(l.id)
      for (let i = 0; i < n; i++) s.getState().addLayer(url, `l${i}`, type)
      await sleep(500)
      return s.getState().layers.map((l) => l.id)
    },
    async ticks() {
      let n = 0
      const add = () => n++
      window.__engine.app.ticker.add(add, null, -100)
      await sleep(500)
      window.__engine.app.ticker.remove(add, null)
      return n
    },
  }
})

try {
  const masked = await page.evaluate(async () => {
    const [, bottom] = await __t.layers(2)
    __store.getState().setNodeMask(bottom, 'alpha')
    await __t.sleep(400)
    __store.getState().setFormatSize(1000, 1000)
    await __t.sleep(600)
    return __t.ticks()
  })
  check(masked > 2 && errors.length === 0, `changing the format with a mask keeps drawing (${masked} ticks)`)

  const swapped = await page.evaluate(async () => {
    const [, b, c] = await __t.layers(3)
    __store.getState().setNodeMask(c, 'alpha')
    await __t.sleep(400)
    __store.getState().removeNode(b)
    await __t.sleep(600)
    return __t.ticks()
  })
  check(swapped > 2 && errors.length === 0, `deleting the mask layer keeps drawing (${swapped} ticks)`)

  const thrown = await page.evaluate(async () => {
    await __t.layers(1)
    const engine = window.__engine
    const step = engine.step
    engine.step = () => {
      engine.step = step
      throw new Error('boom')
    }
    await __t.sleep(200)
    return __t.ticks()
  })
  check(thrown > 2, `one exception in a frame does not stop the loop (${thrown} ticks)`)

  const maps = await page.evaluate(async () => {
    const [id] = await __t.layers(1, 'video')
    const s = __store.getState()
    s.selectLayer(id)
    s.addEffect('speed')
    s.addGroup()
    await __t.sleep(600)
    const engine = window.__engine
    const first = engine.timeMaps.maps.get(id)?.key
    const fx = __store.getState().layers.flatMap((l) => l.effects)[0]
    __store.getState().selectLayer(id)
    const param = Object.keys(fx.params)[0]
    __store.getState().setParamBase(fx.id, param, fx.params[param].base * 0.5 + 7)
    await __t.sleep(600)
    return { first, second: engine.timeMaps.maps.get(id)?.key }
  })
  check(!!maps.first, 'a group does not erase the speed table of a video')
  check(!!maps.second && maps.first !== maps.second, 'moving «Velocidad» rebuilds the table')

  const kept = await page.evaluate(async () => {
    await __t.layers(0)
    __niveles.set('sh:probe:x', 1)
    __store.getState().addShape('rect')
    await __t.sleep(400)
    const id = __store.getState().layers[0].id
    __niveles.set(`sh:${id}:size`, 0.5)
    __store.getState().addLayer(document.createElement('canvas').toDataURL(), 'x', 'image')
    __store.getState().addEffect('blur')
    window.__engine.syncLayers(__store.getState().layers)
    return { own: __niveles.has(`sh:${id}:size`), stale: __niveles.has('sh:probe:x') }
  })
  check(kept.own && !kept.stale, 'shape envelopes survive a reconcile, stale ones do not')
} finally {
  await browser.close()
}
console.log(failures ? `\nFAIL  ${failures}` : '\nPASS  the canvas holds up')
process.exit(failures ? 1 : 0)

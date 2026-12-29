/**
 * Blend modes, checked against their formulas on real pixels.
 *
 * A mode the renderer does not know is silently drawn as «normal», so the only
 * way to notice is to read the colour that comes out, in the preview (PNG
 * snapshot) and in the offline render of the export.
 *
 *   node tests/e2e/mezclas.mjs 5199
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'ok   ' : 'FAIL '} ${name}${ok || !detail ? '' : ` — ${detail}`}`)
  if (!ok) failures++
}

const BOTTOM = [200, 80, 40]
const TOP = [100, 180, 220]
const overlay = (b, s) => (b <= 127.5 ? (2 * b * s) / 255 : 255 - (2 * (255 - b) * (255 - s)) / 255)
const EXPECTED = {
  normal: TOP,
  add: BOTTOM.map((b, i) => Math.min(255, b + TOP[i])),
  screen: BOTTOM.map((b, i) => 255 - ((255 - b) * (255 - TOP[i])) / 255),
  multiply: BOTTOM.map((b, i) => (b * TOP[i]) / 255),
  overlay: BOTTOM.map((b, i) => overlay(b, TOP[i])),
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

/** The colour at the centre of the stage, from the PNG export and from the offline render. */
const centre = () =>
  page.evaluate(async () => {
    const engine = window.__engine
    const read = async (source) => {
      const bitmap = await createImageBitmap(source)
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(bitmap, 0, 0)
      return [...ctx.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1).data].slice(0, 3)
    }
    const png = await read(await engine.snapshot('image/png', 1))
    engine.beginOffline(1, 0)
    try {
      for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 0)
      return { png, video: await read(engine.app.canvas) }
    } finally {
      engine.endOffline()
    }
  })

/** A bottom rectangle and a top one with `mode`: alone, grouped, with a trail or a filter, or masked. */
const scene = (mode, variant) =>
  page.evaluate(
    ([mode, variant, bottom, top]) => {
      const s = () => window.__store.getState()
      s().layers.slice().forEach((n) => s().removeNode(n.id))
      const hex = ([r, g, b]) => (r << 16) | (g << 8) | b
      window.__store.setState({
        format: { id: 't', label: 't', width: 320, height: 320 },
        canvasColor: '#111118',
      })
      for (const color of [bottom, top]) {
        s().addShape('rect')
        s().setShapeBase('width', 100)
        s().setShapeBase('height', 100)
        s().setShapeBase('fill', hex(color))
      }
      // The usual case in a real project: an image file with a filter on it.
      if (variant === 'image') {
        s().removeNode(s().layers[0].id)
        const canvas = Object.assign(document.createElement('canvas'), { width: 100, height: 100 })
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = `rgb(${top})`
        ctx.fillRect(0, 0, 100, 100)
        s().addLayer(canvas.toDataURL(), 'top.png', 'image')
        s().addEffect('pixelate')
      }
      const id = s().layers[0].id
      if (variant === 'trail') s().addEffect('trail')
      // Pixelating a flat square leaves its centre alone, but adds a filter.
      if (variant === 'effect') s().addEffect('pixelate')
      if (variant === 'masked') {
        s().addShape('rect')
        s().setShapeBase('width', 100)
        s().setShapeBase('height', 100)
        const [mask, a, b] = s().layers
        window.__store.setState({ layers: [{ ...mask, maskMode: 'alpha' }, a, b] })
        s().setLayerBlend(a.id, mode)
        return
      }
      if (variant === 'group') {
        // Both inside one group: the mode has to work within its container too.
        const [a, b] = s().layers
        s().addGroup()
        const group = s().layers.find((n) => n.children)
        window.__store.setState({ layers: [{ ...group, children: [a, b] }] })
      }
      s().setLayerBlend(id, mode)
    },
    [mode, variant, BOTTOM, TOP],
  )

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 3)

try {
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => !!window.__store && !!window.__projects?.getState().loadedId)
  for (const variant of ['plain', 'group', 'trail', 'effect', 'image', 'masked']) {
    for (const [mode, expected] of Object.entries(EXPECTED)) {
      await scene(mode, variant)
      await page.waitForTimeout(300)
      const got = await centre()
      const want = expected.map(Math.round)
      check(`${mode} (${variant}) in the PNG`, near(got.png, want), `${got.png} ≠ ${want}`)
      check(`${mode} (${variant}) in the video render`, near(got.video, want), `${got.video} ≠ ${want}`)
    }
  }
  check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' · '))
} finally {
  await browser.close()
}
process.exit(failures ? 1 : 0)

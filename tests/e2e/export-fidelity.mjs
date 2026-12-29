/**
 * The exported file matches the preview: nothing of the preparation leaks into
 * it, no effect is dropped on the way and nothing starts half loaded.
 *
 *   node tests/e2e/export-fidelity.mjs [port]
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name} (${detail})`)
  if (!ok) failures.push(name)
}

const rate = 8000
const wav = Buffer.alloc(44 + rate * 2 * 3)
wav.write('RIFF', 0)
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(rate, 24)
wav.writeUInt32LE(rate * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(wav.length - 44, 40)
for (let i = 0; i < rate * 3; i++) wav.writeInt16LE(Math.round(Math.sin(i / 3) * 3000), 44 + i * 2)

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
page.on('pageerror', (e) => console.log('   [page]', e.stack))
page.on('console', (m) => m.type() === 'error' && console.log('   [console]', m.text().slice(0, 700)))
try {
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)
  await page.locator('input[type=file][accept*="audio"]').first().setInputFiles({ name: 's.wav', mimeType: 'audio/wav', buffer: wav })
  await page.waitForFunction(() => window.__store.getState().trackLufs !== null)

  await page.evaluate(async () => {
    const { exportPngSequence } = await import('/src/engine/exporter.ts')
    const st = window.__store
    window.T = {
      wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      image(alpha) {
        const c = document.createElement('canvas')
        c.width = 320
        c.height = 180
        const g = c.getContext('2d')
        g.fillStyle = `rgba(255,255,255,${alpha})`
        g.fillRect(0, 0, 320, 180)
        return c.toDataURL('image/png')
      },
      reset() {
        for (const n of st.getState().layers.slice()) st.getState().removeNode(n.id)
        st.setState({ format: { id: 't', label: 't', width: 320, height: 180 }, canvasColor: '#000000' })
      },
      fx(type, params = {}) {
        st.getState().addEffect(type)
        const id = st.getState().layers[0].effects[0].id
        for (const [k, v] of Object.entries(params)) st.getState().setParamBase(id, k, v)
        return id
      },
      async red(blob, x = 160, y = 90) {
        const b = await createImageBitmap(blob)
        const c = document.createElement('canvas')
        c.width = b.width
        c.height = b.height
        const g = c.getContext('2d')
        g.drawImage(b, 0, 0)
        return g.getImageData(x, y, 1, 1).data[0]
      },
      async sequence(opts = {}) {
        const blobs = []
        const n = await exportPngSequence({
          range: { start: 0, end: 0.2 }, fps: 10, scale: 1, baseName: 'x',
          target: { folderName: 'x', writeFrame: async (_n, b) => void blobs.push(b) },
          onStage() {}, onProgress() {}, isCancelled: () => false, ...opts,
        })
        return { n, blobs }
      },
    }
  })

  const warm = await page.evaluate(async () => {
    T.reset()
    const s = window.__store.getState()
    s.selectLayer(s.addLayer(T.image(0.2), 'a.png', 'image'))
    T.fx('trail', { seconds: 4 })
    await T.wait(300)
    const { blobs } = await T.sequence()
    return T.red(blobs[0])
  })
  check('the shader warm-up leaves no trail in the first frame', Math.abs(warm - 51) < 8, `${warm}, expected ~51`)

  const paused = await page.evaluate(async () => {
    T.reset()
    const s = window.__store.getState()
    const e = window.__engine
    const id = s.addLayer(T.image(1), 'a.png', 'image')
    s.selectLayer(id)
    await T.wait(300)
    const quad = () => JSON.stringify(e.selectionQuads([id])[0]?.points.map((p) => [Math.round(p.x), Math.round(p.y)]))
    const frame = quad()
    T.fx('trail', { seconds: 4 })
    await T.wait(300)
    const added = await T.red(await e.snapshot('image/png', 1, 1))
    const sameFrame = quad() === frame
    await T.sequence()
    await T.wait(300)
    const exported = await T.red(await e.snapshot('image/png', 1, 1))
    await T.wait(300)
    return { added, sameFrame, exported }
  })
  check(
    'a layer with a trail shows while paused, also after an export',
    paused.added > 250 && paused.sameFrame && paused.exported > 250,
    JSON.stringify(paused),
  )

  const above = await page.evaluate(async () => {
    T.reset()
    const s = window.__store.getState()
    const id = s.addLayer(T.image(0.8), 'a.png', 'image')
    s.selectLayer(id)
    T.fx('trail', { seconds: 1 })
    T.fx('pixelate', { size: 10 })
    await T.wait(300)
    const e = window.__engine
    const count = () => e.views.get(id).trail.sprite.filters?.length ?? 0
    const before = count()
    e.beginOffline(1, 0)
    const during = count()
    e.endOffline()
    return { before, during, after: count() }
  })
  check('effects above the trail survive the export', above.before === 1 && above.during === 1 && above.after === 1, JSON.stringify(above))

  await page.route('**/slow.png', async (route) => {
    await new Promise((r) => setTimeout(r, 2500))
    await route.fulfill({ contentType: 'image/png', body: Buffer.from((await page.evaluate(() => T.image(1))).split(',')[1], 'base64') })
  })
  const late = await page.evaluate(async () => {
    T.reset()
    window.__store.getState().addLayer('/slow.png', 'slow.png', 'image')
    await T.wait(50)
    const { blobs } = await T.sequence()
    return T.red(blobs[0])
  })
  check('the export waits for the images still loading', late > 200, `${late}`)

  const depth = await page.evaluate(async () => {
    T.reset()
    const s = window.__store.getState()
    s.selectLayer(s.addLayer(T.image(1), 'a.png', 'image'))
    const map = document.createElement('canvas')
    map.width = 32
    map.height = 18
    map.getContext('2d').fillRect(0, 0, 32, 18)
    window.__depth.set(window.__store.getState().layers[0].imageUrl, map)
    T.fx('depthFog')
    await T.wait(400)
    const e = window.__engine
    return [await T.red(await e.snapshot('image/png', 1, 1)), await T.red(await e.snapshot('image/png', 1, 2))]
  })
  check('a x2 capture keeps the depth effect', Math.abs(depth[0] - depth[1]) < 6 && depth[0] < 250, depth.join(' / '))

  const again = await page.evaluate(async () => {
    const s = window.__store.getState()
    const id = s.layers[0].effects[0].id
    s.toggleEffect(id)
    await T.wait(300)
    window.__store.getState().toggleEffect(id)
    await T.wait(300)
    try {
      return await T.red(await window.__engine.snapshot('image/png', 1, 1))
    } catch (e) {
      return `threw ${e}`
    }
  })
  check('a depth effect can be switched off and on', again === depth[0], `${again}`)

  const scrub = await page.evaluate(async () => {
    T.reset()
    const st = window.__store
    const id = st.getState().addShape('rect')
    st.getState().selectLayer(id)
    const { effectLevels, shapeOwner, signalKey } = await import('/src/engine/levels.ts')
    const key = Object.keys(st.getState().layers[0].shape.params).find((k) => st.getState().layers[0].shape.params[k].mod)
    const layers = structuredClone(st.getState().layers)
    const mod = layers[0].shape.params[key].mod
    Object.assign(mod, { kind: 'audio', amount: 50, band: { low: 20, high: 4000 } })
    st.setState({ layers })
    await T.wait(300)
    effectLevels.clear()
    await window.__engine.previewAt(1.5)
    return effectLevels.get(signalKey(shapeOwner(id), key)) ?? 0
  })
  check('dragging the playhead updates a shape that follows the sound', scrub > 0, `${scrub}`)

  const frames = await page.evaluate(async () => {
    T.reset()
    const m = await import('/@id/mediabunny')
    const c = new OffscreenCanvas(320, 180)
    const g = c.getContext('2d')
    const out = new m.Output({ format: new m.Mp4OutputFormat(), target: new m.BufferTarget() })
    const src = new m.CanvasSource(c, { codec: 'vp9', bitrate: 4e6 })
    out.addVideoTrack(src, { frameRate: 30 })
    await out.start()
    // Each frame shows its own number as four black or white blocks.
    for (let i = 0; i < 60; i++) {
      for (let b = 0; b < 6; b++) {
        g.fillStyle = (i >> b) & 1 ? '#fff' : '#000'
        g.fillRect(b * 50, 0, 50, 180)
      }
      await src.add(i / 30, 1 / 30)
    }
    await out.finalize()
    window.__store.getState().addLayer(URL.createObjectURL(new Blob([out.target.buffer], { type: 'video/mp4' })), 'n.mp4', 'video')
    await T.wait(1000)
    const { blobs } = await T.sequence({ range: { start: 0, end: 1.5 }, fps: 30 })
    const seen = []
    for (const blob of blobs) {
      let n = 0
      for (let b = 0; b < 6; b++) if ((await T.red(blob, b * 50 + 25)) > 128) n |= 1 << b
      seen.push(n)
    }
    return seen
  })
  const wrong = frames.filter((n, i) => n !== i).length
  check('a 30 fps video exports frame by frame, none repeated', frames.length > 40 && wrong === 0, `${wrong} of ${frames.length} wrong`)

  const echo = await page.evaluate(async () => {
    T.reset()
    const s = window.__store.getState()
    const id = s.addLayer(T.image(1), 'a.png', 'image')
    s.selectLayer(id)
    T.fx('echo', { steps: 3 })
    await T.wait(300)
    const e = window.__engine
    e.beginOffline(2, 0)
    e.renderFrame(1 / 30, 0)
    const r = e.views.get(id).echo.slots[0].texture.source.resolution
    e.endOffline()
    return r
  })
  check('the echo is drawn at the export quality', echo === 2, `x${echo}`)

  const cancel = await page.evaluate(async () => {
    const client = window.__spectrogram
    const measure = client.medirSonoridad
    const { trackLufs } = window.__store.getState()
    window.__store.getState().setTrackLufs(null)
    client.medirSonoridad = () => new Promise(() => {})
    try {
      return String((await T.sequence({ isCancelled: () => true })).n)
    } catch (e) {
      return `threw ${e}`
    } finally {
      client.medirSonoridad = measure
      window.__store.getState().setTrackLufs(trackLufs)
    }
  })
  check('cancelling while the loudness is measured is not an error', cancel === 'null', cancel)
} finally {
  await browser.close()
}
process.exit(failures.length ? 1 : 0)

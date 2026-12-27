/**
 * Main-thread script time spent by the interface: while a slider is dragged and
 * while the song plays.
 *
 *   node scripts/bench-ui.mjs [port]
 */
import { chromium } from 'playwright'

const port = process.argv[2] ?? '5199'
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)

// A 30 s silent WAV, loaded the way a user would.
const rate = 8000
const wav = Buffer.alloc(44 + rate * 30 * 2)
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
await page.locator('input[type=file][accept*="audio"]').first().setInputFiles({ name: 's.wav', mimeType: 'audio/wav', buffer: wav })

await page.evaluate(async () => {
  const s = window.__store
  const c = document.createElement('canvas')
  c.width = c.height = 64
  for (let i = 0; i < 10; i++) s.getState().addLayer(c.toDataURL(), `l${i}`, 'image')
  for (const type of ['blur', 'rgbSplit', 'brightness', 'contrast', 'saturation', 'noise'])
    s.getState().addEffect(type)
})
// Keyframes on every control of the selected layer, so playback animates them.
await page.evaluate(() => {
  const s = window.__store
  const id = s.getState().selectedLayerId
  s.setState({
    layers: s.getState().layers.map((n) =>
      n.id !== id
        ? n
        : {
            ...n,
            effects: n.effects.map((e) => ({
              ...e,
              params: Object.fromEntries(
                Object.entries(e.params).map(([k, p]) => [
                  k,
                  { ...p, keys: [0, 5, 10, 20, 30].map((t, i) => ({ t, v: p.base + (i % 2) * 0.1, ease: 'linear' })) },
                ]),
              ),
            })),
          },
    ),
  })
})
await page.waitForTimeout(1500)

const cdp = await page.context().newCDPSession(page)
await cdp.send('Performance.enable')
const script = async () =>
  (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value

/** 120 edits of one value, one per frame. Returns ms of script per edit. */
const drag = async () => {
  const before = await script()
  await page.evaluate(async () => {
    const s = window.__store
    for (let i = 0; i < 120; i++) {
      const id = s.getState().selectedLayerId
      s.setState({
        layers: s.getState().layers.map((n) =>
          n.id !== id
            ? n
            : {
                ...n,
                effects: n.effects.map((e, j) =>
                  j ? e : { ...e, params: Object.fromEntries(Object.entries(e.params).map(([k, p]) => [k, { ...p, base: i / 10 }])) },
                ),
              },
        ),
      })
      await new Promise((r) => requestAnimationFrame(r))
    }
  })
  return +((((await script()) - before) * 1000) / 120).toFixed(2)
}

/** Ms of script per second of playback. */
const play = async () => {
  await page.getByRole('button', { name: 'Reproducir', exact: true }).click()
  await page.waitForTimeout(500)
  const before = await script()
  await page.waitForTimeout(4000)
  const spent = (await script()) - before
  const at = await page.evaluate(() => window.__audio.currentTime)
  if (at < 1) throw new Error(`the song is not playing (${at})`)
  await page.getByRole('button', { name: 'Pausar' }).click()
  return Math.round((spent * 1000) / 4)
}

const median = (v) => v.sort((a, b) => a - b)[1]
console.log(
  JSON.stringify({
    'drag: script ms per edit': median([await drag(), await drag(), await drag()]),
    'play: script ms per second': median([await play(), await play(), await play()]),
  }),
)
await browser.close()

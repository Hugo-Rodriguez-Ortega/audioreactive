/**
 * Nothing can be edited while the video renders frame by frame.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/export-lock.mjs [port]
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
let failures = 0
const check = (ok, what) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}`)
  if (!ok) failures++
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
// Without the file picker the export goes to Downloads, with no native dialog.
await page.addInitScript(() => delete window.showSaveFilePicker)
await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)

// A long silent WAV, so the render is still going when it is cancelled.
const rate = 8000
const wav = Buffer.alloc(44 + rate * 240 * 2)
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

try {
  await page.locator('input[type=file][accept*="audio"]').first().setInputFiles({ name: 's.wav', mimeType: 'audio/wav', buffer: wav })
  await page.evaluate(() => {
    const s = window.__store.getState()
    for (const n of [...s.layers]) s.removeNode(n.id)
    s.addLayer(document.createElement('canvas').toDataURL(), 'keep', 'image')
  })
  await page.getByRole('button', { name: '⏺ Exportar vídeo' }).click()
  await page.locator('dialog.export-lock').waitFor()
  await page.keyboard.press('Delete')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  const during = await page.evaluate(() => ({
    layers: window.__store.getState().layers.length,
    playing: window.__store.getState().isPlaying,
    open: !!document.querySelector('dialog:modal'),
  }))
  check(during.layers === 1 && !during.playing && during.open, `keys do nothing during the render (${JSON.stringify(during)})`)

  await page.getByRole('button', { name: /^Cancelar/ }).click()
  await page.locator('dialog.export-lock').waitFor({ state: 'detached', timeout: 20000 })
  await page.keyboard.press('Delete')
  check((await page.evaluate(() => window.__store.getState().layers.length)) === 0, 'cancelling unlocks the editor')
} finally {
  await browser.close()
}
console.log(failures ? `\nFAIL  ${failures}` : '\nPASS  the render is protected')
process.exit(failures ? 1 : 0)

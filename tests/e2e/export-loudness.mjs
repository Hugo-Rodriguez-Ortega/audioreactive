/**
 * An export started before the track's loudness is measured must wait for it:
 * otherwise the video reacts differently from the preview and from the next
 * export of the same project.
 *
 *   node tests/e2e/export-loudness.mjs [port]
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
await page.addInitScript(() => delete window.showSaveFilePicker)

const rate = 8000
const wav = Buffer.alloc(44 + rate * 2 * 2)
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
for (let i = 0; i < rate * 2; i++) wav.writeInt16LE(Math.round(Math.sin(i / 3) * 3000), 44 + i * 2)

let ok = false
try {
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__projects?.getState().loadedId && window.__engine)
  await page.locator('input[type=file][accept*="audio"]').first().setInputFiles({ name: 's.wav', mimeType: 'audio/wav', buffer: wav })
  await page.waitForFunction(() => window.__store.getState().trackLufs !== null)
  // As if the export had been pressed before the measurement arrived.
  await page.evaluate(() => window.__store.getState().setTrackLufs(null))
  await page.waitForTimeout(200)
  const download = page.waitForEvent('download', { timeout: 60000 })
  await page.getByRole('button', { name: '⏺ Exportar vídeo' }).click()
  await download
  const lufs = await page.evaluate(() => window.__store.getState().trackLufs)
  ok = lufs !== null
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  the export measured the loudness first (${lufs})`)
} finally {
  await browser.close()
}
process.exit(ok ? 0 : 1)

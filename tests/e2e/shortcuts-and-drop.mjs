/**
 * Shortcuts after using a slider, typing the stage size and dropping a file.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/shortcuts-and-drop.mjs [port]
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
let failures = 0
const check = (ok, what) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}`)
  if (!ok) failures++
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
try {
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__projects?.getState().loadedId)

  await page.evaluate(() => {
    const bytes = atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpN7QAAAABJRU5ErkJggg==',
    )
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], 'drop.png', { type: 'image/png' }))
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
  })
  await page.waitForTimeout(800)
  const count = () => page.evaluate(() => window.__store.getState().layers.length)
  check((await count()) === 1, 'a file dropped on the window becomes a layer')

  await page.evaluate(() => {
    const range = document.createElement('input')
    range.type = 'range'
    range.id = 'probe'
    document.body.append(range)
    range.focus()
  })
  await page.keyboard.press('Meta+z')
  check((await count()) === 0, '⌘Z works with a slider focused')

  const width = page.getByTitle('Ancho en píxeles').locator('input')
  await width.click()
  await page.keyboard.type('1280')
  await page.keyboard.press('Enter')
  check(
    (await page.evaluate(() => window.__store.getState().format.width)) === 1280,
    'the stage width can be typed',
  )

  // An unreadable image is announced, and the notice belongs to its project.
  const notice = page.locator('.warn-hint', { hasText: 'broken.png' })
  await page.locator('#layer-files').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') })
  check(await notice.waitFor({ timeout: 3000 }).then(() => true, () => false), 'an image that cannot be read is announced')
  await page.getByRole('button', { name: '📷 Cámara' }).click()
  const camera = page.locator('.warn-hint', { hasText: /cámara/i })
  check(await camera.waitFor({ timeout: 5000 }).then(() => true, () => false), 'a camera without permission is announced')
  const project = await page.evaluate(() => window.__projects.getState().loadedId)
  await page.getByRole('button', { name: '✚ Nuevo' }).click()
  await page.waitForFunction((id) => window.__projects.getState().loadedId !== id, project)
  await page.waitForTimeout(300)
  check((await camera.count()) + (await notice.count()) === 0, 'the notices of one project do not follow to the next')
  await page.locator('.size-row').screenshot({ path: '/tmp/udit_size_row.png' })
} finally {
  await browser.close()
}
console.log(failures ? `\nFAIL  ${failures}` : '\nPASS  shortcuts, size and drop')
process.exit(failures ? 1 : 0)

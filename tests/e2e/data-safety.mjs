/**
 * No work is lost without a word: undo after delete, failed writes, a second
 * tab and truncated project files.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/data-safety.mjs [port]
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${port}/`
let failures = 0
const check = (ok, what) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${what}`)
  if (!ok) failures++
}

const browser = await chromium.launch()
const context = await browser.newContext()
const ready = (page) => page.waitForFunction(() => window.__projects?.getState().loadedId)
const open = async () => {
  const page = await context.newPage()
  await page.goto(URL, { waitUntil: 'networkidle' })
  await ready(page)
  return page
}
const images = (page) =>
  page.evaluate(() => window.__store.getState().layers.map((l) => !!l.imageUrl))
const storedFiles = (page) =>
  page.evaluate(async () => {
    const persist = await import('/src/store/persist.ts')
    return (await persist.listProjectFileKeys(window.__projects.getState().activeId)).length
  })
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpN7QAAAABJRU5ErkJggg==',
  'base64',
)

try {
  const page = await open()
  await page
    .locator('input[type=file][accept^="image/*"]')
    .setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png })
  await page.waitForTimeout(1500)

  await page.keyboard.press('Delete')
  await page.waitForTimeout(300)
  await page.keyboard.press('Meta+z')
  await page.waitForTimeout(1000)
  await page.reload({ waitUntil: 'networkidle' })
  await ready(page)
  check((await images(page))[0] === true, 'delete, undo and reload keeps the image')

  // Reload inside the debounce window.
  await page.evaluate(() => window.__store.getState().setCanvasColor('#123456'))
  await page.reload({ waitUntil: 'networkidle' })
  await ready(page)
  check(
    (await page.evaluate(() => window.__store.getState().canvasColor)) === '#123456',
    'an edit made right before reloading survives',
  )

  const truncated = await page.evaluate(async () => {
    const projects = window.__projects.getState()
    const { blob } = await projects.exportActive()
    const before = window.__projects.getState().list.length
    let error = null
    await projects.importFromFile(new File([blob.slice(0, -20)], 'x.arproj')).catch((e) => (error = e.message))
    return { error, created: window.__projects.getState().list.length - before }
  })
  check(!!truncated.error && truncated.created === 0, 'a truncated .arproj is rejected')

  const second = await open()
  check(
    !!(await second.evaluate(() => window.__projects.getState().saveError)),
    'a second tab on the same project is told it does not save',
  )
  await second.close()

  await page.evaluate(() => {
    window.__put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    window.__store.getState().setCanvasColor('#654321')
  })
  await page.waitForTimeout(1200)
  check(await page.getByRole('alert').filter({ hasText: 'No se está guardando' }).isVisible(), 'a failed save shows a warning')
  await page.evaluate(() => (IDBObjectStore.prototype.put = window.__put))
  await page.waitForTimeout(6000)
  check(
    (await page.evaluate(() => window.__projects.getState().saveError)) === null,
    'and it saves by itself once writing works again',
  )

  await page.keyboard.press('Meta+a')
  await page.evaluate(() => {
    const s = window.__store.getState()
    for (const l of [...s.layers]) s.removeNode(l.id)
  })
  await page.waitForTimeout(800)
  await page.reload({ waitUntil: 'networkidle' })
  await ready(page)
  check((await storedFiles(page)) === 0, 'files of deleted layers are cleaned up on open')
} finally {
  await browser.close()
}
console.log(failures ? `\nFAIL  ${failures}` : '\nPASS  no work is lost in silence')
process.exit(failures ? 1 : 0)

/**
 * With a project open in two tabs, the second one can take it over: it starts
 * from what the first one saved, and the first one stops saving.
 *
 *   node tests/e2e/two-tabs.mjs [port]
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : ` (${detail})`}`)
  if (!ok) failures.push(name)
}
const browser = await chromium.launch()
const context = await browser.newContext()
const open = async () => {
  const page = await context.newPage()
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => window.__projects?.getState().loadedId)
  return page
}
const paint = (page, color) =>
  page.evaluate(async (c) => {
    window.__store.setState({ canvasColor: c })
    await new Promise((r) => setTimeout(r, 1200))
  }, color)
const color = (page) => page.evaluate(() => window.__store.getState().canvasColor)

try {
  const first = await open()
  await paint(first, '#111111')
  const second = await open()
  await paint(first, '#222222')
  await second.getByRole('button', { name: 'Editar aquí' }).click({ timeout: 5000 })
  await second.waitForFunction(() => !window.__projects.getState().switching && !window.__projects.getState().openElsewhere)
  check('the second tab opens what the first one saved', (await color(second)) === '#222222', await color(second))
  check('the first tab says it no longer saves', await first.evaluate(() => window.__projects.getState().openElsewhere))
  await paint(second, '#333333')
  await paint(first, '#444444')
  const third = await open()
  check('only the tab in control saves', (await color(third)) === '#333333', await color(third))
} catch (e) {
  check('the takeover works', false, String(e).split('\n')[0])
} finally {
  await browser.close()
}
process.exit(failures.length ? 1 : 0)

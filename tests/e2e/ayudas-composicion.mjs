/**
 * Composition aids: magnet, grid, align, lock and solo.
 *
 * What is looked for are plausible-looking failures: a solo or a grid that ends
 * up in the exported still, a locked layer that still drags, aids lost on reload.
 *
 *   node tests/e2e/ayudas-composicion.mjs 5199
 */
import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
let failed = 0
const check = (name, ok, detail = '') => {
  if (ok) console.log(`  ok    ${name}`)
  else {
    console.error(`  FAIL  ${name} ${detail}`)
    failed++
  }
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
const errors = []
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
const ready = async () => {
  await page.waitForFunction(() => window.__store && document.querySelector('.pixi-host canvas'))
  await page.waitForTimeout(1200)
}
await page.goto(`http://localhost:${port}/`)
await ready()

const state = (fn, arg) => page.evaluate(fn, arg)
const node = (id) => state((i) => window.__store.getState().layers.find((n) => n.id === i), id)
const still = () =>
  state(async () => {
    const blob = await window.__engine.snapshot('image/png', 1)
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))).join()
  })
const add = (x, y) =>
  state(([x, y]) => {
    const s = window.__store.getState
    const id = s().addShape('rect')
    s().setShapeBase('width', 20)
    s().setTransformBase('x', x)
    s().setTransformBase('y', y)
    return id
  }, [x, y])
/** Centre of a node's box, in window pixels. */
const centre = (id) =>
  state((i) => {
    const [q] = window.__engine.selectionQuads([i])
    const host = document.querySelector('.pixi-host').getBoundingClientRect()
    return {
      x: host.left + q.points.reduce((a, p) => a + p.x, 0) / 4,
      y: host.top + q.points.reduce((a, p) => a + p.y, 0) / 4,
    }
  }, id)
/** Drags a node so its centre ends `off` px right of the stage's centre line. */
const dragNearCentre = async (id, off) => {
  const from = await centre(id)
  const middle = await state(() => {
    const r = document.querySelector('.pixi-host canvas').getBoundingClientRect()
    return r.left + r.width / 2
  })
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(middle + off, from.y + 40, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(200)
}

const hasEngine = await state(() => !!window.__engine)
check('the engine is reachable', hasEngine)

const a = await add(-30, -20)
const b = await add(25, 20)
await page.waitForTimeout(400)

await dragNearCentre(a, 4)
check('magnet off: the layer stays where it is dropped', Math.abs((await node(a)).transform.x.base) > 0.05)
await state((i) => window.__store.getState().setTransformBase('x', -30), a)
await state(() => window.__store.getState().setTransformBase('y', -20))
await page.getByRole('button', { name: 'Imán' }).click()
await state((i) => window.__store.getState().selectLayer(i), a)
await page.waitForTimeout(200)
await dragNearCentre(a, 4)
const x = (await node(a)).transform.x.base
check('magnet on: it sticks to the stage centre', Math.abs(x) < 0.05, `x=${x}`)

await state((i) => window.__store.getState().selectLayers([i[0], i[1]], i[0]), [a, b])
await page.waitForTimeout(200)
await page.getByRole('button', { name: 'Alinear arriba' }).click()
await page.waitForTimeout(200)
const [ya, yb] = [(await node(a)).transform.y.base, (await node(b)).transform.y.base]
check('align top puts both at the same height', Math.abs(ya - yb) < 0.05, `${ya} ${yb}`)

const plain = await still()
await page.getByRole('button', { name: 'Retícula' }).click()
check('the grid is drawn over the canvas', (await page.locator('.guides-overlay .band').count()) > 0)
check('the grid is not in the exported still', (await still()) === plain)

await state((i) => window.__store.getState().toggleSolo(i), a)
await page.waitForTimeout(300)
check('solo shows its notice', await page.locator('.solo-notice').isVisible())
check('solo does not change the exported still', (await still()) === plain)
const soloVisible = await state((i) => window.__engine.isOutOfSpan(i), b)
check('solo hides the others on screen', soloVisible)
await page.locator('.solo-notice button').click()

await state((i) => window.__store.getState().selectLayer(i), b)
await state((i) => window.__store.getState().toggleLayerLocked(i), b)
await page.waitForTimeout(300)
const before = (await node(b)).transform.x.base
const from = await centre(b)
await page.mouse.move(from.x, from.y)
await page.mouse.down()
await page.mouse.move(from.x + 60, from.y + 30, { steps: 6 })
await page.mouse.up()
await page.keyboard.press('ArrowRight')
check('a locked layer is neither dragged nor nudged', (await node(b)).transform.x.base === before)

await page.waitForTimeout(2500)
await page.reload()
await ready()
const saved = await state(() => {
  const s = window.__store.getState()
  return { guides: s.guides, locked: s.layers.filter((n) => n.locked).length, solo: s.soloId }
})
check(
  'aids and lock survive a reload, solo does not',
  saved.guides.snap && saved.guides.grid && saved.locked === 1 && saved.solo === null,
  JSON.stringify(saved),
)

check('no console errors', errors.length === 0, errors[0])
await browser.close()
process.exit(failed ? 1 : 0)

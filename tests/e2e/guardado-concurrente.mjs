/**
 * Ways of losing work without a message (audit BUG-9 and BUG-10):
 *  - an edit made while a project's audio is still loading was never saved;
 *  - renaming or deleting raced the autosave: one write undid the other;
 *  - going back to the state being written left the in-between one on disk.
 *
 *   node tests/e2e/guardado-concurrente.mjs 5199
 */

import { chromium } from 'playwright'

const port = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const failures = []
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(name)
}

const browser = await chromium.launch()
const page = await browser.newPage()
const ready = () =>
  page.waitForFunction(() => !!window.__projects?.getState().loadedId && !!window.__store, null, {
    timeout: 15000,
  })

try {
  await page.goto(`http://localhost:${port}/`, { waitUntil: 'networkidle' })
  await ready()

  const raced = await page.evaluate(async () => {
    const db = await import('/src/store/persist.ts')
    const doc = (color) => ({ formatId: 'x', canvasColor: color, layers: [], selectedLayerId: null, audioName: null })

    const a = await db.createProject('before')
    await Promise.all([db.saveProjectDoc(a.id, doc('#111111')), db.renameProject(a.id, 'after')])
    const renamed = await db.loadProject(a.id)

    const b = await db.createProject('doomed')
    await db.saveFileBlob(db.audioKey(b.id), { blob: new Blob(['x']), name: 'x' })
    await Promise.all([db.saveProjectDoc(b.id, doc('#222222')), db.deleteProject(b.id)])
    const deleted = await db.loadProject(b.id)
    const files = await db.listProjectFileKeys(b.id)
    await db.deleteProject(a.id)
    return { name: renamed.name, color: renamed.doc?.canvasColor, deleted, files: files.length }
  })
  check('rename and autosave both survive', raced.name === 'after' && raced.color === '#111111', JSON.stringify(raced))
  check('a deleted project stays deleted, with no files', raced.deleted === null && raced.files === 0, JSON.stringify(raced))

  // A project with audio, whose loading is slowed down.
  const id = await page.evaluate(async () => {
    const db = await import('/src/store/persist.ts')
    const projects = window.__projects.getState()
    const first = projects.activeId
    window.__store.getState().addShape('rect')
    await db.saveFileBlob(db.audioKey(first), { blob: new Blob(['x']), name: 'song.mp3' })
    await projects.createNew()
    window.__audio.loadFile = () => new Promise((r) => setTimeout(r, 2500))
    return first
  })
  await page.evaluate((id) => {
    void window.__projects.getState().switchTo(id)
  }, id)
  await page.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 5000 })
  await page.evaluate(() => {
    const s = window.__store.getState()
    s.renameLayer(s.layers[0].id, 'edited while loading')
  })
  await page.waitForFunction(() => !window.__projects.getState().switching, null, { timeout: 10000 })
  await page.waitForTimeout(1500)
  const name = await page.evaluate(async (id) => {
    const db = await import('/src/store/persist.ts')
    return (await db.loadProject(id)).doc.layers[0].name
  }, id)
  check('an edit made while the audio loads is saved', name === 'edited while loading', name)

  // Red is held mid-write; blue is queued; then back to red once red is written.
  const color = await page.evaluate(async () => {
    const db = await import('/src/store/persist.ts')
    const projects = window.__projects
    const paint = (canvasColor) => window.__store.setState({ canvasColor })
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const save = projects.getState().saveActive
    let release
    const held = new Promise((r) => (release = r))
    const started = new Promise((r) => {
      projects.setState({
        saveActive: async (...args) => {
          projects.setState({ saveActive: save })
          r()
          await held
          return save(...args)
        },
      })
    })
    paint('#ff0000')
    await started
    paint('#0000ff')
    release()
    await wait(150)
    paint('#ff0000')
    await wait(1500)
    return (await db.loadProject(projects.getState().activeId)).doc.canvasColor
  })
  check('going back to the state being saved is saved too', color === '#ff0000', color)
} finally {
  await browser.close()
}

console.log(failures.length ? `\n${failures.length} FAILURES` : '\nAll green')
process.exit(failures.length ? 1 : 0)

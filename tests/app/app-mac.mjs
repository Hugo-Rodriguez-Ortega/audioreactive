/**
 * The packaged Mac app, from start to end: start, edit, quit, open again, save
 * the project and a video, import, and quit half way through a save.
 *
 *   pnpm app:mac --test && pnpm test:app
 *
 * Nothing shows on screen (desktop/hidden.cjs) and the profile is a throwaway
 * one. What it cannot cover: the real save dialog and opening with a double click.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright'

const bundle = resolve(process.argv[2] ?? 'release/test/Audio Reactive-darwin-arm64/Audio Reactive.app')
const shots = process.env.SHOTS
const dir = mkdtempSync(join(tmpdir(), 'ar-app-test-'))

const failures = []
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(name)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (what, probe, ms = 60_000) => {
  const start = Date.now()
  for (;;) {
    const value = await probe()
    if (value) return value
    if (Date.now() - start > ms) throw new Error(`Timed out: ${what}`)
    await sleep(200)
  }
}

let app
let page
const errors = []

async function open() {
  app = await _electron.launch({
    executablePath: join(bundle, 'Contents/MacOS/Audio Reactive'),
    args: [`--user-data-dir=${join(dir, 'profile')}`],
  })
  page = await app.firstWindow()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.locator('.project-name').waitFor()
  await page.evaluate(() => {
    window.showSaveFilePicker = async ({ suggestedName }) =>
      (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true })
  })
  await app.evaluate(({ session }) => {
    globalThis.outside = []
    session.defaultSession.webRequest.onBeforeRequest((details, done) => {
      if (/^(https?|wss?):/.test(details.url)) globalThis.outside.push(details.url)
      done({})
    })
  })
}

/** Quits like ⌘Q and returns how long the process took to go away. */
async function quit() {
  const child = app.process()
  const gone = new Promise((r) => child.once('exit', r))
  const start = Date.now()
  // Not awaited: the answer may never come from a process that is leaving.
  app.evaluate(({ app }) => app.quit()).catch(() => {})
  if ((await Promise.race([gone, sleep(20_000).then(() => 'late')])) === 'late') child.kill('SIGKILL')
  return Date.now() - start
}

/**
 * What the app wrote to the file it was given. The save dialog cannot be
 * answered without showing it, so it is replaced from here (never in the app)
 * by a real file handle in the page's private storage.
 */
async function savedFile(name) {
  const base64 = await page.evaluate(async (name) => {
    const root = await navigator.storage.getDirectory()
    const handle = await root.getFileHandle(name).catch(() => null)
    const file = await handle?.getFile()
    if (!file?.size) return null
    const reader = new FileReader()
    await new Promise((r) => ((reader.onload = r), reader.readAsDataURL(file)))
    return reader.result.split(',')[1]
  }, name)
  return base64 && Buffer.from(base64, 'base64')
}

function wav(seconds) {
  const rate = 22050
  const n = rate * seconds
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0)
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 8000), 44 + i * 2)
  return b
}

const layers = () => page.locator('.layer-row').count()

try {
  console.log('Start:')
  await open()
  const shown = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isVisible()))
  if (shown) throw new Error('This is not the test build: run pnpm app:mac --test')
  const env = await page.evaluate(async () => {
    const status = (url) => fetch(url).then((r) => r.status, () => 0)
    return {
      origin,
      isolated: crossOriginIsolated,
      node: typeof globalThis.require + typeof globalThis.process,
      escapes: [await status('/..%2fmain.cjs'), await status('/..%2f..%2f..%2f..%2f..%2f..%2f..%2f..%2fetc%2fhosts')],
      popups: [window.open('https://example.com'), window.open('file:///etc/hosts')].map(String),
      geolocation: (await navigator.permissions.query({ name: 'geolocation' })).state,
      microphone: (await navigator.permissions.query({ name: 'microphone' })).state,
    }
  })
  errors.length = 0 // the refusals above are logged as errors
  check('the origin is the fixed one', env.origin === 'app://localhost', env.origin)
  check('it is isolated, so the stems can use threads', env.isolated)
  check('the page has no Node', env.node === 'undefinedundefined', env.node)
  check('the protocol does not leave its folder', env.escapes.every((s) => s === 403), String(env.escapes))
  check('outside windows are refused', env.popups.every((p) => p === 'null'), String(env.popups))
  check('only the permissions it uses', env.geolocation === 'denied' && env.microphone !== 'denied', JSON.stringify(env))

  console.log('Save and open again:')
  await page.locator('.project-name').fill('Mac test')
  await page.locator('.project-name').press('Enter')
  const audio = page.locator('input[type=file][accept*="audio"]').first()
  await audio.setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav(2) })
  await page.getByText('tone.wav').first().waitFor()
  const before = await layers()
  await page.locator('select').filter({ has: page.locator('option[value="ellipse"]') }).first().selectOption('ellipse')
  await until('the new layer', async () => (await layers()) === before + 1)
  // Straight away, inside the autosave's delay, and with the page busy: that is
  // how the last edit used to be lost.
  await page.evaluate(() => void setTimeout(() => { for (const t = Date.now(); Date.now() - t < 3000; ); }))
  await sleep(150)
  const first = await quit()
  check('it quits within 10 s', first < 10_000, `${first} ms`)
  await open()
  check('the project is still there', (await page.locator('.project-name').inputValue()) === 'Mac test')
  await until('the restored layers', async () => (await layers()) > 0)
  check('with its last edit', (await layers()) === before + 1, `${await layers()} of ${before + 1}`)
  await page.getByText('tone.wav').first().waitFor()
  check('and its audio', true)

  console.log('Project file:')
  await page.getByRole('button', { name: '⤓ Export', exact: true }).click()
  await until('the project file', () => page.locator('.project-save', { hasText: 'Mac test.arproj (' }).count())
  const project = join(dir, 'Mac test.arproj')
  const written = await savedFile('Mac test.arproj')
  check('it is written, not empty', written?.length > 1000, `${written?.length} bytes`)
  writeFileSync(project, written)
  await page.getByRole('button', { name: '✚ New', exact: true }).click()
  await until('the new project', async () => (await page.locator('.project-row').count()) === 2)
  await page.locator('input[accept=".arproj"]').setInputFiles(project)
  await until('the imported project', async () => (await page.locator('.project-row').count()) === 3)
  await until('its layers', async () => (await layers()) === before + 1)
  check('it opens as another project, with its layers', true)

  console.log('Video:')
  const exportButton = page.getByRole('button', { name: /Export video/ })
  await until('the export button', () => exportButton.isEnabled())
  await exportButton.click()
  if (shots) await sleep(400).then(() => page.screenshot({ path: join(shots, 'exporting.png') }))
  const video = await until('the video', async () => {
    const file = await savedFile('audioreactive-1920x1080-30fps.mp4')
    return file?.includes('moov') && file
  }, 120_000)
  check('it is a finished MP4', video.subarray(4, 8).toString() === 'ftyp' && video.length > 10_000, `${video.length} bytes`)
  if (shots) await page.screenshot({ path: join(shots, 'app.png') })

  console.log('Quit while a file is being written:')
  await app.evaluate(({ dialog }) => {
    globalThis.asked = 0
    globalThis.answer = 0 // keep saving
    dialog.showMessageBoxSync = () => (globalThis.asked++, globalThis.answer)
  })
  page.on('dialog', () => {}) // or Playwright answers a dialog that Electron never opens
  await page.evaluate(() => addEventListener('beforeunload', (e) => e.preventDefault()))
  await app.evaluate(({ app }) => app.quit())
  await until('the question', () => app.evaluate(() => globalThis.asked === 1))
  check('it asks, and stays if told to', !(await page.isClosed()))

  const outside = await app.evaluate(() => globalThis.outside)
  check('nothing was asked of the network', outside.length === 0, outside.join(' '))
  check('no errors in the page', errors.length === 0, errors.join(' | '))
  // Last: Playwright waits forever for a refused navigation to finish.
  await page.evaluate(() => void (location.href = 'https://example.com/'))
  await sleep(500)
  check('outside navigation is refused', page.url() === 'app://localhost/', page.url())
  await app.evaluate(() => void (globalThis.answer = 1)) // quit anyway
  const last = await quit()
  check('it quits when told to anyway', last < 10_000, `${last} ms`)
} catch (error) {
  console.error(error)
  failures.push(String(error))
} finally {
  app?.process().kill('SIGKILL')
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
console.log(failures.length ? `\n${failures.length} failed` : '\nAll good')
process.exit(failures.length ? 1 : 0)

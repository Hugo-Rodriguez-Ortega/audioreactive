// The Mac app: one window showing the same build as the web, with no bridge to
// Node (there is no preload on purpose).
const { app, BrowserWindow, Menu, dialog, net, protocol, session } = require('electron')
const { join, sep } = require('node:path')
const { pathToFileURL } = require('node:url')

// NEVER change this: the projects live in IndexedDB, which belongs to the origin.
const ORIGIN = 'app://localhost'
const ROOT = join(__dirname, 'app')

// Microphone and camera, sound of the computer, saving to disk, installed fonts
// and storage that is not evicted. Anything else is refused.
const ALLOWED = new Set(['media', 'display-capture', 'fileSystem', 'local-fonts', 'persistent-storage', 'fullscreen'])

const isOurs = (url) => url === ORIGIN || url.startsWith(`${ORIGIN}/`)

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
])
app.enableSandbox()

async function serve(request) {
  const { host, pathname } = new URL(request.url)
  let file
  try {
    file = join(ROOT, decodeURIComponent(pathname === '/' ? '/index.html' : pathname))
  } catch {
    return new Response('', { status: 400 })
  }
  if (host !== 'localhost' || !file.startsWith(ROOT + sep)) return new Response('', { status: 403 })
  const found = await net.fetch(pathToFileURL(file).href).catch(() => null)
  if (!found) return new Response('', { status: 404 })
  const headers = new Headers(found.headers)
  // Cross-origin isolation: without it the stems run on a single thread.
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
  headers.set('Cross-Origin-Resource-Policy', 'same-origin')
  return new Response(found.body, { status: found.status, headers })
}

app.on('web-contents-created', (_event, contents) => {
  const stay = (event) => {
    if (!isOurs(event.url)) event.preventDefault()
  }
  contents.on('will-navigate', stay)
  contents.on('will-frame-navigate', stay)
  contents.on('will-redirect', stay)
  contents.on('will-attach-webview', (event) => event.preventDefault())
  // The sound check page is the only thing the app opens in another window.
  contents.setWindowOpenHandler(({ url }) => ({
    action: url === `${ORIGIN}/diagnostico.html` ? 'allow' : 'deny',
  }))
  // The page holds the close while a project file is being written. Electron
  // shows nothing by itself: the window would just ignore ⌘Q.
  contents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(BrowserWindow.fromWebContents(contents), {
      type: 'warning',
      message: 'A project file is still being saved.',
      detail: 'If you leave now, that file will be incomplete.',
      buttons: ['Keep saving', 'Leave anyway'],
      defaultId: 0,
      cancelId: 0,
    })
    if (choice === 1) event.preventDefault()
  })
})

function openWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#111118',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  // Electron gives a closing page about half a second and then kills it. If it
  // was busy, its `pagehide` never ran and the last edit was lost: run it first,
  // with time, and close afterwards.
  let saved = false
  win.on('close', (event) => {
    if (saved) {
      saved = false // the page may still refuse to close
      return
    }
    event.preventDefault()
    const page = win.webContents
    const save = page.isCrashed()
      ? Promise.resolve()
      : page.executeJavaScript("dispatchEvent(new Event('pagehide')), undefined").catch(() => {})
    void Promise.race([save, new Promise((done) => setTimeout(done, 10_000))]).then(() => {
      saved = true
      if (!win.isDestroyed()) win.close()
    })
  })
  void win.loadURL(`${ORIGIN}/`)
}

// Two copies writing to the same storage would damage it.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(() => {
    protocol.handle('app', serve)
    const ses = session.defaultSession
    ses.setPermissionRequestHandler((contents, permission, callback) =>
      callback(ALLOWED.has(permission) && isOurs(contents.getURL())),
    )
    ses.setPermissionCheckHandler((_contents, permission, origin) => ALLOWED.has(permission) && isOurs(origin))
    // Only the sound is wanted. The API demands a video track, which the app
    // stops at once: giving it our own window avoids the screen recording permission.
    ses.setDisplayMediaRequestHandler((request, callback) =>
      callback(request.frame && isOurs(request.frame.url) ? { video: request.frame, audio: 'loopback' } : null),
    )
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(
        ['appMenu', 'fileMenu', 'editMenu', 'viewMenu', 'windowMenu'].map((role) => ({ role })),
      ),
    )
    openWindow()
  })
}

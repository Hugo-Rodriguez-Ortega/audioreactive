// Servidor estático de Audio Reactive para el paquete distribuible (alternativa
// al de Python, por si el Mac no lo tiene). Mismas cabeceras, sin dependencias.
// Uso: node servidor.mjs <carpeta-app> [puerto]
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { createReadStream, statSync } from 'node:fs'
import { join, normalize, extname, resolve } from 'node:path'

const RAIZ = resolve(process.argv[2])
const puerto = Number(process.argv[3] || 5173)

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

const servidor = createServer((req, res) => {
  let ruta
  try {
    ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  } catch {
    return res.writeHead(404).end()
  }
  if (ruta.endsWith('/')) ruta += 'index.html'
  const fichero = normalize(join(RAIZ, ruta))
  if (!fichero.startsWith(RAIZ)) return res.writeHead(403).end()
  let st
  try {
    st = statSync(fichero)
  } catch {
    return res.writeHead(404).end()
  }
  if (!st.isFile()) return res.writeHead(404).end()
  res.writeHead(200, {
    'Content-Type': TIPOS[extname(fichero).toLowerCase()] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'no-cache',
  })
  createReadStream(fichero).pipe(res)
})

// Someone answers on this address, one of the two Chrome may use for `localhost`.
const responde = (direccion) =>
  new Promise((listo) => {
    const s = connect({ host: direccion, port: puerto, timeout: 1000 })
    const fin = (si) => {
      s.destroy()
      listo(si)
    }
    s.on('connect', () => fin(true)).on('error', () => fin(false)).on('timeout', () => fin(false))
  })

// Never another port: Chrome keeps the projects per address, port included, so
// the app would open empty.
function ocupado() {
  console.error(`Audio Reactive needs port ${puerto}, and another program is using it.
Your projects are safe: they are stored under that address.
- If Audio Reactive is already open in another Terminal window, use that one.
- If not, close the program using the port (or restart the Mac) and start again.`)
  process.exit(1)
}

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') ocupado()
  else throw e
})
servidor.on('listening', () => console.log(`http://localhost:${puerto}`))
if ((await Promise.all(['127.0.0.1', '::1'].map(responde))).includes(true)) ocupado()
servidor.listen(puerto, '127.0.0.1')

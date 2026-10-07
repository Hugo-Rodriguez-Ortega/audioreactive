// Servidor estático de Audio Reactive para el paquete distribuible (alternativa
// al de Python, por si el Mac no lo tiene). Mismas cabeceras, sin dependencias.
// Uso: node servidor.mjs <carpeta-app> [puerto-inicial]
import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { join, normalize, extname, resolve } from 'node:path'

const RAIZ = resolve(process.argv[2])
let puerto = Number(process.argv[3] || 5173)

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
  let ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname)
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

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') servidor.listen(++puerto, '127.0.0.1')
  else throw e
})
servidor.on('listening', () => console.log(`http://localhost:${puerto}`))
servidor.listen(puerto, '127.0.0.1')

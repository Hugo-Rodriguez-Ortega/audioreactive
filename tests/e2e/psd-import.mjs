/**
 * Importar un `.psd` con sus CAPAS separadas (nota de Hugo del 2026-09-19).
 *
 * El PSD de prueba se fabrica en el propio navegador con la misma librería que
 * lo lee (`ag-psd` escribe además de leer), así no hace falta guardar un
 * binario en el repositorio ni tener Photoshop. Lleva tres capas —un fondo
 * rojo entero, un cuadrado verde arriba a la izquierda y un grupo con un
 * cuadrado azul— y se comprueba que:
 *
 *   - entra un nodo por capa, con los grupos y en el orden de Photoshop;
 *   - cada capa cae en su sitio (el verde arriba a la izquierda, el azul abajo
 *     a la derecha) y con el tamaño que tenía;
 *   - se conservan opacidad, modo de fusión y capas ocultas;
 *   - un fichero que no es un PSD avisa y no crea capas.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/psd-import.mjs 5199
 */

import { chromium } from 'playwright'
import { writePsdBuffer } from 'ag-psd'

const puerto = process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

const fallos = []
const check = (nombre, condicion, detalle = '') => {
  if (condicion) console.log(`  ok    ${nombre}`)
  else {
    console.error(`  FAIL  ${nombre}${detalle ? ` — ${detalle}` : ''}`)
    fallos.push(nombre)
  }
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1500, height: 950 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') erroresConsola.push(m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, { timeout: 15000 })
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({
      format: { id: 't', label: 't', width: 400, height: 400 },
      canvasColor: '#000000',
    })
  })

  // El PSD de prueba se escribe aquí, con la misma librería que lo lee: así no
  // hace falta guardar un binario en el repositorio ni tener Photoshop. Se
  // construye con `imageData` en vez de lienzos, que en Node no existen.
  const pinta = (r, g, b, w, h) => {
    const data = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = r
      data[i * 4 + 1] = g
      data[i * 4 + 2] = b
      data[i * 4 + 3] = 255
    }
    return { width: w, height: h, data }
  }
  const bytes = writePsdBuffer(
    {
      width: 400,
      height: 400,
      children: [
        // En Photoshop el primero de la lista es el de ABAJO.
        { name: 'fondo', left: 0, top: 0, right: 400, bottom: 400, imageData: pinta(224, 32, 32, 400, 400) },
        {
          name: 'verde',
          left: 0,
          top: 0,
          right: 100,
          bottom: 100,
          opacity: 0.5,
          blendMode: 'multiply',
          imageData: pinta(32, 224, 64, 100, 100),
        },
        {
          name: 'oculta',
          left: 150,
          top: 150,
          right: 250,
          bottom: 250,
          hidden: true,
          imageData: pinta(255, 255, 255, 100, 100),
        },
        {
          name: 'grupo',
          children: [
            { name: 'azul', left: 300, top: 300, right: 400, bottom: 400, imageData: pinta(32, 64, 224, 100, 100) },
          ],
        },
      ],
    },
    { generateThumbnail: false },
  )
  check('el PSD de prueba se ha podido escribir', bytes.length > 1000, `${bytes.length} bytes`)

  await pagina.setInputFiles('input[accept=".psd,image/vnd.adobe.photoshop"]', {
    name: 'montaje.psd',
    mimeType: 'image/vnd.adobe.photoshop',
    buffer: Buffer.from(bytes),
  })
  await pagina.waitForFunction(() => window.__store.getState().layers[0]?.children?.length > 0, null, { timeout: 15000 })
  await pagina.waitForTimeout(600)

  const arbol = await pagina.evaluate(() => {
    const plano = (n) => ({
      nombre: n.name,
      kind: n.kind,
      visible: n.visible,
      blend: n.blend,
      opacidad: n.transform.opacity.base,
      x: n.transform.x.base,
      y: n.transform.y.base,
      escala: n.transform.scale.base,
      hijos: n.kind === 'group' ? n.children.map(plano) : undefined,
    })
    return window.__store.getState().layers.map(plano)
  })
  const raiz = arbol[0]
  check('el PSD entra como un grupo con el nombre del fichero', raiz.kind === 'group' && raiz.nombre === 'montaje', `${raiz.kind} · ${raiz.nombre}`)

  const hijos = raiz.hijos ?? []
  check(
    'un nodo por capa y en el orden de Photoshop (la última, arriba)',
    hijos.map((h) => h.nombre).join(',') === 'grupo,oculta,verde,fondo',
    hijos.map((h) => h.nombre).join(','),
  )
  check('los grupos del PSD son grupos aquí', hijos[0]?.kind === 'group' && hijos[0]?.hijos?.[0]?.nombre === 'azul', JSON.stringify(hijos[0]?.hijos?.map((h) => h.nombre)))

  const verde = hijos.find((h) => h.nombre === 'verde')
  check('la capa pequeña se coloca en su esquina', verde && verde.x === -37.5 && verde.y === -37.5, JSON.stringify([verde?.x, verde?.y]))
  check('y con el tamaño que tenía en el PSD', verde && Math.abs(verde.escala - 0.25) < 0.001, String(verde?.escala))
  check('conserva la opacidad y la fusión', verde?.opacidad === 50 && verde?.blend === 'multiply', `${verde?.opacidad} · ${verde?.blend}`)
  check('una capa oculta entra oculta', hijos.find((h) => h.nombre === 'oculta')?.visible === false)

  const azul = hijos[0]?.hijos?.[0]
  check('la capa de dentro del grupo también cae en su sitio', azul && azul.x === 37.5 && azul.y === 37.5, JSON.stringify([azul?.x, azul?.y]))

  // Lo que se ve: verde arriba a la izquierda, azul abajo a la derecha.
  const pixeles = await pagina.evaluate(async () => {
    const e = window.__engine
    e.beginOffline(1, 0)
    try {
      e.renderFrame(1 / 30, 0)
      const o = document.createElement('canvas')
      o.width = 400
      o.height = 400
      const ctx = o.getContext('2d')
      ctx.drawImage(e.app.canvas, 0, 0, 400, 400)
      const leer = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
      return { arribaIzq: leer(50, 50), abajoDer: leer(350, 350), centro: leer(200, 200) }
    } finally {
      e.endOffline()
    }
  })
  check('el azul del grupo se pinta abajo a la derecha', pixeles.abajoDer[2] > 120 && pixeles.abajoDer[0] < 120, pixeles.abajoDer.join(','))
  check('el fondo rojo se ve donde no hay nada encima', pixeles.centro[0] > 150 && pixeles.centro[2] < 100, pixeles.centro.join(','))
  check('el verde a la mitad y multiplicando oscurece su esquina', pixeles.arribaIzq[0] < 200, pixeles.arribaIzq.join(','))

  // Un fichero que no es PSD: avisa y no crea capas.
  const antes = await pagina.evaluate(() => window.__store.getState().layers.length)
  await pagina.setInputFiles('input[accept=".psd,image/vnd.adobe.photoshop"]', {
    name: 'malo.psd',
    mimeType: 'image/vnd.adobe.photoshop',
    buffer: Buffer.from('esto no es un psd'),
  })
  await pagina.waitForSelector('.warn-hint', { timeout: 8000 })
  const despues = await pagina.evaluate(() => window.__store.getState().layers.length)
  check('un fichero que no es PSD avisa y no crea capas', despues === antes, `${antes}→${despues}`)

  // --- Máscara de capa y lo que Photoshop hace y aquí no -------------------
  // La máscara es un canal aparte: sin aplicarla, la capa entra ENTERA y el
  // montaje no se parece al de Photoshop (lo dijo Hugo el 2026-09-19).
  const mascara = (w, h, mitad) => {
    const data = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        const v = x < mitad ? 255 : 0
        data[i] = v
        data[i + 1] = v
        data[i + 2] = v
        data[i + 3] = 255
      }
    }
    return { width: w, height: h, data }
  }
  const conMascaraPsd = writePsdBuffer(
    {
      width: 400,
      height: 400,
      children: [
        {
          name: 'enmascarada',
          left: 0,
          top: 0,
          right: 400,
          bottom: 400,
          imageData: pinta(32, 224, 64, 400, 400),
          // Media máscara: la mitad izquierda se ve, la derecha no.
          mask: { left: 0, top: 0, right: 400, bottom: 400, imageData: mascara(400, 400, 200), defaultColor: 0 },
        },
        {
          name: 'con estilo',
          left: 0,
          top: 0,
          right: 50,
          bottom: 50,
          imageData: pinta(255, 255, 255, 50, 50),
          effects: { dropShadow: [{ distance: { value: 5, units: 'Pixels' } }] },
        },
      ],
    },
    { generateThumbnail: false },
  )
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
  })
  await pagina.setInputFiles('input[accept=".psd,image/vnd.adobe.photoshop"]', {
    name: 'mascaras.psd',
    mimeType: 'image/vnd.adobe.photoshop',
    buffer: Buffer.from(conMascaraPsd),
  })
  await pagina.waitForFunction(() => window.__store.getState().layers.length === 1, null, { timeout: 15000 })
  await pagina.waitForTimeout(700)

  const conMascara = await pagina.evaluate(() => {
    const e = window.__engine
    e.beginOffline(1, 0)
    try {
      e.renderFrame(1 / 30, 0)
      const o = document.createElement('canvas')
      o.width = 400
      o.height = 400
      const ctx = o.getContext('2d')
      ctx.drawImage(e.app.canvas, 0, 0, 400, 400)
      const leer = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
      return { izq: leer(100, 300), der: leer(300, 300) }
    } finally {
      e.endOffline()
    }
  })
  check('la máscara de capa se aplica: se ve su mitad', conMascara.izq[1] > 120, conMascara.izq.join(','))
  check('y la otra mitad no se dibuja', conMascara.der[1] < 60, conMascara.der.join(','))

  const avisoEstilos = await pagina.locator('.warn-hint').first().textContent().catch(() => '')
  check(
    'avisa por su nombre de las capas con estilos que no se pueden importar',
    /con estilo/.test(avisoEstilos ?? '') && /rasterizar/i.test(avisoEstilos ?? ''),
    avisoEstilos ?? '',
  )

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

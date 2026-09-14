/**
 * Capas de FORMA: las que se dibujan en vez de venir de un fichero.
 *
 * Es el primer tipo de capa nuevo desde que existe el vídeo, así que lo que se
 * comprueba no es solo que se pinte un rectángulo: es que una capa dibujada sea
 * una capa NORMAL en todo lo demás. Se le aplican los efectos, la colocación la
 * mueve, puede ser máscara de la de abajo, y se guarda y vuelve entera.
 *
 * El fallo que esto caza —y que ya apareció escribiéndolo— es sutil: el bloque
 * que coloca una capa miraba solo su `sprite`, y una forma no tiene sprite. Se
 * dibujaba perfecta y se quedaba clavada en el centro, ignorando posición,
 * escala y giro sin dar ningún error.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/formas.mjs 5199
 */

import { chromium } from 'playwright'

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
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

const dibujar = () =>
  pagina.evaluate(() => {
    const engine = window.__engine
    engine.beginOffline(1, 0)
    try {
      for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 0)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
  })

const limpiar = () =>
  pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({
      format: { id: 't', label: 't', width: 320, height: 320 },
      canvasColor: '#111118',
    })
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  await limpiar()
  await pagina.waitForTimeout(300)
  const vacio = await dibujar()

  // --- 1· Las cuatro primitivas dibujan algo ------------------------------
  for (const kind of ['rect', 'ellipse', 'polygon', 'star']) {
    await limpiar()
    const info = await pagina.evaluate((kind) => {
      const s = () => window.__store.getState()
      s().addShape(kind)
      const capa = s().layers[0]
      return {
        mediaType: capa.mediaType,
        kind: capa.shape?.kind,
        // Nace ESTÁTICA: una forma se añade para colocarla, no para que lata.
        estatica: Object.values(capa.shape?.params ?? {}).every(
          (p) => p.kind !== 'number' || p.mod.amount === 0,
        ),
        sinFichero: capa.imageUrl === null,
      }
    }, kind)
    await pagina.waitForTimeout(300)
    check(`«${kind}» se dibuja`, (await dibujar()) !== vacio)
    check(`«${kind}» es una capa de tipo forma, sin fichero`, info.mediaType === 'shape' && info.sinFichero)
    check(`«${kind}» nace con sus mandos estáticos`, info.estatica)
  }

  // --- 2· La COLOCACIÓN mueve la forma ------------------------------------
  // El fallo que motivó este test: se dibujaba bien y se quedaba en el centro.
  await limpiar()
  await pagina.evaluate(() => window.__store.getState().addShape('rect'))
  await pagina.waitForTimeout(300)
  const centrada = await dibujar()

  for (const [canal, valor, nombre] of [
    ['x', 30, 'la posición'],
    ['scale', 0.4, 'la escala'],
    ['rotation', 35, 'el giro'],
  ]) {
    await pagina.evaluate(
      ({ canal, valor }) => window.__store.getState().setTransformBase(canal, valor),
      { canal, valor },
    )
    await pagina.waitForTimeout(280)
    check(`${nombre} mueve la forma`, (await dibujar()) !== centrada)
    await pagina.evaluate(
      ({ canal }) =>
        window.__store
          .getState()
          .setTransformBase(canal, canal === 'scale' ? 1 : 0),
      { canal },
    )
    await pagina.waitForTimeout(200)
  }

  // --- 3· Sus mandos cambian el dibujo ------------------------------------
  const conMando = async (key, valor) => {
    await pagina.evaluate(
      ({ key, valor }) => window.__store.getState().setShapeBase(key, valor),
      { key, valor },
    )
    await pagina.waitForTimeout(280)
    return dibujar()
  }
  check('el tamaño cambia el dibujo', (await conMando('width', 150)) !== centrada)
  const conAncho = await dibujar()
  const conColor = await conMando('fill', 0x00ff00)
  check('el color cambia el dibujo', conColor !== conAncho)
  check('las esquinas redondas cambian el dibujo', (await conMando('radius', 100)) !== conColor)
  const sinContorno = await dibujar()
  check('el contorno cambia el dibujo', (await conMando('stroke', 12)) !== sinContorno)

  // --- 3b· La alineación del contorno cambia el TAMAÑO de la figura -------
  /*
    No se comprueba "que se vea distinto" sino la geometría, porque es lo que
    de verdad significa el mando: con el contorno DENTRO la figura conserva su
    tamaño nominal y el borde se come el relleno; con el contorno FUERA el
    relleno queda intacto y lo que crece es la figura. Es la diferencia que
    descuadra un montaje al alinear formas, y la que un test de "cambió la
    imagen" dejaría pasar.

    Ojo con el sentido: en PixiJS `alignment` 1 es DENTRO y 0 es FUERA, al revés
    de como se lee la lista. Si alguien "corrige" esa tabla, esto lo caza.
  */
  const medirFila = () =>
    pagina.evaluate(() => {
      const engine = window.__engine
      engine.beginOffline(1, 0)
      try {
        for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 0)
      } finally {
        engine.endOffline()
      }
      const origen = engine.app.canvas
      const copia = document.createElement('canvas')
      copia.width = origen.width
      copia.height = origen.height
      const ctx = copia.getContext('2d')
      ctx.drawImage(origen, 0, 0)
      const d = ctx.getImageData(0, 0, copia.width, copia.height).data
      const fila = Math.floor(copia.height / 2)
      let ancho = 0
      let relleno = 0
      for (let x = 0; x < copia.width; x++) {
        const o = (fila * copia.width + x) * 4
        const [R, G, B] = [d[o], d[o + 1], d[o + 2]]
        if (!(R < 40 && G < 40 && B < 60)) ancho++
        // El relleno es rosa (0xd6336c) y el contorno cian: se distinguen.
        if (R > 120 && G < 90) relleno++
      }
      return { ancho, relleno }
    })

  await limpiar()
  const medidas = {}
  for (const [i, nombre] of [[0, 'interior'], [1, 'centro'], [2, 'exterior']]) {
    await pagina.evaluate((i) => {
      const s = () => window.__store.getState()
      s().layers.slice().forEach((n) => s().removeNode(n.id))
      s().addShape('ellipse')
      s().setShapeBase('width', 40)
      s().setShapeBase('height', 40)
      s().setShapeBase('fill', 0xd6336c)
      s().setShapeBase('stroke', 8)
      s().setShapeBase('strokeColor', 0x22ddff)
      s().setShapeBase('strokeAlign', i)
    }, i)
    await pagina.waitForTimeout(320)
    medidas[nombre] = await medirFila()
  }

  // Mesa de 320 px: diámetro nominal 40 % = 128 px, contorno 8 % = 25,6 px.
  const nominal = 128
  const borde = 25.6
  const cerca = (a, b) => Math.abs(a - b) <= 3
  check(
    'con el contorno INTERIOR la figura conserva su tamaño nominal',
    cerca(medidas.interior.ancho, nominal),
    `midió ${medidas.interior.ancho}, se esperaba ~${nominal}`,
  )
  check(
    'con el contorno EXTERIOR el relleno queda intacto y crece la figura',
    cerca(medidas.exterior.relleno, nominal) &&
      cerca(medidas.exterior.ancho, nominal + 2 * borde),
    `ancho ${medidas.exterior.ancho}, relleno ${medidas.exterior.relleno}`,
  )
  check(
    'y el CENTRO reparte el borde a los dos lados',
    cerca(medidas.centro.ancho, nominal + borde),
    `midió ${medidas.centro.ancho}, se esperaba ~${nominal + borde}`,
  )
  check(
    'las tres alineaciones dan tamaños distintos',
    medidas.interior.ancho < medidas.centro.ancho &&
      medidas.centro.ancho < medidas.exterior.ancho,
  )

  // Se vuelve a un rectángulo para lo que queda del test.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    s().addShape('rect')
  })
  await pagina.waitForTimeout(300)

  // --- 4· Es una capa NORMAL: acepta efectos ------------------------------
  const antesDelEfecto = await dibujar()
  await pagina.evaluate(() => window.__store.getState().addEffect('pixelate'))
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    const fx = s().layers[0].effects[0]
    s().setParamBase(fx.id, 'size', 24)
    s().setParamAmount(fx.id, 'size', 0)
  })
  await pagina.waitForTimeout(320)
  check('se le pueden aplicar efectos', (await dibujar()) !== antesDelEfecto)

  // --- 5· Un mando modulado por LFO la anima ------------------------------
  // Es lo que sale gratis por ser `ParamState`: sin escribir nada específico
  // para las formas, un círculo late con la música.
  const animada = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers[0].effects.slice().forEach((e) => s().removeEffect(e.id))
    s().setLfo(s().lfos[0].id, { wave: 'sine', division: 1, sync: true })
    s().setShapeSource('width', { kind: 'lfo', lfoId: s().lfos[0].id })
    s().setShapeAmount('width', 200)
    const pinta = (songTime) => {
      const engine = window.__engine
      engine.beginOffline(1, songTime)
      try {
        for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, songTime)
        return engine.app.canvas.toDataURL('image/png')
      } finally {
        engine.endOffline()
      }
    }
    return { a: pinta(0), b: pinta(1), repetido: pinta(0) }
  })
  check('un mando colgado de un LFO anima la forma', animada.a !== animada.b)
  check('y sigue siendo función del tiempo de canción', animada.a === animada.repetido)

  // --- 6· Se guarda y vuelve entera ---------------------------------------
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().setShapeBase('width', 77)
    s().setShapeBase('fill', 0x123456)
  })
  await pagina.waitForTimeout(1500)
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store?.getState().layers.length, null, {
    timeout: 15000,
  })
  await pagina.waitForTimeout(600)

  const tras = await pagina.evaluate(() => {
    const capa = window.__store.getState().layers[0]
    return {
      mediaType: capa.mediaType,
      kind: capa.shape?.kind,
      width: capa.shape?.params?.width,
      fill: capa.shape?.params?.fill?.base,
    }
  })
  check('tras recargar sigue siendo una forma', tras.mediaType === 'shape' && tras.kind === 'rect')
  check('con su tamaño', tras.width?.base === 77, JSON.stringify(tras.width))
  check('con su color', tras.fill === 0x123456)
  check('y con la fuente de modulación que tenía', tras.width?.mod?.kind === 'lfo')

  check('ningún error de consola', erroresConsola.length === 0)

  await limpiar()
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  las capas de forma se dibujan, se colocan y se guardan')

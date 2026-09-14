/**
 * Capas de TEXTO y las fuentes que las sostienen.
 *
 * Lo que se comprueba aquí no es que se pinte una palabra —eso lo pasaría
 * cualquier implementación rota— sino las cuatro propiedades que separan un
 * texto usable de uno que parece funcionar:
 *
 * 1. **Que la fuente elegida se use de verdad.** Es el fallo más fácil de no
 *    ver: si el `family` no llega al rasterizado, el navegador dibuja con la
 *    letra de repuesto y el texto SE VE — solo que con otra tipografía. Un test
 *    de «se pinta algo» lo daría por bueno. Se caza dibujando lo mismo con dos
 *    fuentes de fábrica muy distintas (una de cartel y una serif) y exigiendo
 *    que los píxeles NO coincidan.
 * 2. **Que sea una capa normal**: la colocación la mueve, se le aplican efectos
 *    y sus mandos reaccionan al audio y a los LFOs como los de cualquier otro.
 * 3. **Que una fuente de fuera se quede DENTRO del proyecto.** Se carga un
 *    fichero por la interfaz real y, tras RECARGAR la página, el texto tiene que
 *    volver a verse igual: si los bytes no se hubieran guardado, volvería con la
 *    letra de repuesto sin dar ningún error.
 * 4. **Que el rasterizado no se rehaga por gusto**: la firma tiene que aguantar
 *    un fotograma quieto y ceder cuando algo cambia de verdad.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/texto.mjs 5199
 */

import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const aqui = dirname(fileURLToPath(import.meta.url))
const FUENTE_SUELTA = resolve(aqui, '../../src/assets/fonts/JetBrainsMono-latin.woff2')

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

/** Espera a que la fuente que usa la capa esté cargada de verdad. */
const esperarFuente = () =>
  pagina.waitForFunction(
    () => {
      const capa = window.__store.getState().layers[0]
      const id = capa?.text?.fontId
      if (!id) return false
      return [...document.fonts].some((f) => f.family === `ar-${id}` && f.status === 'loaded')
    },
    null,
    { timeout: 10000 },
  )

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  await limpiar()
  await pagina.waitForTimeout(300)
  const vacio = await dibujar()

  // --- 1· Una capa de texto se dibuja y nace bien ------------------------
  const info = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().addText()
    const capa = s().layers[0]
    return {
      mediaType: capa.mediaType,
      contenido: capa.text?.params.content?.value,
      fontId: capa.text?.fontId,
      sinFichero: capa.imageUrl === null && capa.shape === null,
      // Estática, como una forma: un texto se añade para colocarlo.
      estatica: Object.values(capa.text?.params ?? {}).every(
        (p) => p.kind !== 'number' || p.mod.amount === 0,
      ),
      // La fuente entra en el documento AL CREAR la capa, no antes.
      fuentes: s().fonts.map((f) => ({ id: f.id, embedded: f.embedded })),
    }
  })
  await esperarFuente()
  await pagina.waitForTimeout(250)
  const conTexto = await dibujar()

  check('la capa es de tipo texto y no tiene fichero', info.mediaType === 'text' && info.sinFichero)
  check('nace con sus mandos estáticos', info.estatica)
  check('se dibuja algo', conTexto !== vacio)
  check(
    'la fuente de fábrica entra en el documento y NO se embebe',
    info.fuentes.length === 1 && info.fuentes[0].embedded === false,
    JSON.stringify(info.fuentes),
  )

  // --- 2· El contenido importa -------------------------------------------
  await pagina.evaluate(() => window.__store.getState().setTextContent('OTRA COSA'))
  await pagina.waitForTimeout(250)
  const otroTexto = await dibujar()
  check('cambiar el texto cambia el dibujo', otroTexto !== conTexto)

  /*
    Un texto vacío no dibuja nada. Ojo con contra qué se compara: el lienzo SIN
    capas no está en blanco — el motor pinta ahí su marcador de «no hay capas»—
    así que la referencia buena es la MISMA capa oculta.
  */
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.toggleLayerVisible(s.layers[0].id)
  })
  await pagina.waitForTimeout(250)
  const oculta = await dibujar()
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.toggleLayerVisible(s.layers[0].id)
    s.setTextContent('')
  })
  await pagina.waitForTimeout(250)
  check('un texto vacío no dibuja nada', (await dibujar()) === oculta)
  await pagina.evaluate(() => window.__store.getState().setTextContent('AUDIO'))
  await pagina.waitForTimeout(250)

  // --- 3· LA FUENTE SE USA DE VERDAD -------------------------------------
  /*
    El corazón del test. Anton es una grotesca de cartel muy estrecha y Playfair
    una serif de alto contraste: la misma palabra, al mismo tamaño, no puede dar
    los mismos píxeles. Si diera, sería que el `family` no está llegando al
    rasterizado y las dos se están dibujando con la letra de repuesto.
  */
  const conFuente = async (bundledId) => {
    await pagina.evaluate(async (bundledId) => {
      const { bundledProjectFont } = await import('/src/fonts/index.ts')
      const font = bundledProjectFont(bundledId)
      window.__store.getState().addProjectFont(font)
      window.__store.getState().setTextFont(font.id)
    }, bundledId)
    await esperarFuente()
    await pagina.waitForTimeout(350)
    return dibujar()
  }
  const anton = await conFuente('anton')
  const playfair = await conFuente('playfair')
  check('dos fuentes distintas dan dibujos distintos', anton !== playfair)

  // Y la de repuesto no es ninguna de las dos: apuntar a una fuente que no
  // existe tiene que verse distinto, no igual que la última que se cargó.
  await pagina.evaluate(() => window.__store.getState().setTextFont('no-existe'))
  await pagina.waitForTimeout(300)
  check('una fuente que no existe cae a la de repuesto', (await dibujar()) !== playfair)
  await conFuente('anton')

  // --- 4· Es una capa NORMAL ---------------------------------------------
  const centrado = await dibujar()
  for (const [canal, valor, nombre] of [
    ['x', 25, 'la posición'],
    ['scale', 0.5, 'la escala'],
    ['rotation', 30, 'el giro'],
  ]) {
    await pagina.evaluate(
      ({ canal, valor }) => window.__store.getState().setTransformBase(canal, valor),
      { canal, valor },
    )
    await pagina.waitForTimeout(280)
    check(`${nombre} mueve el texto`, (await dibujar()) !== centrado)
    await pagina.evaluate(
      ({ canal }) =>
        window.__store.getState().setTransformBase(canal, canal === 'scale' ? 1 : 0),
      { canal },
    )
    await pagina.waitForTimeout(200)
  }

  // --- 5· Sus mandos cambian el dibujo -----------------------------------
  const conMando = async (key, valor) => {
    await pagina.evaluate(
      ({ key, valor }) => window.__store.getState().setTextBase(key, valor),
      { key, valor },
    )
    await pagina.waitForTimeout(300)
    return dibujar()
  }
  const base = await dibujar()
  check('el tamaño cambia el dibujo', (await conMando('size', 26)) !== base)
  const conTamano = await dibujar()
  check('el interletraje cambia el dibujo', (await conMando('tracking', 40)) !== conTamano)
  const conTracking = await dibujar()
  check('el color cambia el dibujo', (await conMando('fill', 0x00ff88)) !== conTracking)
  const conColor = await dibujar()
  check('el contorno cambia el dibujo', (await conMando('stroke', 1.5)) !== conColor)

  // El GROSOR sobre una fuente VARIABLE. Anton no tiene eje de peso, así que
  // aquí sí importa cuál se use: con ella el mando no haría nada, y eso no
  // sería un fallo sino la tipografía.
  await conFuente('inter')
  await pagina.waitForTimeout(300)
  const finita = await dibujar()
  check('el grosor mueve una fuente variable', (await conMando('weight', 900)) !== finita)

  // --- 6· Un LFO anima el texto ------------------------------------------
  /*
    Se comprueba con el MISMO instante de canción en los dos lados: dos
    fotogramas cualesquiera podrían diferir por cualquier motivo. Que el mismo
    instante dé lo mismo y otro instante dé otra cosa es lo que significa
    «modulado por un LFO» en este motor.
  */
  const enInstante = (t) =>
    pagina.evaluate((t) => {
      const engine = window.__engine
      engine.beginOffline(1, t)
      try {
        for (let i = 0; i < 2; i++) engine.renderFrame(1 / 30, t)
        return engine.app.canvas.toDataURL('image/png')
      } finally {
        engine.endOffline()
      }
    }, t)

  await pagina.evaluate(() => {
    const lfoId = window.__store.getState().lfos[0].id
    window.__store.getState().setTextBase('weight', 500)
    window.__store.getState().setTextSource('weight', { kind: 'lfo', lfoId })
    window.__store.getState().setTextAmount('weight', 300)
  })
  await pagina.waitForTimeout(300)
  const t0 = await enInstante(0)
  const t1 = await enInstante(0.9)
  const t0otra = await enInstante(0)
  check('un LFO mueve el grosor a lo largo de la canción', t0 !== t1)
  check('el mismo instante da el mismo fotograma', t0 === t0otra)

  // --- 7· Una fuente de FUERA se queda dentro del proyecto ---------------
  /*
    Por la interfaz real, que es donde vive la decisión: al elegir un fichero,
    sus bytes se copian al proyecto EN ESE MOMENTO. La prueba de que se copiaron
    no es que se vea ahora —eso también pasaría teniéndolos solo en memoria—
    sino que siga viéndose igual después de RECARGAR la página.
  */
  await pagina.evaluate(() => window.__store.getState().setTextSource('weight', { kind: 'audio' }))
  await pagina.evaluate(() => window.__store.getState().setTextAmount('weight', 0))
  await pagina.waitForTimeout(200)

  await pagina.setInputFiles('.font-picker input[type=file]', FUENTE_SUELTA)
  await pagina.waitForFunction(
    () => window.__store.getState().fonts.some((f) => f.embedded),
    null,
    { timeout: 10000 },
  )
  await esperarFuente()
  await pagina.waitForTimeout(400)
  const conFicheroPropio = await dibujar()

  const embebida = await pagina.evaluate(() => {
    const s = window.__store.getState()
    const font = s.fonts.find((f) => f.embedded)
    return { id: font?.id, label: font?.label, usada: s.layers[0].text?.fontId === font?.id }
  })
  check('la fuente cargada de fichero se marca como embebida y se usa', embebida.usada, JSON.stringify(embebida))
  check('el fichero propio cambia el dibujo', conFicheroPropio !== finita)

  // Guardado y RECARGA: los bytes tienen que volver de la base de datos.
  await pagina.waitForTimeout(900) // el autoguardado espera a que haya calma
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await esperarFuente()
  await pagina.waitForTimeout(600)

  const tras = await pagina.evaluate(() => {
    const s = window.__store.getState()
    const capa = s.layers[0]
    return {
      mediaType: capa?.mediaType,
      contenido: capa?.text?.params.content?.value,
      fontId: capa?.text?.fontId,
      embebidas: s.fonts.filter((f) => f.embedded).length,
    }
  })
  check('la capa de texto vuelve entera tras recargar', tras.mediaType === 'text' && tras.contenido === 'AUDIO')
  check('sigue apuntando a la fuente embebida', tras.fontId === embebida.id && tras.embebidas === 1)
  check(
    'y se ve EXACTAMENTE igual (los bytes estaban guardados)',
    (await dibujar()) === conFicheroPropio,
  )

  // --- 8· El rasterizado no se rehace por gusto --------------------------
  const rehechos = await pagina.evaluate(() => {
    const engine = window.__engine
    const view = engine.views.get(window.__store.getState().layers[0].id)
    const antes = view.textKey
    engine.beginOffline(1, 0)
    try {
      for (let i = 0; i < 10; i++) engine.renderFrame(1 / 30, 0)
    } finally {
      engine.endOffline()
    }
    return { igual: view.textKey === antes, clave: view.textKey.length > 0 }
  })
  check('diez fotogramas quietos no re-rasterizan el texto', rehechos.igual && rehechos.clave)

  check('sin errores en la consola del navegador', erroresConsola.length === 0, erroresConsola[0])
} finally {
  await navegador.close()
}

console.log(fallos.length ? `\n${fallos.length} FALLOS` : '\nTodo en verde')
process.exit(fallos.length ? 1 : 0)

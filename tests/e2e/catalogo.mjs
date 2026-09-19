/**
 * Los efectos enchufados del catálogo de `pixi-filters`.
 *
 * `pixi-filters` traía 38 filtros y se usaban 13. Enchufar uno cuesta hoy un
 * objeto de ~20 líneas, así que el riesgo no es que sea difícil: es que un
 * efecto se añada al catálogo y NO HAGA NADA. Una propiedad mal escrita
 * (`s.strenght`) no da error en JavaScript, el filtro se aplica igual y la
 * imagen sale idéntica a la de antes — un efecto muerto en el panel que nadie
 * detecta hasta que alguien lo usa y se pregunta por qué no pasa nada.
 *
 * Aquí se comprueba, para CADA efecto nuevo, lo único que de verdad importa:
 * que mueva píxeles, y que su mando principal cambie el resultado.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/catalogo.mjs 5199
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

/**
 * Cada efecto nuevo con su mando principal y dos valores que tienen que dar
 * imágenes distintas. El segundo valor se elige lejos del primero: un cambio
 * pequeño puede desaparecer al cuantizar a 8 bits y daría un falso fallo.
 */
const NUEVOS = [
  ['emboss', 'strength', 0, 18],
  ['bloom', 'threshold', 0.1, 0.95],
  ['glow', 'outer', 0, 8],
  ['oldFilm', 'sepia', 0, 1],
  ['ascii', 'size', 6, 30],
  ['fastBlur', 'strength', 0, 25],
  ['motionBlur', 'strength', 0, 70],
  ['reflection', 'amplitude', 0, 50],
  ['tiltShift', 'blur', 0, 180],
  ['simplexNoise', 'strength', 0, 1],
  ['godray', 'gain', 0, 1],
  ['hsl', 'hue', 0, 170],
  ['colorReplace', 'tolerance', 0, 0.9],
]

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
const erroresConsola = []
pagina.on('console', (m) => {
  if (m.type() === 'error') {
    erroresConsola.push(m.text())
    console.error('   [navegador]', m.text())
  }
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  // Una imagen con color, contraste y bordes: los efectos de brillo necesitan
  // luces que desbordar, y los de silueta necesitan alfa alrededor.
  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    const lienzo = document.createElement('canvas')
    lienzo.width = lienzo.height = 160
    const ctx = lienzo.getContext('2d')
    const g = ctx.createLinearGradient(0, 0, 160, 160)
    g.addColorStop(0, '#ff0033')
    g.addColorStop(0.5, '#00ffcc')
    g.addColorStop(1, '#ffffff')
    ctx.fillStyle = g
    ctx.fillRect(16, 16, 128, 128)
    ctx.fillStyle = '#000'
    for (let y = 16; y < 144; y += 32) ctx.fillRect(y, 16, 16, 128)
    window.__store.setState({ format: { id: 't', label: 't', width: 240, height: 240 } })
    s().addLayer(lienzo.toDataURL('image/png'), 'cat.png', 'image')
  })
  await pagina.waitForTimeout(600)

  /** Dibuja con UN efecto puesto y su mando en el valor dado. */
  const conEfecto = async (tipo, mando, valor) => {
    // Se reemplaza la cadena entera en vez de añadir y quitar: así cada medida
    // es independiente de la anterior.
    await pagina.evaluate((tipo) => {
      const s = () => window.__store.getState()
      window.__store.setState({ layers: [{ ...s().layers[0], effects: [] }] })
      s().addEffect(tipo)
    }, tipo)
    await pagina.evaluate(
      ({ mando, valor }) => {
        const s = () => window.__store.getState()
        const fx = s().layers[0].effects[0]
        s().setParamBase(fx.id, mando, valor)
        // Todo estático: lo que se mide es el mando, no la reacción al audio.
        for (const key of Object.keys(fx.params)) {
          if (fx.params[key].kind === 'number') s().setParamAmount(fx.id, key, 0)
        }
      },
      { mando, valor },
    )
    await pagina.waitForTimeout(260)
    return pagina.evaluate(() => {
      const engine = window.__engine
      engine.beginOffline(1, 0)
      try {
        for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 1.25)
        return engine.app.canvas.toDataURL('image/png')
      } finally {
        engine.endOffline()
      }
    })
  }

  const sinNada = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    const capa = s().layers[0]
    window.__store.setState({ layers: [{ ...capa, effects: [] }] })
    const engine = window.__engine
    engine.beginOffline(1, 0)
    try {
      for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, 1.25)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
  })

  for (const [tipo, mando, flojo, fuerte] of NUEVOS) {
    const a = await conEfecto(tipo, mando, flojo)
    const b = await conEfecto(tipo, mando, fuerte)
    check(`«${tipo}» mueve píxeles`, b !== sinNada)
    check(`«${tipo}» · el mando «${mando}» cambia el resultado`, a !== b)
  }

  // --- El LFO «drift» llega hasta la imagen --------------------------------
  // La matemática ya la vigila `lfo.test.ts`; lo que falta comprobar es que la
  // onda nueva está en el selector y que mover un mando con ella pinta distinto
  // en dos instantes de la canción.
  const drift = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    const capa = s().layers[0]
    window.__store.setState({ layers: [{ ...capa, effects: [] }] })
    s().setLfo(s().lfos[0].id, { wave: 'drift', division: 1, sync: true })
    // La colocación es lo más fácil de ver: la escala colgada del LFO.
    window.__store.setState({
      layers: [
        {
          ...s().layers[0],
          transform: {
            ...s().layers[0].transform,
            scale: {
              kind: 'number',
              base: 0.6,
              mod: { kind: 'lfo', amount: 120, lfoId: s().lfos[0].id },
            },
          },
        },
      ],
    })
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
    return {
      ondas: s().lfos[0].wave,
      a: pinta(0.4),
      b: pinta(1.4),
      // Y el mismo instante, dos veces: sigue siendo función del tiempo.
      repetido: pinta(0.4),
    }
  })
  check('la onda «drift» se puede seleccionar', drift.ondas === 'drift')
  check('con «drift» el mando se mueve entre dos instantes', drift.a !== drift.b)
  check('y el mismo instante da el mismo fotograma', drift.a === drift.repetido)

  check('ningún error de consola', erroresConsola.length === 0)

  await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
  })
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  los efectos del catálogo hacen algo y sus mandos llegan')

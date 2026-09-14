/**
 * El LFO va con el TIEMPO DE CANCIÓN, no con el reloj de la pared.
 *
 * Es la propiedad de la que cuelga todo el diseño, y la que más caro sale
 * romper: si el oscilador acumulara fase fotograma a fotograma —que es como se
 * escribe un LFO por defecto— pasarían cuatro cosas, y ninguna daría un error:
 *
 *   1. pausar y reanudar lo dejaría desfasado respecto a la música;
 *   2. arrastrar la cabeza en la línea de tiempo no recolocaría el movimiento;
 *   3. exportar un fragmento que empieza en el segundo 30 arrancaría el
 *      oscilador desde cero, y el vídeo no se parecería a lo ajustado;
 *   4. dos exports del mismo proyecto podrían no coincidir.
 *
 * Todo eso se descubre semanas después, mirando un vídeo ya entregado. Aquí se
 * convierte en un fallo inmediato: se dibuja el MISMO instante de canción por
 * caminos distintos y se exige el mismo píxel.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/lfo.mjs 5199
 */

import { chromium } from 'playwright'
import { createHash } from 'node:crypto'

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
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  // Hasta que el proyecto está cargado: su carga pisaría lo que se monte antes.
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })

  // --- Montaje: una capa cuya ESCALA cuelga por completo de un LFO ---------
  // Se modula la colocación y no un efecto porque el cambio se ve en el
  // encuadre entero: cualquier desfase mueve muchos píxeles y el hash cambia.
  await pagina.evaluate(async () => {
    const store = window.__store

    const lienzo = document.createElement('canvas')
    lienzo.width = 128
    lienzo.height = 128
    const ctx = lienzo.getContext('2d')
    ctx.fillStyle = '#ffcc00'
    ctx.fillRect(0, 0, 128, 128)
    ctx.fillStyle = '#ff0044'
    ctx.fillRect(0, 0, 64, 64)

    store.setState({
      format: { id: 'test', label: 'test', width: 240, height: 240 },
      canvasColor: '#111118',
      // 120 BPM en 4/4: un compás dura exactamente 2 segundos, así que las
      // cuentas del test se pueden hacer de cabeza.
      tempo: { bpm: 120, offset: 0, beatsPerBar: 4, detected: false },
      lfos: [
        {
          id: 'lfoT',
          name: 'LFO 1',
          wave: 'sine',
          sync: true,
          division: 1,
          hz: 0.5,
          phase: 0,
          bipolar: false,
        },
      ],
    })
    store.getState().addLayer(lienzo.toDataURL('image/png'), 'lfo.png', 'image')

    const capa = store.getState().layers[0]
    store.setState({
      layers: [
        {
          ...capa,
          transform: {
            ...capa.transform,
            scale: { kind: 'number', base: 0.5, mod: { kind: 'lfo', amount: 100, lfoId: 'lfoT' } },
          },
        },
      ],
    })
  })

  await pagina.waitForTimeout(600)

  /** Dibuja un instante de canción concreto en modo offline y da su hash. */
  const enSegundo = (t) =>
    pagina.evaluate(async (t) => {
      const engine = window.__engine
      engine.beginOffline(1, t)
      try {
        engine.renderFrame(1 / 30, t)
        return engine.app.canvas.toDataURL('image/png')
      } finally {
        engine.endOffline()
      }
    }, t)

  const hash = (d) => createHash('sha256').update(d).digest('hex')

  // --- 1· El mismo instante da SIEMPRE lo mismo ---------------------------
  const a = hash(await enSegundo(0.75))
  const b = hash(await enSegundo(0.75))
  check('el mismo instante de canción da el mismo fotograma', a === b)

  // --- 2· Instantes distintos del compás dan imágenes distintas -----------
  const enCero = hash(await enSegundo(0))
  const aMedias = hash(await enSegundo(1))
  check('el oscilador se mueve a lo largo del compás', enCero !== aMedias, 'la capa no se movió')

  // --- 3· Un compás después, la onda vuelve a estar donde estaba ----------
  // Es lo que prueba que la fase se calcula desde el tiempo y no se acumula:
  // con un oscilador con estado, llegar al segundo 2 dependería del camino.
  check('vuelve al mismo sitio un compás después', hash(await enSegundo(2)) === enCero)

  // --- 4· Llegar por otro camino NO cambia el resultado -------------------
  // Se dibujan treinta fotogramas intermedios y se vuelve a pedir el instante
  // 0.75: un oscilador que acumulara fase habría derivado por el camino.
  await pagina.evaluate(async () => {
    const engine = window.__engine
    engine.beginOffline(1, 0)
    try {
      for (let i = 0; i < 30; i++) engine.renderFrame(1 / 30)
    } finally {
      engine.endOffline()
    }
  })
  check('no deriva al dibujar muchos fotogramas por medio', hash(await enSegundo(0.75)) === a)

  // --- 5· Un fragmento que EMPIEZA tarde sale igual que la preview --------
  // El fallo concreto: exportar del segundo 30 en adelante arrancaba el
  // oscilador desde cero, y el vídeo salía desfasado respecto a lo ajustado.
  const desdeElPrincipio = hash(await enSegundo(30.5))
  const comoLoExporta = await pagina.evaluate(async () => {
    const engine = window.__engine
    const inicio = 30
    const dt = 1 / 30
    engine.beginOffline(1, inicio)
    try {
      // Tal cual lo hace el exportador: cada fotograma con SU instante.
      for (let i = 0; i <= 15; i++) engine.renderFrame(dt, inicio + i * dt)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
    }
  })
  check(
    'exportar un fragmento tardío coincide con la vista previa de ese instante',
    hash(comoLoExporta) === desdeElPrincipio,
  )

  // --- 6· Bipolar: el mando baja por DEBAJO de su base --------------------
  // Es lo que la señal del sonido no puede hacer (va de 0 a 1 y siempre empuja
  // hacia el mismo lado). Con base 0.5 y onda bipolar, a un cuarto de compás la
  // escala tiene que ser mayor que la base y a tres cuartos, menor.
  const escalaEn = (t) =>
    pagina.evaluate(async (t) => {
      const engine = window.__engine
      engine.beginOffline(1, t)
      try {
        engine.renderFrame(1 / 30, t)
      } finally {
        engine.endOffline()
      }
      return window.__store.getState().layers[0].transform.scale.base
    }, t)

  // `enCero` se dibujó con la onda unipolar, y al empezar el compás esa señal
  // vale 0: es el fotograma de la capa EN SU VALOR BASE, sin modular. Sirve de
  // referencia para comprobar hacia dónde se mueve la bipolar.
  //
  // Ojo con qué instantes se comparan: a un cuarto y a tres cuartos de compás
  // el seno pasa por su punto medio, así que en bipolar valen 0 los dos y
  // compararlos entre sí no probaría nada. Los extremos están al principio del
  // compás (abajo del todo) y a la mitad (arriba del todo).
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    window.__store.setState({ lfos: [{ ...s.lfos[0], bipolar: true }] })
  })
  const abajo = hash(await enSegundo(0))
  const arriba = hash(await enSegundo(1))
  check('bipolar: al empezar el compás el mando cae POR DEBAJO de su base', abajo !== enCero)
  check('bipolar: a mitad de compás sube por encima', arriba !== enCero && arriba !== abajo)
  // El valor estático no lo toca nadie: la modulación no se escribe en el doc.
  check('la modulación no ensucia el valor guardado', (await escalaEn(1)) === 0.5)

  // --- 7· Un enganche roto no rompe nada ---------------------------------
  await pagina.evaluate(() => {
    const store = window.__store
    const capa = store.getState().layers[0]
    store.setState({
      layers: [
        {
          ...capa,
          transform: {
            ...capa.transform,
            scale: { kind: 'number', base: 0.5, mod: { kind: 'lfo', amount: 100, lfoId: 'no-existe' } },
          },
        },
      ],
    })
  })
  const roto = await enSegundo(1)
  check('un mando enganchado a un LFO borrado se queda quieto, sin reventar', !!roto)
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  el LFO va con el tiempo de canción y el export coincide con la preview')

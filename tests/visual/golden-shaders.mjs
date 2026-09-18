/**
 * Test visual de regresión ("golden frame").
 *
 * Monta SIEMPRE el mismo proyecto (una imagen sintética y una cadena de efectos
 * fija), congela un espectro conocido, dibuja un fotograma y compara el hash de
 * sus píxeles contra el guardado en `golden.json`.
 *
 * Por qué hace falta: los tests de Vitest comprueban la matemática, pero NADA
 * comprueba lo que se ve. Un cambio en el orden de composición, en el espacio de
 * color de un shader o en el encuadre no lanza ningún error — simplemente el
 * resultado sale distinto, y te enteras semanas después mirando un export. Esto
 * lo convierte en un fallo inmediato.
 *
 * Solo es posible porque el render offline es DETERMINISTA: `dt` fijo, espectro
 * impuesto desde fuera y semilla del granulado derivada del id del efecto (antes
 * salía de `Math.random()` y dos ejecuciones nunca coincidían).
 *
 *   pnpm dev --port 5199 --strictPort
 *   pnpm test:visual              # comparar contra el hash guardado
 *   pnpm test:visual --update     # aceptar el resultado actual como bueno
 *
 * Cuando falla, mira antes `golden-actual.png`: si el cambio es intencionado y
 * el fotograma se ve bien, se acepta con `--update` y el hash nuevo entra en el
 * commit — el diff deja constancia de que la imagen cambió.
 */

import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const AQUI = dirname(fileURLToPath(import.meta.url))
const GOLDEN = join(AQUI, 'golden-shaders.json')
const SALIDA = join(AQUI, 'golden-shaders-actual.png')

const args = process.argv.slice(2)
const actualizar = args.includes('--update')
const puerto = args.find((a) => /^\d+$/.test(a)) ?? '5199'
const URL = `http://localhost:${puerto}/`

/**
 * Proyecto de referencia. Los ids son fijos a propósito: la semilla del
 * granulado sale del id del efecto, así que cambiarlos cambiaría la imagen.
 */
const SHAPE = {
  mode: 'follow',
  gain: 1,
  attack: 20,
  release: 180,
  curve: 1.6,
  threshold: 0,
}

/**
 * Un mando con su modulación, en el esquema del documento.
 *
 * `kind: 'number'` desde la v10, en la que el estado de un mando pasó a ser una
 * unión discriminada. Esta escena se escribe en el store A MANO, saltándose la
 * normalización que completa lo que llega de un fichero, así que aquí el
 * discriminante hay que ponerlo: sin él el motor no sabe que esto es un número.
 */
const mando = (base, amount, band = { low: 20, high: 20000 }) => ({
  kind: 'number',
  base,
  mod: { kind: 'audio', amount, band, shape: { ...SHAPE } },
})

const ESCENA = {
  formato: { width: 320, height: 320 },
  // La cadena se elige para que el fotograma sea LEGIBLE a ojo y para que cada
  // efecto vigile un tipo de regresión distinto:
  //   pixelate → geometría y escala del encuadre
  //   twist    → filtros anclados al centro de la mesa (y no a la esquina)
  //   rgbSplit → canales de color y premultiplicado por alfa
  //   noise    → semilla determinista (si vuelve a salir de Math.random, falla)
  //
  // 'twist' y 'rgbSplit' llevan además su SEGUNDO mando modulado por una banda
  // distinta que el primero: eso es justo lo que el modelo de un parámetro por
  // efecto no podía expresar, así que el fotograma vigila también esa parte.
  // Solo shaders ESCRITOS A MANO (los que pasan por la fábrica `shader.ts`).
  // Los de pixi-filters ya los cubre `golden-frame.mjs`; aquí lo que se vigila
  // es el preámbulo compartido, el paso de uniformes y cada shader propio.
  efectos: [
    {
      // Mapa de degradado, el ÚLTIMO en aplicarse (arriba del todo): recibe el
      // resultado ya coloreado de la cadena, así que ejercita el rango entero
      // de brillo en vez de un trozo.
      //
      // Es el único shader propio que muestrea una TEXTURA, y por eso está
      // aquí: vigila la parte de la fábrica que no vigilaba nadie — que la
      // tabla se suba a la GPU, que la coordenada vertical caiga en el centro
      // del texel y que el sampler llegue declarado. Si algo de eso se rompe,
      // el shader compila igual y devuelve negro.
      //
      // La mezcla a 0.75 deja pasar algo del original: así los cambios de los
      // efectos de DEBAJO siguen moviendo el hash en vez de quedar aplastados
      // por la rampa.
      id: 'sX',
      type: 'gradientMap',
      params: {
        gradient: {
          kind: 'ramp',
          stops: [
            { at: 0, color: 0x1b1b3a },
            { at: 0.5, color: 0xd6336c },
            { at: 1, color: 0xffd166 },
          ],
        },
        mix: mando(0.75, 0),
        offset: mando(0.1, 0),
        contrast: mando(1.4, 0),
      },
    },
    { id: 'sD', type: 'vignette', params: { amount: mando(0.6, 0), size: mando(0.8, 0) } },
    { id: 'sC', type: 'chromatic', params: { amount: mando(4, 0), falloff: mando(2, 0) } },
    {
      // Umbral con NIVELES: todos sus mandos fuera del neutro, para que el
      // fotograma vigile la rampa entera (negro, blanco, gamma y suavidad), no
      // solo el corte. La suavidad generosa deja un degradado continuo en vez
      // de blanco/negro puro: así los cambios de los efectos de debajo siguen
      // moviendo el hash, y chromatic + vignette (encima) devuelven color al
      // resultado final.
      id: 'sT',
      type: 'threshold',
      params: {
        cut: mando(0.5, 0),
        softness: mando(0.35, 0),
        black: mando(0.15, 0),
        white: mando(0.9, 0),
        gamma: mando(1.4, 0),
      },
    },
    {
      // Va por ENCIMA de «Bolas», o sea que refracta su resultado: si se
      // pusiera debajo, las bolas se comerían la rejilla y el fotograma dejaría
      // de vigilar este shader.
      id: 'sG',
      type: 'glassGrid',
      params: {
        columns: mando(4, 0),
        rows: mando(4, 0),
        refraction: mando(0.8, 0),
        magnify: mando(1.2, 0),
        bevel: mando(0.2, 0),
        highlight: mando(0.9, 0),
        dispersion: mando(1.5, 0),
      },
    },
    {
      // Relieve sobre el compuesto de bolas/copias: ahí hay filos de alfa de
      // sobra (el desparramo de «Duplicar», el vuelco del Giro 3D) para que el
      // bisel de silueta trabaje, y el «Interior» a 0.5 vigila también la parte
      // de emboss por brillo.
      id: 'sE',
      type: 'bevel',
      params: {
        size: mando(5, 0),
        strength: mando(0.8, 0),
        angle: mando(120, 0),
        interior: mando(0.5, 0),
        // Colores del relieve fuera del neutro (luz cálida, sombra azulada):
        // así el hash vigila también los seis uniformes de color.
        light: mando(0xffe2b0, 0),
        shadow: mando(0x101830, 0),
      },
    },
    {
      id: 'sB',
      type: 'balls',
      params: {
        spacing: mando(30, 0),
        size: mando(0.9, 0),
        byLuma: mando(0.5, 0),
        relief: mando(0.8, 0),
        scatter: mando(0.2, 0),
        spin: mando(12, 0),
      },
    },
    {
      // 2×2 y no más: cada copia es una lectura de textura por píxel, y este
      // fotograma ya lleva seis efectos encima.
      id: 'sP',
      type: 'duplicate',
      params: {
        columns: mando(2, 0),
        rows: mando(2, 0),
        scatter: mando(0.3, 0),
        size: mando(0.9, 0),
        spin: mando(6, 0),
      },
    },
    {
      // Extensión moderada: muy abierto se lleva por delante el detalle que los
      // efectos de encima tienen que vigilar.
      id: 'sN',
      type: 'median',
      params: { spread: mando(2, 0) },
    },
    { id: 'sA', type: 'kaleido', params: { sides: mando(6, 0), spin: mando(0, 0), zoom: mando(1, 0) } },
    {
      // Un vuelco moderado: pasado de 90° la capa muestra el dorso y deja media
      // mesa transparente, y entonces el resto de la cadena tendría poco que
      // vigilar. Con 25°/−15° la homografía se ejercita entera y sigue habiendo
      // imagen debajo.
      id: 'sR',
      type: 'rotate3d',
      params: { turn: mando(25, 0), tilt: mando(-15, 0), depth: mando(60, 0) },
    },
    {
      id: 'sM',
      type: 'mirror',
      params: { angle: mando(20, 0), offset: mando(10, 0), flip: mando(0, 0) },
    },
    {
      // Onda senoidal (2026-09-19): las dos amplitudes a la vez y velocidad
      // distinta de 0, así que vigila también la fase con el reloj de canción.
      id: 'sW',
      type: 'sineWave',
      params: {
        ampX: mando(6, 0),
        ampY: mando(4, 0),
        length: mando(80, 0),
        speed: mando(0.7, 0),
      },
    },
    {
      // Casi al fondo de la lista, o sea de los PRIMEROS en aplicarse: ondula
      // la imagen teñida antes de que el resto trabaje. Vigila además el reloj
      // de canción del contexto: el render offline avanza 30 pasos de 1/30, así
      // que aquí songTime vale exactamente 1.0 s — si alguien cambiara el reloj
      // que alimenta a los efectos, este hash lo caza.
      id: 'sH',
      type: 'heat',
      params: {
        amount: mando(10, 0),
        size: mando(90, 0),
        speed: mando(1.2, 0),
        rise: mando(1, 0),
      },
    },
    {
      // El ÚLTIMO de la lista es el PRIMERO en aplicarse: tiñe la imagen antes
      // que nadie. Con la mezcla a 0.35 y conservando sombras, el resto de la
      // cadena sigue teniendo detalle con el que trabajar — un relleno opaco
      // dejaría un color plano y los demás efectos ya no vigilarían nada.
      id: 'sF',
      type: 'fill',
      params: { color: mando(0x3355ff, 0), mix: mando(0.35, 0), shading: mando(0.7, 0) },
    },
  ],
}

function fallar(mensaje) {
  console.error(`FAIL  ${mensaje}`)
  process.exit(1)
}

const navegador = await chromium.launch()
const pagina = await navegador.newPage({ viewport: { width: 1400, height: 900 } })
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  // Y a que la RESTAURACIÓN de la sesión haya terminado. No es una precaución
  // teórica: la sesión se restaura de forma asíncrona, así que montar la escena
  // antes de que acabe hace que la hidratación del proyecto guardado la pise y
  // el fotograma salga con lo que hubiera guardado (o con el círculo de "no hay
  // capas"). Se nota solo cuando el proyecto activo trae algo, así que aparece y
  // desaparece según lo que hubiera hecho el test anterior.
  await pagina.waitForFunction(() => !!window.__projects?.getState().activeId, null, {
    timeout: 15000,
  })

  // --- Montar la escena ---------------------------------------------------
  // Una imagen sintética (degradado + cuadros) generada en el propio navegador:
  // así el test no depende de ningún fichero externo ni de la máquina.
  const listo = await pagina.evaluate(async (escena) => {
    const store = window.__store

    const lienzo = document.createElement('canvas')
    lienzo.width = 256
    lienzo.height = 256
    const ctx = lienzo.getContext('2d')
    const grad = ctx.createLinearGradient(0, 0, 256, 256)
    grad.addColorStop(0, '#ff0055')
    grad.addColorStop(0.5, '#22ddff')
    grad.addColorStop(1, '#ffee00')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 256, 256)
    ctx.fillStyle = '#000'
    for (let y = 0; y < 256; y += 64) {
      for (let x = 0; x < 256; x += 64) {
        if (((x + y) / 64) % 2 === 0) ctx.fillRect(x, y, 32, 32)
      }
    }
    const url = lienzo.toDataURL('image/png')

    store.setState({
      format: { id: 'test', label: 'test', ...escena.formato },
      canvasColor: '#111118',
    })
    const id = store.getState().addLayer(url, 'golden.png', 'image')
    store.getState().applyChain(escena.efectos)
    return id
  }, ESCENA)

  if (!listo) fallar('no se pudo montar la capa de referencia')

  // Los ids de efecto los reasigna el store al aplicar la cadena; se fuerzan a
  // los de la escena para que la semilla del granulado sea reproducible.
  await pagina.evaluate((escena) => {
    const store = window.__store
    const layers = store.getState().layers.map((n) => ({
      ...n,
      effects: escena.efectos.map((e) => ({
        id: e.id,
        type: e.type,
        enabled: true,
        params: e.params,
      })),
    }))
    store.setState({ layers })
  }, ESCENA)

  // Esperar a que la textura de la imagen esté subida a la GPU.
  await pagina.waitForTimeout(600)

  // --- Dibujar un fotograma determinista ----------------------------------
  const dataUrl = await pagina.evaluate(async () => {
    const engine = window.__engine
    if (!engine) return null

    // Espectro fijo: una rampa descendente, como un tema con cuerpo en graves.
    const espectro = new Uint8Array(window.__audio.binCount)
    for (let i = 0; i < espectro.length; i++) {
      espectro[i] = Math.max(0, 220 - (i / espectro.length) * 205)
    }
    // Con una frecuencia FIJA, no la del contexto. El `AudioContext` corre a la
    // del dispositivo de salida, así que cambiar de auriculares lo movía de
    // 44.100 a 48.000 y con ello el mapeo de bins a hercios: el fotograma de
    // referencia salía distinto sin que cambiara una línea de código. Un test de
    // regresión visual no puede depender de qué hay enchufado.
    window.__audio.setFrozenSpectrum(espectro, 44100)

    // Modo offline: manda el exportador, no el reloj de pared.
    engine.beginOffline(1)
    try {
      // Unos pasos con `dt` fijo para que las envolventes lleguen a régimen:
      // un solo fotograma daría la señal a medio subir y el resultado
      // dependería de cuándo se llamó.
      for (let i = 0; i < 30; i++) engine.renderFrame(1 / 30)
      return engine.app.canvas.toDataURL('image/png')
    } finally {
      engine.endOffline()
      window.__audio.setFrozenSpectrum(null)
    }
  })

  if (!dataUrl) fallar('el motor no estaba publicado en window.__engine')

  const png = Buffer.from(dataUrl.split(',')[1], 'base64')
  writeFileSync(SALIDA, png)
  const hash = createHash('sha256').update(png).digest('hex')

  // --- Comparar -----------------------------------------------------------
  if (actualizar || !existsSync(GOLDEN)) {
    writeFileSync(
      GOLDEN,
      `${JSON.stringify({ hash, escena: ESCENA }, null, 2)}\n`,
    )
    console.log(`OK    hash de referencia guardado: ${hash.slice(0, 16)}…`)
    console.log(`      revisa ${SALIDA} y confirma que el fotograma se ve bien`)
    process.exit(0)
  }

  const esperado = JSON.parse(readFileSync(GOLDEN, 'utf8'))
  if (esperado.hash !== hash) {
    console.error('FAIL  el fotograma ha cambiado')
    console.error(`      esperado: ${esperado.hash}`)
    console.error(`      obtenido: ${hash}`)
    console.error(`      imagen actual en ${SALIDA}`)
    console.error('      si el cambio es intencionado: pnpm test:visual --update')
    process.exit(1)
  }

  console.log(`PASS  shaders propios idénticos al de referencia (${hash.slice(0, 16)}…)`)
} finally {
  await navegador.close()
}

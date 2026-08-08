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
const GOLDEN = join(AQUI, 'golden.json')
const SALIDA = join(AQUI, 'golden-actual.png')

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
  // OJO al orden: el PRIMERO de la lista es el ÚLTIMO en aplicarse (arriba va
  // encima, como en el panel de capas). Esta lista está justo del revés que la
  // de antes de ese cambio, a propósito: así el fotograma tiene que salir
  // idéntico y se demuestra que solo cambió el significado, no el render.
  efectos: [
    { id: 'fxD', type: 'noise', params: { amount: mando(0.12, 15) } },
    {
      id: 'fxC',
      type: 'rgbSplit',
      params: {
        offset: mando(6, 50, { low: 60, high: 250 }),
        angle: mando(25, 20, { low: 800, high: 4000 }),
      },
    },
    {
      id: 'fxB',
      type: 'twist',
      params: {
        angle: mando(3, 40, { low: 20, high: 160 }),
        radius: mando(900, 25, { low: 4000, high: 12000 }),
      },
    },
    { id: 'fxA', type: 'pixelate', params: { size: mando(8, 30) } },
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
    // La rampa va por la POSICIÓN dentro del espectro y no por el índice del
    // bin, así que dibuja la misma curva en hercios sea cual sea la resolución
    // de la ventana. Con `220 - i * 0.4` bastaba con subir la FFT para que la
    // rampa se apagara en el primer cuarto del espectro y el fotograma cambiara
    // por un motivo que no tiene nada que ver con lo que este test vigila.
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

  console.log(`PASS  fotograma idéntico al de referencia (${hash.slice(0, 16)}…)`)
} finally {
  await navegador.close()
}

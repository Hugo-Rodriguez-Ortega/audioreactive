/**
 * Capas de DEGRADADO (2026-09-22).
 *
 * Como con las formas, no basta con que se pinte algo: una capa de degradado
 * tiene que ser una capa NORMAL en todo lo demás. Lo que se comprueba:
 *
 *  - que llena el lienzo y va de negro a blanco en el sentido que dice el ángulo;
 *  - que los cinco tipos pintan cosas distintas;
 *  - que la COLOCACIÓN la mueve entera, degradado incluido. Es el fallo que se
 *    quería evitar al pintarla en su propia textura: con el filtro puesto
 *    directamente sobre el sprite, girar la capa giraba el rectángulo pero no
 *    el degradado de dentro;
 *  - que sus mandos numéricos reaccionan a una fuente de modulación (un LFO);
 *  - que los degradados de fábrica cambian solo los colores;
 *  - que se exporta al doble de resolución sin cambiar de aspecto;
 *  - que deshacer la quita, que se guarda y vuelve entera, y que no deja
 *    errores.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/degradado.mjs 5199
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
pagina.on('pageerror', (e) => {
  erroresConsola.push(String(e))
  console.error('   [página]', String(e))
})

/**
 * Pinta fuera de línea y devuelve una rejilla de muestras: 5×5 puntos del
 * lienzo, en proporción (0..1), con su color. `t` es el tiempo de la canción.
 */
const muestras = (t = 0, escala = 1) =>
  pagina.evaluate(
    ({ t, escala }) => {
      const engine = window.__engine
      engine.beginOffline(escala, t)
      let d, w, h
      try {
        for (let i = 0; i < 3; i++) engine.renderFrame(1 / 30, t)
        const origen = engine.app.canvas
        const copia = document.createElement('canvas')
        w = copia.width = origen.width
        h = copia.height = origen.height
        const ctx = copia.getContext('2d')
        ctx.drawImage(origen, 0, 0)
        d = ctx.getImageData(0, 0, w, h).data
      } finally {
        engine.endOffline()
      }
      const at = (fx, fy) => {
        const x = Math.min(w - 1, Math.floor(fx * w))
        const y = Math.min(h - 1, Math.floor(fy * h))
        const o = (y * w + x) * 4
        return [d[o], d[o + 1], d[o + 2]]
      }
      const puntos = [0.05, 0.25, 0.5, 0.75, 0.95]
      return {
        w,
        h,
        rejilla: puntos.map((fy) => puntos.map((fx) => at(fx, fy))),
      }
    },
    { t, escala },
  )

const firma = (m) => JSON.stringify(m.rejilla)
const brillo = ([r, g, b]) => (r + g + b) / 3
const distancia = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))

const limpiar = () =>
  pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().layers.slice().forEach((n) => s().removeNode(n.id))
    window.__store.setState({
      format: { id: 't', label: 't', width: 320, height: 320 },
      canvasColor: '#ff0000',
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
  })

const base = (key, valor) =>
  pagina.evaluate(({ key, valor }) => window.__store.getState().setGradientBase(key, valor), {
    key,
    valor,
  })

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store, null, { timeout: 15000 })
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })

  // --- 1· Nace, llena el lienzo y va de negro a blanco ---------------------
  await limpiar()
  const info = await pagina.evaluate(() => {
    const s = () => window.__store.getState()
    s().addGradient()
    const capa = s().layers[0]
    return {
      mediaType: capa.mediaType,
      nombre: capa.name,
      estatica: Object.values(capa.gradient?.params ?? {}).every(
        (p) => p.kind !== 'number' || p.mod.amount === 0,
      ),
      rampa: capa.gradient?.params.colors?.kind,
    }
  })
  await pagina.waitForTimeout(300)
  check('es una capa de tipo degradado', info.mediaType === 'gradient', info.mediaType)
  check('se llama «Degradado N»', /^Degradado/.test(info.nombre), info.nombre)
  check('nace con sus mandos estáticos', info.estatica)
  check('lleva su rampa de colores', info.rampa === 'ramp')

  const lineal = await muestras()
  const esquinas = [lineal.rejilla[0][0], lineal.rejilla[0][4], lineal.rejilla[4][0], lineal.rejilla[4][4]]
  // El fondo del lienzo es rojo puro: si alguna esquina lo enseña, no llena.
  check(
    'llena el lienzo hasta las esquinas',
    esquinas.every(([r, g, b]) => !(r > 200 && g < 60 && b < 60)),
    JSON.stringify(esquinas),
  )
  const izq = brillo(lineal.rejilla[2][0])
  const der = brillo(lineal.rejilla[2][4])
  const medio = brillo(lineal.rejilla[2][2])
  check('a la izquierda, negro; a la derecha, blanco', izq < 30 && der > 225, `${izq} → ${der}`)
  check('en medio, gris', medio > 100 && medio < 160, `${medio}`)
  check(
    'en un lineal a 0°, arriba y abajo son iguales',
    distancia(lineal.rejilla[0][2], lineal.rejilla[4][2]) <= 3,
  )

  // --- 2· El ángulo gira el degradado --------------------------------------
  await base('angle', 90)
  await pagina.waitForTimeout(250)
  const a90 = await muestras()
  check(
    'a 90° va de arriba (negro) a abajo (blanco)',
    brillo(a90.rejilla[0][2]) < 40 && brillo(a90.rejilla[4][2]) > 215,
    `${brillo(a90.rejilla[0][2])} → ${brillo(a90.rejilla[4][2])}`,
  )
  await base('angle', 0)

  // --- 3· Los cinco tipos pintan cosas distintas ---------------------------
  const porTipo = []
  for (let tipo = 0; tipo < 5; tipo++) {
    await base('type', tipo)
    await pagina.waitForTimeout(220)
    porTipo.push(firma(await muestras()))
  }
  check('los cinco tipos pintan cinco degradados distintos', new Set(porTipo).size === 5)
  // Radial: negro en el centro, más claro en las esquinas.
  await base('type', 1)
  await pagina.waitForTimeout(220)
  const radial = await muestras()
  check(
    'el radial es negro en el centro y claro en las esquinas',
    brillo(radial.rejilla[2][2]) < 20 && brillo(radial.rejilla[0][0]) > 150,
    `${brillo(radial.rejilla[2][2])} / ${brillo(radial.rejilla[0][0])}`,
  )
  // Reflejado: los dos lados iguales.
  await base('type', 3)
  await pagina.waitForTimeout(220)
  const reflejado = await muestras()
  check(
    'el reflejado es simétrico',
    distancia(reflejado.rejilla[2][0], reflejado.rejilla[2][4]) <= 6,
  )
  await base('type', 0)

  // --- 4· La colocación la mueve entera, degradado incluido ----------------
  await pagina.evaluate(() => window.__store.getState().setTransformBase('scale', 0.5))
  await pagina.waitForTimeout(250)
  const media = await muestras()
  check(
    'a media escala las esquinas enseñan el fondo',
    (([r, g, b]) => r > 200 && g < 60 && b < 60)(media.rejilla[0][0]),
    JSON.stringify(media.rejilla[0][0]),
  )
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.setTransformBase('scale', 1)
    s.setTransformBase('rotation', 90)
  })
  await pagina.waitForTimeout(250)
  const girada = await muestras()
  // Girar la CAPA 90° en un lienzo cuadrado lleva la izquierda (negra) arriba.
  // Con el filtro en el sitio equivocado el degradado seguiría horizontal.
  check(
    'girar la capa gira el degradado de dentro',
    brillo(girada.rejilla[0][2]) < 40 && brillo(girada.rejilla[4][2]) > 215,
    `${brillo(girada.rejilla[0][2])} → ${brillo(girada.rejilla[4][2])}`,
  )
  await pagina.evaluate(() => window.__store.getState().setTransformBase('rotation', 0))

  // --- 5· Sus mandos cambian el dibujo --------------------------------------
  await pagina.waitForTimeout(200)
  const antes = firma(await muestras())
  for (const [key, valor, neutro] of [
    ['offset', 30, 0],
    ['scale', 50, 100],
    ['x', 20, 0],
    ['softness', 0, 100],
    ['brightness', 50, 100],
    ['grain', 60, 0],
  ]) {
    await base(key, valor)
    await pagina.waitForTimeout(220)
    check(`«${key}» cambia el dibujo`, firma(await muestras()) !== antes)
    await base(key, neutro)
  }
  // Invertir: negro a la derecha.
  await base('reverse', 1)
  await pagina.waitForTimeout(220)
  const invertido = await muestras()
  check('«Invertir» da la vuelta al degradado', brillo(invertido.rejilla[2][0]) > 225)
  await base('reverse', 0)

  // Repetir con desplazamiento: el borde izquierdo ya no es el negro del final.
  await base('repeat', 1)
  await base('offset', 50)
  await pagina.waitForTimeout(220)
  const repetido = await muestras()
  check(
    '«Repetir» + desplazamiento hace correr los colores',
    brillo(repetido.rejilla[2][0]) > 90,
    `${brillo(repetido.rejilla[2][0])}`,
  )
  await base('offset', 0)
  await base('repeat', 0)

  // --- 6· Degradados de fábrica y tono: solo los colores --------------------
  await pagina.evaluate(() => window.__store.getState().applyGradientPreset(2))
  await pagina.waitForTimeout(220)
  const neon = await muestras()
  const [r0, g0, b0] = neon.rejilla[2][0]
  check('el preset «Neón» empieza en cian', r0 < 60 && g0 > 180 && b0 > 180, `${[r0, g0, b0]}`)
  const tipo = await pagina.evaluate(
    () => window.__store.getState().layers[0].gradient.params.type.base,
  )
  check('el preset no toca el tipo', tipo === 0)
  await base('hue', 120)
  await pagina.waitForTimeout(220)
  check('el tono cambia el color', distancia((await muestras()).rejilla[2][0], [r0, g0, b0]) > 40)
  await base('hue', 0)

  // --- 7· Reacciona a una fuente de modulación ------------------------------
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.setGradientSource('offset', { kind: 'lfo', lfoId: 'lfoT' })
    // 20 % y no 100 %: con todo el recorrido el desplazamiento llega a una
    // vuelta entera, y con «Repetir» una vuelta entera pinta lo mismo que cero.
    s.setGradientAmount('offset', 20)
    s.setGradientBase('repeat', 1)
  })
  await pagina.waitForTimeout(220)
  // Con el LFO a 1 compás (2 s): en 0 y en 0,5 s está en fases distintas.
  const t0 = firma(await muestras(0))
  const t1 = firma(await muestras(0.5))
  check('con un LFO en el desplazamiento, el degradado se mueve con el tiempo', t0 !== t1)
  check('y es determinista: el mismo instante da lo mismo', firma(await muestras(0)) === t0)

  // --- 8· Exportar al doble no cambia el aspecto ---------------------------
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.setGradientAmount('offset', 0)
    s.setGradientBase('repeat', 0)
    s.applyGradientPreset(0)
  })
  await pagina.waitForTimeout(220)
  const x1 = await muestras(0, 1)
  const x2 = await muestras(0, 2)
  check('al doble, el lienzo mide el doble', x2.w === x1.w * 2, `${x1.w} → ${x2.w}`)
  const peor = Math.max(
    ...x1.rejilla.flatMap((fila, i) => fila.map((c, j) => distancia(c, x2.rejilla[i][j]))),
  )
  check('al doble, el degradado es el mismo', peor <= 6, `diferencia máxima ${peor}`)

  // --- 9· Deshacer la quita, borrarla no deja errores -----------------------
  await limpiar()
  await pagina.waitForTimeout(200)
  const sinCapa = firma(await muestras())
  await pagina.evaluate(() => window.__store.getState().addGradient(1))
  await pagina.waitForTimeout(200)
  const hay = await pagina.evaluate(() => window.__store.getState().layers.length)
  await pagina.evaluate(() => window.__store.getState().undo())
  await pagina.waitForTimeout(200)
  const tras = await pagina.evaluate(() => window.__store.getState().layers.length)
  check('deshacer quita la capa', hay === 1 && tras === 0, `${hay} → ${tras}`)
  check('sin la capa, el lienzo vuelve a como estaba', firma(await muestras()) === sinCapa)

  // --- 10· El botón del panel crea una ---------------------------------------
  await pagina.getByRole('button', { name: /Degradado/ }).first().click()
  await pagina.waitForTimeout(250)
  const porBoton = await pagina.evaluate(() => window.__store.getState().layers[0]?.mediaType)
  check('el botón «▤ Degradado» crea una capa de degradado', porBoton === 'gradient')
  const muestrasPanel = await pagina.locator('.gradient-preset').count()
  check('el panel enseña los seis degradados de fábrica', muestrasPanel === 6, `${muestrasPanel}`)

  // --- 11· Se guarda y vuelve entera ---------------------------------------
  await pagina.evaluate(() => {
    const s = window.__store.getState()
    s.applyGradientPreset(3)
    s.setGradientBase('type', 2)
    s.setGradientBase('angle', 33)
    s.setGradientSource('hue', { kind: 'lfo', lfoId: 'lfoT' })
  })
  await pagina.waitForTimeout(1500)
  const pintadoAntes = firma(await muestras(0.3))
  await pagina.reload({ waitUntil: 'networkidle' })
  await pagina.waitForFunction(() => !!window.__store?.getState().layers.length, null, {
    timeout: 15000,
  })
  await pagina.waitForTimeout(600)
  const recargada = await pagina.evaluate(() => {
    const capa = window.__store.getState().layers[0]
    return {
      mediaType: capa.mediaType,
      primera: capa.gradient?.params.colors?.stops?.[0]?.color,
      tipo: capa.gradient?.params.type?.base,
      angulo: capa.gradient?.params.angle?.base,
      fuente: capa.gradient?.params.hue?.mod?.kind,
    }
  })
  check('tras recargar sigue siendo un degradado', recargada.mediaType === 'gradient')
  check('con sus colores', recargada.primera === 0x021b2e, String(recargada.primera))
  check('con su tipo y su ángulo', recargada.tipo === 2 && recargada.angulo === 33)
  check('y con su fuente de modulación', recargada.fuente === 'lfo')
  check('y se pinta igual que antes de recargar', firma(await muestras(0.3)) === pintadoAntes)

  check('sin errores en la consola', erroresConsola.length === 0, erroresConsola.join(' | '))
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\n${fallos.length} fallo(s)`)
  process.exit(1)
}
console.log('\nTodo bien.')

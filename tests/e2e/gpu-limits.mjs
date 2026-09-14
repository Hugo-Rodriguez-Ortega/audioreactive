/**
 * Los tres fallos que muerden en el peor momento: a mitad de un render largo.
 *
 * 1· El aviso del tope de la tarjeta gráfica decía la verdad solo por
 *    casualidad. Se leía de `engineRef.current` en el cuerpo del componente, y
 *    el motor se crea de forma asíncrona bastante después del primer render:
 *    ahí valía `null`, se cogía el valor de reserva de 4096, y nada volvía a
 *    provocar un render. En una tarjeta de 16384 el usuario veía un límite
 *    cuatro veces más bajo; en una de 2048, uno más alto que el real — que es
 *    el caso que rompe cosas.
 *
 * 2· Nada comprobaba `formato × escala` contra ese tope antes de exportar. Un
 *    formato de 2000×2000 a ×3 son 6000 px, y pasarse no da un error claro:
 *    salen fotogramas negros o se cae el contexto. En un render de minutos, eso
 *    se descubre al abrir el fichero.
 *
 * 3· Sin escuchar `webglcontextlost`, perder el contexto dejaba la aplicación
 *    enseñando el último fotograma, sin error y sin nada moviéndose. Indistinguible
 *    de estar colgada.
 *
 *   pnpm dev --port 5199 --strictPort
 *   node tests/e2e/gpu-limits.mjs 5199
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
pagina.on('console', (m) => {
  if (m.type() === 'error') console.error('   [navegador]', m.text())
})

try {
  await pagina.goto(URL, { waitUntil: 'networkidle' })
  // Hasta que el proyecto está cargado: su carga pisaría lo que se monte antes.
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__engine, null, { timeout: 15000 })

  // --- 1· El aviso enseña el tope REAL ------------------------------------
  const real = await pagina.evaluate(() => window.__engine.maxTextureSize)
  const enPantalla = await pagina.evaluate(() => {
    const p = [...document.querySelectorAll('p')].find((el) =>
      el.textContent?.includes('px por lado'),
    )
    const m = p?.textContent?.match(/máximo\s+(\d+)\s+px/)
    return m ? Number(m[1]) : null
  })

  check(
    `el aviso enseña el tope real de la tarjeta (${real} px)`,
    // El aviso lo limita además el tope de la propia aplicación, así que se
    // compara contra el menor de los dos.
    enPantalla !== null && enPantalla === Math.min(8192, real),
    `en pantalla ${enPantalla}, la tarjeta da ${real}`,
  )

  // Comprobar el NÚMERO no basta para probar el arreglo: el valor de reserva de
  // la interfaz es su propio tope (8192) y en una tarjeta que llegue a eso o más
  // coincide con el real, así que la versión defectuosa acertaba de casualidad.
  // El fallo solo se veía en una tarjeta con MENOS de 8192 — justo el caso en el
  // que enseñar un tope demasiado alto deja elegir un tamaño que sale en negro.
  //
  // Así que se prueba el mecanismo: se le cambia el tope al motor, se avisa, y
  // la interfaz tiene que enterarse. Leyendo `engineRef` en el render, como
  // antes, esto no se actualiza nunca.
  const traslCambio = await pagina.evaluate(() => {
    Object.defineProperty(window.__engine, 'maxTextureSize', {
      configurable: true,
      get: () => 2048,
    })
    window.__engineChanged()
    return new Promise((r) =>
      setTimeout(() => {
        const p = [...document.querySelectorAll('p')].find((el) =>
          el.textContent?.includes('px por lado'),
        )
        const m = p?.textContent?.match(/máximo\s+(\d+)\s+px/)
        r(m ? Number(m[1]) : null)
      }, 300),
    )
  })
  check(
    'la interfaz se entera cuando cambia el tope del motor',
    traslCambio === 2048,
    `sigue enseñando ${traslCambio}: el aviso se quedó con el valor del primer render`,
  )

  await pagina.reload({ waitUntil: 'networkidle' })
  // Hasta que el proyecto está cargado: su carga pisaría lo que se monte antes.
  await pagina.waitForFunction(() => !!window.__projects?.getState().loadedId, null, {
    timeout: 15000,
  })
  await pagina.waitForFunction(() => !!window.__engine, null, { timeout: 15000 })

  // --- 2· Pasarse del tope no deja exportar -------------------------------
  await pagina.evaluate((max) => {
    // Un formato que a ×3 se pasa seguro del tope de esta tarjeta.
    const lado = Math.min(8192, Math.floor(max / 2) + 200)
    window.__store.getState().setFormatSize(lado, lado)
  }, real)
  await pagina.waitForTimeout(300)

  const aviso = await pagina.evaluate(() => {
    const sel = [...document.querySelectorAll('select')].find((s) =>
      [...s.options].some((o) => o.textContent?.includes('Máxima')),
    )
    if (!sel) return { error: 'no se encontró el selector de calidad' }
    sel.value = '3'
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    return {}
  })
  if (aviso.error) check('selector de calidad presente', false, aviso.error)
  await pagina.waitForTimeout(300)

  const textoAviso = await pagina.evaluate(
    () =>
      [...document.querySelectorAll('.export-error')].map((el) => el.textContent).join(' | ') ||
      null,
  )
  check(
    'a una calidad que se pasa del tope, la interfaz avisa antes de exportar',
    !!textoAviso && textoAviso.includes('px por lado'),
    textoAviso ? `dice: ${textoAviso}` : 'no apareció ningún aviso',
  )

  // --- 3· Perder el contexto se dice, no se disimula ----------------------
  const habiaAviso = await pagina.evaluate(() => !!document.querySelector('.gl-lost'))
  check('sin incidencias no hay aviso de contexto perdido', !habiaAviso)

  await pagina.evaluate(() => {
    const gl = window.__engine.app.renderer.gl
    gl.getExtension('WEBGL_lose_context').loseContext()
  })
  await pagina.waitForTimeout(600)

  check(
    'al perder el contexto de WebGL se avisa al usuario',
    await pagina.evaluate(() => !!document.querySelector('.gl-lost')),
    'la aplicación se queda muerta sin decir nada',
  )
} finally {
  await navegador.close()
}

if (fallos.length) {
  console.error(`\nFAIL  ${fallos.length} comprobación(es)`)
  process.exit(1)
}
console.log('\nPASS  los límites de la GPU se respetan y se dicen')

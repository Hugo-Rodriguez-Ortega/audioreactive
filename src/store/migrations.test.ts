import { describe, expect, it } from 'vitest'
import { DOC_VERSION, migrateDoc, migrateEffectChain, normalizeNodes } from './migrations'
import {
  DEFAULT_SHAPE,
  type AudioModulation,
  type LayerNode,
  type Lfo,
  type Modulation,
  type NumberParam,
  type ParamState,
  type Tempo,
} from './tree'

/**
 * La banda y la respuesta solo existen si el mando cuelga del SONIDO. Desde que
 * `Modulation` es una unión hay que estrecharla para leerlas, y aquí interesa
 * que el test reviente con un mensaje claro si la fuente no es la esperada.
 */
function audioMod(mod: Modulation): AudioModulation {
  if (mod.kind !== 'audio') throw new Error(`se esperaba fuente de audio, llegó "${mod.kind}"`)
  return mod
}

/**
 * Lo mismo con el mando: desde la v10 `ParamState` es una unión y hay que
 * estrecharla para leer `base`. Todo lo que migra de una versión anterior es
 * numérico por construcción, así que si aquí sale otra cosa es que la migración
 * ha cambiado el tipo de un mando guardado — y eso hay que verlo, no tragarlo.
 */
function num(p: ParamState): NumberParam {
  if (p.kind !== 'number') throw new Error(`se esperaba un mando numérico, llegó "${p.kind}"`)
  return p
}

/**
 * Las migraciones son la única defensa de los proyectos ya guardados frente a
 * los cambios del código. Un fallo aquí no da un error: abre el proyecto MAL, o
 * revienta al arrancar con el trabajo del usuario dentro.
 */

/** Documento tal como lo escribían las versiones anteriores al versionado. */
const legacyDoc = () => ({
  formatId: '1:1',
  canvasColor: '#000000',
  selectedLayerId: 'ly1',
  audioName: 'tema.mp3',
  layers: [
    {
      // Sin `kind`: es de cuando todo eran capas sueltas y no había grupos.
      id: 'ly1',
      name: 'foto',
      visible: true,
      opacity: 1,
      blend: 'normal',
      // Sin `shape`: el motor calcularía NaN con estos efectos.
      effects: [{ id: 'fx1', type: 'blur', enabled: true, base: 0, amount: 40 }],
    },
  ],
})

describe('migrateDoc', () => {
  it('sube un documento sin versión hasta la actual', () => {
    const out = migrateDoc<Record<string, unknown>>(legacyDoc())
    expect(out?.version).toBe(DOC_VERSION)
  })

  it('rellena los campos que la versión antigua no traía', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(legacyDoc())!
    const node = out.layers[0]
    expect(node.kind).toBe('layer')
    expect(node.maskMode).toBeNull()
    expect(node.maskInvert).toBe(false)
    expect((node as { mediaType: string }).mediaType).toBe('image')
  })

  it('convierte el efecto de un mando al modelo multi-parámetro (v1 → v2)', () => {
    // El salto que más puede doler: si esto falla, todos los proyectos
    // guardados pierden sus ajustes de efectos en silencio.
    const out = migrateDoc<{ layers: LayerNode[] }>(legacyDoc())!
    const fx = out.layers[0].effects[0]
    expect(fx.type).toBe('blur')
    // 'blur' tenía un solo mando, que en la v2 se llama 'strength'.
    expect(Object.keys(fx.params)).toEqual(['strength'])
    const p = num(fx.params.strength)
    expect(p.base).toBe(0)
    expect(p.mod.kind).toBe('audio')
    expect(p.mod.amount).toBe(40)
    expect(audioMod(p.mod).band).toEqual({ low: 20, high: 20000 })
    // Sin `shape` completo el moldeado de la señal daría NaN.
    expect(audioMod(p.mod).shape).toEqual(DEFAULT_SHAPE)
  })

  it('conserva la banda y la respuesta que el usuario había ajustado', () => {
    const doc = legacyDoc()
    doc.layers[0].effects[0] = {
      id: 'fx1',
      type: 'pixelate',
      enabled: true,
      base: 24,
      amount: 180,
      band: { low: 60, high: 250 },
      shape: { mode: 'trigger', gain: 4, attack: 5, release: 400, curve: 2, threshold: 0.3 },
    } as (typeof doc.layers)[0]['effects'][0]

    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    const p = num(out.layers[0].effects[0].params.size)
    expect(p.base).toBe(24)
    expect(p.mod.amount).toBe(180)
    expect(audioMod(p.mod).band).toEqual({ low: 60, high: 250 })
    expect(audioMod(p.mod).shape.mode).toBe('trigger')
    expect(audioMod(p.mod).shape.gain).toBe(4)
    expect(audioMod(p.mod).shape.threshold).toBe(0.3)
  })

  it('guarda el ajuste de un tipo desconocido bajo una clave genérica', () => {
    // No se sabe cómo se llamaba su mando, pero tirar el valor sería peor.
    const doc = legacyDoc()
    doc.layers[0].effects = [
      { id: 'fx9', type: 'del-futuro', enabled: true, base: 7, amount: 90 },
    ] as (typeof doc.layers)[0]['effects']
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    expect(num(out.layers[0].effects[0].params.value).base).toBe(7)
  })

  it('no toca lo que el documento ya traía bien', () => {
    const out = migrateDoc<{ canvasColor: string; layers: LayerNode[] }>(legacyDoc())!
    expect(out.canvasColor).toBe('#000000')
    expect(out.layers[0].name).toBe('foto')
  })

  it('un documento ya migrado pasa sin cambios de versión', () => {
    const once = migrateDoc<Record<string, unknown>>(legacyDoc())!
    const twice = migrateDoc<Record<string, unknown>>(once)!
    expect(twice.version).toBe(DOC_VERSION)
    expect(twice.layers).toEqual(once.layers)
  })

  it('NO borra los efectos de tipo desconocido', () => {
    // Vienen de una versión más nueva: tirarlos destruiría el trabajo del
    // usuario en silencio. El motor los ignora y el panel los marca.
    const doc = legacyDoc()
    doc.layers[0].effects.push({
      id: 'fx2',
      type: 'efecto-del-futuro',
      enabled: true,
      base: 1,
      amount: 50,
    })
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    // Invertido respecto a como se escribió: la migración v3 → v4 da la vuelta
    // a la cadena porque el orden pasó a leerse al revés. Lo que importa aquí
    // es que el efecto desconocido SIGA ESTANDO.
    expect(out.layers[0].effects.map((e) => e.type)).toEqual([
      'efecto-del-futuro',
      'blur',
    ])
  })

  it('un documento de una versión MÁS NUEVA se conserva, no se tira', () => {
    const futuro = { ...legacyDoc(), version: DOC_VERSION + 5 }
    const out = migrateDoc<Record<string, unknown>>(futuro)
    expect(out).not.toBeNull()
    // No se sabe migrar hacia atrás, así que se respeta su versión.
    expect(out?.version).toBe(DOC_VERSION + 5)
  })

  it('devuelve null ante algo que no es un documento', () => {
    expect(migrateDoc(null)).toBeNull()
    expect(migrateDoc('vaya')).toBeNull()
    expect(migrateDoc({ sin: 'capas' })).toBeNull()
    expect(migrateDoc({ layers: 'esto no es un array' })).toBeNull()
  })
})

describe('migración v2 → v3 · la colocación sale de la cadena', () => {
  /** Documento v2: efectos multi-mando, con la transformación aún como efecto. */
  const v2 = (effects: unknown[]) => ({
    version: 2,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: 'ly1',
    audioName: null,
    layers: [
      {
        kind: 'layer',
        id: 'ly1',
        name: 'capa',
        visible: true,
        opacity: 1,
        blend: 'normal',
        maskMode: null,
        maskInvert: false,
        mediaType: 'image',
        effects,
      },
    ],
  })

  const fx = (id: string, type: string, key: string, base: number, amount = 0) => ({
    id,
    type,
    enabled: true,
    params: {
      [key]: {
        base,
        mod: { kind: 'audio', amount, band: { low: 20, high: 20000 }, shape: DEFAULT_SHAPE },
      },
    },
  })

  it('mueve escala, rotación y posición a `transform`', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      v2([
        fx('fx1', 'scale', 'scale', 2, 80),
        fx('fx2', 'rotate', 'angle', 45),
        fx('fx3', 'posX', 'offset', 10),
        fx('fx4', 'posY', 'offset', -5),
      ]),
    )!
    const t = out.layers[0].transform
    expect(t.scale.base).toBe(2)
    expect(t.scale.mod.amount).toBe(80)
    expect(t.rotation.base).toBe(45)
    expect(t.x.base).toBe(10)
    expect(t.y.base).toBe(-5)
  })

  it('los saca de la cadena y conserva los demás', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      v2([
        fx('fx1', 'blur', 'strength', 5),
        fx('fx2', 'scale', 'scale', 2),
        fx('fx3', 'pixelate', 'size', 8),
      ]),
    )!
    // La cadena conserva SOLO lo que cascadea. Sale invertido porque después
    // pasa por la migración v3 → v4, que da la vuelta al orden; lo que se
    // comprueba aquí es que la escala desaparece y los filtros no.
    expect(out.layers[0].effects.map((e) => e.type)).toEqual(['pixelate', 'blur'])
  })

  it('sin efectos de transformación, la colocación queda neutra', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(v2([fx('fx1', 'blur', 'strength', 5)]))!
    const t = out.layers[0].transform
    expect(t.scale.base).toBe(1)
    expect(t.rotation.base).toBe(0)
    expect(t.x.base).toBe(0)
    expect(t.y.base).toBe(0)
    expect(t.scale.mod.amount).toBe(0)
  })

  it('compone varias escalas MULTIPLICANDO, como hacía el motor', () => {
    // Es lo que garantiza que el encuadre no se mueva: dos escalas de 2 y 1.5
    // daban ×3 antes, y tienen que seguir dando ×3.
    const out = migrateDoc<{ layers: LayerNode[] }>(
      v2([fx('fx1', 'scale', 'scale', 2), fx('fx2', 'scale', 'scale', 1.5)]),
    )!
    expect(out.layers[0].transform.scale.base).toBeCloseTo(3, 10)
  })

  it('compone varias rotaciones y posiciones SUMANDO', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      v2([
        fx('fx1', 'rotate', 'angle', 30),
        fx('fx2', 'rotate', 'angle', 15),
        fx('fx3', 'posX', 'offset', 10),
        fx('fx4', 'posX', 'offset', -3),
      ]),
    )!
    expect(out.layers[0].transform.rotation.base).toBe(45)
    expect(out.layers[0].transform.x.base).toBe(7)
  })

  it('de varias modulaciones del mismo canal conserva la más fuerte', () => {
    // Un canal solo puede llevar una respuesta: se queda la que más se notaba.
    const out = migrateDoc<{ layers: LayerNode[] }>(
      v2([fx('fx1', 'scale', 'scale', 1.2, 30), fx('fx2', 'scale', 'scale', 1.1, 200)]),
    )!
    expect(out.layers[0].transform.scale.mod.amount).toBe(200)
  })

  it('baja también a los hijos de un grupo', () => {
    const doc = v2([]) as unknown as { layers: Record<string, unknown>[] }
    doc.layers = [
      {
        kind: 'group',
        id: 'g1',
        name: 'G',
        visible: true,
        opacity: 1,
        blend: 'normal',
        maskMode: null,
        maskInvert: false,
        collapsed: false,
        effects: [],
        children: [
          {
            kind: 'layer',
            id: 'ly1',
            name: 'dentro',
            visible: true,
            opacity: 1,
            blend: 'normal',
            maskMode: null,
            maskInvert: false,
            mediaType: 'image',
            effects: [fx('fx1', 'rotate', 'angle', 90)],
          },
        ],
      },
    ]
    const out = migrateDoc<{ layers: LayerNode[] }>({ ...doc, version: 2 })!
    const hijo = (out.layers[0] as { children: LayerNode[] }).children[0]
    expect(hijo.transform.rotation.base).toBe(90)
    expect(hijo.effects).toEqual([])
  })
})

describe('migración v3 → v4 · el orden de la cadena se lee al revés', () => {
  /** Documento v3: ya con `transform`, y la cadena con el orden antiguo. */
  const v3 = (tipos: string[]) => ({
    version: 3,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: 'ly1',
    audioName: null,
    layers: [
      {
        kind: 'layer',
        id: 'ly1',
        name: 'capa',
        visible: true,
        opacity: 1,
        blend: 'normal',
        maskMode: null,
        maskInvert: false,
        mediaType: 'image',
        transform: {},
        effects: tipos.map((type, i) => ({
          id: `fx${i}`,
          type,
          enabled: true,
          params: {},
        })),
      },
    ],
  })

  it('da la vuelta a la cadena para que el resultado no cambie', () => {
    // Hasta la v3 el primero se aplicaba primero; desde la v4, el último. Sin
    // invertir la lista, todos los proyectos guardados cambiarían de aspecto.
    const out = migrateDoc<{ layers: LayerNode[] }>(v3(['blur', 'pixelate', 'noise']))!
    expect(out.layers[0].effects.map((e) => e.type)).toEqual([
      'noise',
      'pixelate',
      'blur',
    ])
  })

  it('baja también a los hijos de un grupo', () => {
    const doc = v3([]) as unknown as { layers: Record<string, unknown>[]; version: number }
    doc.layers = [
      {
        kind: 'group',
        id: 'g1',
        name: 'G',
        visible: true,
        opacity: 1,
        blend: 'normal',
        maskMode: null,
        maskInvert: false,
        collapsed: false,
        transform: {},
        effects: [],
        children: [
          {
            kind: 'layer',
            id: 'ly1',
            name: 'dentro',
            visible: true,
            opacity: 1,
            blend: 'normal',
            maskMode: null,
            maskInvert: false,
            mediaType: 'image',
            transform: {},
            effects: [
              { id: 'a', type: 'blur', enabled: true, params: {} },
              { id: 'b', type: 'noise', enabled: true, params: {} },
            ],
          },
        ],
      },
    ]
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    const hijo = (out.layers[0] as { children: LayerNode[] }).children[0]
    expect(hijo.effects.map((e) => e.id)).toEqual(['b', 'a'])
  })

  it('una cadena de un solo efecto queda igual', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(v3(['blur']))!
    expect(out.layers[0].effects.map((e) => e.type)).toEqual(['blur'])
  })
})

describe('migración v5 → v6 · la opacidad baja a la colocación', () => {
  /** Documento v5: la opacidad todavía es un campo suelto del nodo, de 0 a 1. */
  const v5 = (opacity: number | undefined) => ({
    version: 5,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: 'ly1',
    audioName: null,
    layers: [
      {
        kind: 'layer',
        id: 'ly1',
        name: 'capa',
        visible: true,
        ...(opacity === undefined ? {} : { opacity }),
        blend: 'normal',
        maskMode: null,
        maskInvert: false,
        mediaType: 'image',
        transform: {},
        effects: [],
      },
    ],
  })

  it('convierte 0..1 en % y lo deja en el canal `opacity`', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(v5(0.8))!
    expect(out.layers[0].transform.opacity.base).toBe(80)
  })

  it('entra ESTÁTICO: abrir un proyecto viejo no lo pone a parpadear', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(v5(0.4))!
    expect(out.layers[0].transform.opacity.mod.amount).toBe(0)
  })

  it('borra el campo viejo, para que no haya dos opacidades', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(v5(0.5))!
    expect('opacity' in out.layers[0]).toBe(false)
  })

  it('un nodo sin opacidad se queda opaco', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(v5(undefined))!
    expect(out.layers[0].transform.opacity.base).toBe(100)
  })

  it('baja también a los hijos de un grupo', () => {
    const doc = v5(1) as unknown as { layers: Record<string, unknown>[] }
    doc.layers = [
      {
        kind: 'group',
        id: 'g1',
        name: 'G',
        visible: true,
        opacity: 0.5,
        blend: 'normal',
        maskMode: null,
        maskInvert: false,
        collapsed: false,
        transform: {},
        effects: [],
        children: [
          {
            kind: 'layer',
            id: 'ly1',
            name: 'dentro',
            visible: true,
            opacity: 0.25,
            blend: 'normal',
            maskMode: null,
            maskInvert: false,
            mediaType: 'image',
            transform: {},
            effects: [],
          },
        ],
      },
    ]
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    expect(out.layers[0].transform.opacity.base).toBe(50)
    const hijo = (out.layers[0] as { children: LayerNode[] }).children[0]
    expect(hijo.transform.opacity.base).toBe(25)
  })

  it('no toca el resto de la colocación', () => {
    const doc = v5(0.6) as unknown as { layers: Record<string, unknown>[] }
    ;(doc.layers[0] as Record<string, unknown>).transform = {
      scale: { base: 2, mod: { kind: 'audio', amount: 40, band: {}, shape: {} } },
    }
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    expect(out.layers[0].transform.scale.base).toBe(2)
    expect(out.layers[0].transform.scale.mod.amount).toBe(40)
  })
})

describe('migración v6 → v7 · el pulso y los osciladores', () => {
  /** Documento v6: no existían ni `tempo` ni `lfos`. */
  const v6 = () => ({
    version: 6,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: 'ly1',
    audioName: null,
    layers: [
      {
        kind: 'layer',
        id: 'ly1',
        name: 'capa',
        visible: true,
        blend: 'normal',
        maskMode: null,
        maskInvert: false,
        mediaType: 'image',
        transform: {},
        effects: [
          {
            id: 'fx1',
            type: 'blur',
            enabled: true,
            params: {
              strength: {
                base: 5,
                mod: { kind: 'audio', amount: 60, band: { low: 40, high: 200 }, shape: {} },
              },
            },
          },
        ],
      },
    ],
  })

  it('un proyecto de la v6 llega con pulso y con un LFO listo para usar', () => {
    const out = migrateDoc<{ tempo: Tempo; lfos: Lfo[] }>(v6())!
    expect(out.tempo.bpm).toBeGreaterThan(0)
    expect(out.lfos.length).toBeGreaterThanOrEqual(1)
  })

  it('el pulso NO entra como detectado: nadie ha analizado nada todavía', () => {
    expect(migrateDoc<{ tempo: Tempo }>(v6())!.tempo.detected).toBe(false)
  })

  it('los mandos siguen enganchados al sonido: el proyecto se ve igual', () => {
    // Es la regla de siempre — abrir un proyecto guardado no puede cambiar cómo
    // se ve. Ningún mando de la v6 podía apuntar a un LFO, así que ninguno debe
    // salir apuntando a uno.
    const out = migrateDoc<{ layers: LayerNode[] }>(v6())!
    const mod = num(out.layers[0].effects[0].params.strength).mod
    expect(mod.kind).toBe('audio')
    expect(mod.amount).toBe(60)
  })

  it('un mando enganchado a un LFO SOBREVIVE a la carga', () => {
    // El fallo que esto vigila: si la normalización aplastara todo a
    // `kind: 'audio'`, un montaje guardado con LFOs se abriría quieto y sin
    // ningún aviso. Es exactamente lo que hacía antes de partir `normalizeMod`.
    const doc = v6() as unknown as { layers: Record<string, unknown>[]; lfos: unknown }
    doc.lfos = [{ id: 'lfoA', name: 'Respiración', wave: 'triangle', division: 2 }]
    ;(doc.layers[0].effects as Record<string, unknown>[])[0].params = {
      strength: { base: 5, mod: { kind: 'lfo', amount: 45, lfoId: 'lfoA' } },
    }

    const out = migrateDoc<{ layers: LayerNode[]; lfos: Lfo[] }>(doc)!
    const mod = num(out.layers[0].effects[0].params.strength).mod
    expect(mod.kind).toBe('lfo')
    expect(mod.amount).toBe(45)
    expect(mod.kind === 'lfo' && mod.lfoId).toBe('lfoA')
    expect(out.lfos[0].wave).toBe('triangle')
    expect(out.lfos[0].division).toBe(2)
  })

  it('un enganche a un LFO que ya no existe no revienta nada', () => {
    // Se conserva el id en vez de tirarlo: el motor lo lee como señal 0 y el
    // panel puede enseñarlo para reasignarlo, que es mejor que borrar el ajuste.
    const doc = v6() as unknown as { layers: Record<string, unknown>[] }
    ;(doc.layers[0].effects as Record<string, unknown>[])[0].params = {
      strength: { base: 5, mod: { kind: 'lfo', amount: 30, lfoId: 'fantasma' } },
    }
    const mod = num(migrateDoc<{ layers: LayerNode[] }>(doc)!.layers[0].effects[0].params.strength)
      .mod
    expect(mod.kind === 'lfo' && mod.lfoId).toBe('fantasma')
  })

  it('sanea valores imposibles en vez de propagar NaN al motor', () => {
    // Un BPM a 0 daría un periodo infinito y toda la modulación saldría NaN,
    // que en PixiJS es una capa que desaparece sin decir por qué.
    const doc = v6() as unknown as Record<string, unknown>
    doc.tempo = { bpm: 0, offset: -5, beatsPerBar: 0, detected: true }
    doc.lfos = [{ id: 'x', wave: 'inventada', division: 0, hz: -3, phase: 999 }]

    const out = migrateDoc<{ tempo: Tempo; lfos: Lfo[] }>(doc)!
    expect(out.tempo.bpm).toBeGreaterThan(0)
    expect(out.tempo.offset).toBeGreaterThanOrEqual(0)
    expect(out.tempo.beatsPerBar).toBeGreaterThanOrEqual(1)
    expect(out.lfos[0].wave).toBe('sine')
    expect(out.lfos[0].division).toBeGreaterThan(0)
    expect(out.lfos[0].hz).toBeGreaterThan(0)
    expect(out.lfos[0].phase).toBeLessThanOrEqual(100)
  })
})

describe('normalizeNodes', () => {
  it('baja hasta los hijos de los grupos', () => {
    const out = normalizeNodes([
      {
        kind: 'group',
        id: 'g1',
        name: 'G',
        visible: true,
        opacity: 1,
        blend: 'normal',
        effects: [],
        children: [{ id: 'ly1', name: 'x', effects: [] }],
      },
    ] as unknown as LayerNode[])

    const child = (out[0] as { children: LayerNode[] }).children[0]
    expect(child.kind).toBe('layer')
    expect(child.maskMode).toBeNull()
  })

  it('aguanta un nodo sin `effects` sin reventar', () => {
    // Un `.arproj` de otra máquina puede llegar con cualquier cosa dentro.
    const out = normalizeNodes([{ id: 'ly1', name: 'x' }] as unknown as LayerNode[])
    expect(out[0].effects).toEqual([])
  })

  it('completa un mando al que le falte la modulación entera', () => {
    const out = normalizeNodes([
      {
        kind: 'layer',
        id: 'ly1',
        name: 'x',
        effects: [{ id: 'fx1', type: 'blur', params: { strength: { base: 3 } } }],
      },
    ] as unknown as LayerNode[])
    const p = num(out[0].effects[0].params.strength)
    expect(p.base).toBe(3)
    expect(p.mod.amount).toBe(0)
    expect(audioMod(p.mod).shape).toEqual(DEFAULT_SHAPE)
  })
})

describe('migrateEffectChain', () => {
  it('sube un preset guardado con el esquema de un mando', () => {
    // Los presets viven en localStorage aparte del documento: sin esto,
    // dejarían de aplicarse sin dar ningún error.
    const out = migrateEffectChain([
      { type: 'pixelate', base: 30, amount: 120, band: { low: 20, high: 160 } },
    ])
    expect(num(out[0].params.size).base).toBe(30)
    expect(num(out[0].params.size).mod.amount).toBe(120)
    expect(audioMod(num(out[0].params.size).mod).band).toEqual({ low: 20, high: 160 })
  })

  it('deja intacto un preset que ya está en el esquema nuevo', () => {
    const nuevo = [
      {
        type: 'blur',
        params: {
          strength: {
            base: 5,
            mod: { kind: 'audio', amount: 10, band: { low: 20, high: 100 }, shape: DEFAULT_SHAPE },
          },
        },
      },
    ]
    expect(num(migrateEffectChain(nuevo)[0].params.strength).base).toBe(5)
  })

  it('devuelve una lista vacía ante cualquier basura', () => {
    expect(migrateEffectChain(null)).toEqual([])
    expect(migrateEffectChain('nope')).toEqual([])
  })
})

describe('migración v8 → v9 · el auto-gain por sonoridad', () => {
  /** Documento v8: `autoGain` no existía. */
  const v8 = () => ({
    version: 8,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: null,
    audioName: null,
    layers: [],
  })

  it('un proyecto viejo llega con el auto-gain ACTIVADO', () => {
    // Es una excepción consciente a la regla de que abrir un proyecto guardado
    // no cambia cómo se ve. La corrección ya venía aplicándose a todo desde que
    // se añadió, así que dejarla apagada aquí no restauraría el aspecto
    // original: crearía un tercer comportamiento distinto de los dos que ha
    // habido. Se prefiere que todos los proyectos se comporten igual, con el
    // ajuste a la vista para apagarlo.
    const out = migrateDoc<{ autoGain: boolean }>(v8())
    expect(out?.autoGain).toBe(true)
  })

  it('un proyecto que lo trae apagado lo conserva apagado', () => {
    // Lo que NO puede pasar: que migrar pise una decisión ya tomada.
    const out = migrateDoc<{ autoGain: boolean }>({ ...v8(), version: 9, autoGain: false })
    expect(out?.autoGain).toBe(false)
  })

  it('migrar dos veces no lo vuelve a encender', () => {
    const una = migrateDoc<Record<string, unknown>>({ ...v8(), version: 9, autoGain: false })!
    const dos = migrateDoc<{ autoGain: boolean }>(una)
    expect(dos?.autoGain).toBe(false)
  })
})

/**
 * v9 → v10: el estado de un mando pasa a ser una unión discriminada.
 *
 * Es el salto que desbloquea el mapa de degradado y las Bolas con carácter, y
 * también el que más silenciosamente puede estropear un proyecto guardado: si
 * un mando llegara sin `kind`, el motor leería `base` de algo que no sabe si es
 * un número y el efecto se quedaría plantado en su valor por defecto sin dar
 * ningún error.
 */
describe('v9 → v10 · mandos que no son números', () => {
  const v9 = () => ({
    version: 9,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: null,
    audioName: null,
    autoGain: true,
    layers: [
      {
        kind: 'layer',
        id: 'ly1',
        name: 'x',
        effects: [
          {
            id: 'fx1',
            type: 'blur',
            enabled: true,
            params: { strength: { base: 12, mod: { kind: 'audio', amount: 60 } } },
          },
        ],
        transform: { scale: { base: 2, mod: { kind: 'audio', amount: 30 } } },
      },
    ],
  })

  it('todo lo guardado hasta la v9 se lee como NUMÉRICO', () => {
    // Es correcto por construcción: un número era lo único que el modelo
    // permitía. Lo que importa es que el discriminante llegue puesto.
    const out = migrateDoc<{ layers: LayerNode[]; version: number }>(v9())!
    expect(out.version).toBe(DOC_VERSION)
    const p = num(out.layers[0].effects[0].params.strength)
    expect(p.kind).toBe('number')
    expect(p.base).toBe(12)
    expect(p.mod.amount).toBe(60)
  })

  it('los canales de colocación también', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(v9())!
    expect(out.layers[0].transform.scale.kind).toBe('number')
    expect(out.layers[0].transform.scale.base).toBe(2)
    // Los canales que el documento no traía nacen en su neutro, no en 0.
    expect(out.layers[0].transform.opacity.base).toBe(100)
  })

  it('una RAMPA guardada sobrevive al viaje', () => {
    const doc = v9() as unknown as { version: number; layers: LayerNode[] }
    doc.version = 10
    ;(doc.layers[0].effects[0].params as Record<string, unknown>).gradient = {
      kind: 'ramp',
      // Desordenada y con un valor fuera de rango a propósito.
      stops: [
        { at: 1.4, color: 0xffffff },
        { at: 0.2, color: 0xff0000 },
      ],
    }
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    const p = out.layers[0].effects[0].params.gradient
    expect(p.kind).toBe('ramp')
    // Se guarda saneada: ordenada y dentro de 0..1.
    expect(p.kind === 'ramp' && p.stops.map((s) => s.at)).toEqual([0.2, 1])
  })

  it('un TEXTO guardado sobrevive, y uno corrupto no rompe la carga', () => {
    const doc = v9() as unknown as { version: number; layers: LayerNode[] }
    doc.version = 10
    const params = doc.layers[0].effects[0].params as Record<string, unknown>
    params.glyph = { kind: 'text', value: '@' }
    params.roto = { kind: 'text', value: 42 }
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    const p = out.layers[0].effects[0].params
    expect(p.glyph.kind === 'text' && p.glyph.value).toBe('@')
    // Un valor que no es una cadena se cae a vacío en vez de tumbar el proyecto.
    expect(p.roto.kind === 'text' && p.roto.value).toBe('')
  })

  it('un mando SIN discriminante se completa aunque el doc diga ser de la v10', () => {
    // Es el caso que obliga a que la normalización corra en cada carga y no
    // solo en el paso de migración: un `.arproj` traído de otra máquina puede
    // decir v10 y llegar con un mando a medias.
    const doc = v9() as unknown as { version: number; layers: LayerNode[] }
    doc.version = 10
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    expect(num(out.layers[0].effects[0].params.strength).base).toBe(12)
  })

  it('los presets también se migran (viven fuera del documento)', () => {
    // Sin esto dejarían de aplicarse sin dar ningún error, que es exactamente
    // lo que ya pasó una vez con el cambio de orden de la cadena (v3 → v4).
    const out = migrateEffectChain([
      { id: 'fx9', type: 'blur', params: { strength: { base: 5, mod: { amount: 20 } } } },
    ])
    expect(num(out[0].params.strength).kind).toBe('number')
    expect(num(out[0].params.strength).base).toBe(5)
  })
})

/**
 * v10 → v11: una capa puede DIBUJARSE en vez de venir de un fichero.
 *
 * Lo que hay que vigilar no es el salto (no convierte nada: en la v10 no
 * existían las formas) sino que los dos campos que la describen no puedan
 * discrepar. Una capa que dice ser de forma pero llega sin `shape` no se podría
 * dibujar, y una que trae `shape` sin decirlo no se dibujaría nunca: las dos
 * saldrían en blanco sin ningún error.
 */
describe('v10 → v11 · capas dibujadas', () => {
  const capa = (extra: Record<string, unknown>) => ({
    version: 10,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: null,
    audioName: null,
    autoGain: true,
    layers: [{ kind: 'layer', id: 'ly1', name: 'x', effects: [], ...extra }],
  })

  it('una capa normal sigue sin forma', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(capa({ mediaType: 'image' }))!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.shape).toBeNull()
  })

  it('una capa de forma conserva su tipo y sus mandos', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      capa({
        mediaType: 'shape',
        shape: { kind: 'star', params: { radius: { kind: 'number', base: 42 } } },
      }),
    )!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.shape?.kind).toBe('star')
    expect(
      capa0.kind === 'layer' && num(capa0.shape!.params.radius).base,
    ).toBe(42)
    // Y su modulación queda completa, no a medias.
    expect(capa0.kind === 'layer' && num(capa0.shape!.params.radius).mod.kind).toBe('audio')
  })

  it('«shape» sin `mediaType: shape` se descarta', () => {
    // El campo que manda es `mediaType`. Dejar la forma colgando sería guardar
    // un estado que nadie va a dibujar y que reaparecería el día que alguien
    // cambiara el tipo de la capa.
    const out = migrateDoc<{ layers: LayerNode[] }>(
      capa({ mediaType: 'video', shape: { kind: 'rect', params: {} } }),
    )!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.shape).toBeNull()
  })

  it('una forma sin `shape` no se queda sin nada que dibujar', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(capa({ mediaType: 'shape' }))!
    const capa0 = out.layers[0]
    // Se completa con la primitiva más simple en vez de dejar `null`, que
    // dejaría la capa muerta en el panel sin decir por qué.
    expect(capa0.kind === 'layer' && capa0.shape?.kind).toBe('rect')
  })

  it('sube la versión del documento', () => {
    const out = migrateDoc<{ version: number }>(capa({ mediaType: 'image' }))!
    expect(out.version).toBe(DOC_VERSION)
  })
})

/**
 * v11 → v12: una capa puede ser un TEXTO, y el documento gana la lista de
 * fuentes que usa.
 *
 * Como con las formas, el salto no convierte nada (en la v11 no había textos).
 * Lo que hay que vigilar es lo mismo —que `mediaType` y `text` no discrepen— más
 * una cosa nueva: la lista de fuentes. Una entrada rota ahí no deja una capa en
 * blanco, deja un texto con la letra equivocada, que es más difícil de atribuir.
 */
describe('v11 → v12 · capas de texto y fuentes del proyecto', () => {
  const doc = (extra: Record<string, unknown>, fonts?: unknown) => ({
    version: 11,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: null,
    audioName: null,
    autoGain: true,
    ...(fonts === undefined ? {} : { fonts }),
    layers: [{ kind: 'layer', id: 'ly1', name: 'x', effects: [], ...extra }],
  })

  it('una capa normal sigue sin texto', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(doc({ mediaType: 'image' }))!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.text).toBeNull()
  })

  it('una capa de texto conserva su fuente y sus mandos', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      doc({
        mediaType: 'text',
        text: {
          fontId: 'b-anton',
          params: {
            content: { kind: 'text', value: 'HOLA' },
            size: { kind: 'number', base: 30 },
          },
        },
      }),
    )!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.text?.fontId).toBe('b-anton')
    expect(capa0.kind === 'layer' && capa0.text!.params.content).toEqual({
      kind: 'text',
      value: 'HOLA',
    })
    expect(capa0.kind === 'layer' && num(capa0.text!.params.size).base).toBe(30)
    // Y su modulación queda completa, no a medias.
    expect(capa0.kind === 'layer' && num(capa0.text!.params.size).mod.kind).toBe('audio')
  })

  it('«text» sin `mediaType: text` se descarta', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      doc({ mediaType: 'image', text: { fontId: 'b-inter', params: {} } }),
    )!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.text).toBeNull()
  })

  it('un texto sin fuente apunta a ninguna en vez de inventarse una', () => {
    // La de repuesto la pone el motor al dibujar. Escribir aquí una fuente que
    // el usuario no eligió dejaría en el documento una decisión que no tomó.
    const out = migrateDoc<{ layers: LayerNode[] }>(doc({ mediaType: 'text' }))!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.text?.fontId).toBe('')
  })

  it('un proyecto anterior a la v12 no trae fuentes', () => {
    const out = migrateDoc<{ fonts: unknown[] }>(doc({ mediaType: 'image' }))!
    expect(out.fonts).toEqual([])
  })

  it('las fuentes se sanean y las inservibles se caen', () => {
    const out = migrateDoc<{ fonts: Array<Record<string, unknown>> }>(
      doc({ mediaType: 'image' }, [
        { id: 'b-inter', label: 'Inter', weight: '100 900', embedded: false, bundledId: 'inter' },
        // Sin id no hay forma de que ninguna capa la apunte ni de encontrar sus
        // bytes: se cae en vez de quedarse dando error por fotograma.
        { label: 'Rota' },
        // Sin nombre ni peso: se completa, que sí tiene arreglo.
        { id: 'l-x', embedded: true },
      ]),
    )!
    expect(out.fonts.map((f) => f.id)).toEqual(['b-inter', 'l-x'])
    expect(out.fonts[1]).toMatchObject({ label: 'l-x', weight: '400', embedded: true })
    // Una fuente embebida NO se marca como de fábrica por descuido.
    expect(out.fonts[1].bundledId).toBeUndefined()
  })

  it('sube la versión del documento', () => {
    const out = migrateDoc<{ version: number }>(doc({ mediaType: 'image' }))!
    expect(out.version).toBe(DOC_VERSION)
  })
})

describe('v12 → v13 · capas de cámara', () => {
  const doc = (extra: Record<string, unknown>) => ({
    version: 12,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: null,
    audioName: null,
    autoGain: true,
    fonts: [],
    layers: [{ kind: 'layer', id: 'ly1', name: 'x', effects: [], ...extra }],
  })

  it('una capa normal sigue sin cámara', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(doc({ mediaType: 'image' }))!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.camera).toBeNull()
  })

  it('una capa de cámara conserva su cámara, su nombre y el espejo', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      doc({
        mediaType: 'camera',
        camera: { deviceId: 'abc123', label: 'Cámara del MacBook Pro', mirror: false },
      }),
    )!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.camera).toEqual({
      deviceId: 'abc123',
      label: 'Cámara del MacBook Pro',
      mirror: false,
    })
  })

  it('«camera» sin `mediaType: camera` se descarta', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      doc({ mediaType: 'image', camera: { deviceId: 'x', label: 'y', mirror: true } }),
    )!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.camera).toBeNull()
  })

  it('una cámara a medias se completa sin inventarse un dispositivo', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(doc({ mediaType: 'camera' }))!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.camera).toEqual({ deviceId: '', label: '', mirror: true })
  })

  it('sube la versión del documento', () => {
    const out = migrateDoc<{ version: number }>(doc({ mediaType: 'image' }))!
    expect(out.version).toBe(DOC_VERSION)
  })
})

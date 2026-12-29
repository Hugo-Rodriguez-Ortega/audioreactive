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
 * The band and the response only exist if the control hangs from the SOUND.
 * Since `Modulation` became a union it has to be narrowed to read them, and here
 * we want the test to blow up with a clear message if the source is not the
 * expected one.
 */
function audioMod(mod: Modulation): AudioModulation {
  if (mod.kind !== 'audio') throw new Error(`se esperaba fuente de audio, llegó "${mod.kind}"`)
  return mod
}

/**
 * The same with the control: since v10 `ParamState` is a union and has to be
 * narrowed to read `base`. Everything migrating from an earlier version is
 * numeric by construction, so if something else comes out here it means the
 * migration has changed a saved control's type — and that has to be seen, not
 * swallowed.
 */
function num(p: ParamState): NumberParam {
  if (p.kind !== 'number') throw new Error(`se esperaba un mando numérico, llegó "${p.kind}"`)
  return p
}

/**
 * The migrations are saved projects' only defence against changes to the code.
 * A failure here does not raise an error: it opens the project WRONG, or blows
 * up at startup with the user's work inside.
 */

/** A document as the versions before versioning wrote it. */
const legacyDoc = () => ({
  formatId: '1:1',
  canvasColor: '#000000',
  selectedLayerId: 'ly1',
  audioName: 'tema.mp3',
  layers: [
    {
      // With no `kind`: from when everything was loose layers and there were no groups.
      id: 'ly1',
      name: 'foto',
      visible: true,
      opacity: 1,
      blend: 'normal',
      // With no `shape`: the engine would compute NaN with these effects.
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
    // The step that can hurt most: if this fails, every saved project silently
    // loses its effect settings.
    const out = migrateDoc<{ layers: LayerNode[] }>(legacyDoc())!
    const fx = out.layers[0].effects[0]
    expect(fx.type).toBe('blur')
    // 'blur' had a single control, which in v2 is called 'strength'.
    expect(Object.keys(fx.params)).toEqual(['strength'])
    const p = num(fx.params.strength)
    expect(p.base).toBe(0)
    expect(p.mod.kind).toBe('audio')
    expect(p.mod.amount).toBe(40)
    expect(audioMod(p.mod).band).toEqual({ low: 20, high: 20000 })
    // Without a complete `shape` the signal shaping would give NaN.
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
    // There is no telling what its control was called, but throwing the value away would be worse.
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
    // They come from a newer version: throwing them away would silently destroy
    // the user's work. The engine ignores them and the panel marks them.
    const doc = legacyDoc()
    doc.layers[0].effects.push({
      id: 'fx2',
      type: 'efecto-del-futuro',
      enabled: true,
      base: 1,
      amount: 50,
    })
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    // Reversed against how it was written: the v3 → v4 migration flips the
    // chain because the order started reading the other way. What matters here
    // is that the unknown effect IS STILL THERE.
    expect(out.layers[0].effects.map((e) => e.type)).toEqual([
      'efecto-del-futuro',
      'blur',
    ])
  })

  it('un documento de una versión MÁS NUEVA se conserva, no se tira', () => {
    const futuro = { ...legacyDoc(), version: DOC_VERSION + 5 }
    const out = migrateDoc<Record<string, unknown>>(futuro)
    expect(out).not.toBeNull()
    // Migrating backwards is not something we know how to do, so its version is respected.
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
  /** A v2 document: multi-control effects, with the transform still an effect. */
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
    // The chain keeps ONLY what cascades. It comes out reversed because it then
    // goes through the v3 → v4 migration, which flips the order; what is checked
    // here is that the scale disappears and the filters do not.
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
    // It is what guarantees the framing does not move: two scales of 2 and 1.5
    // gave ×3 before, and they have to go on giving ×3.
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
    // A channel can only carry one response: the one that showed most is kept.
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
  /** A v3 document: already with `transform`, and the chain in the old order. */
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
    // Up to v3 the first was applied first; from v4, the last. Without
    // reversing the list, every saved project would change its look.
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
  /** A v5 document: the opacity is still a loose field on the node, from 0 to 1. */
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
  /** A v6 document: neither `tempo` nor `lfos` existed. */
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
    // It is the usual rule — opening a saved project cannot change how it
    // looks. No v6 control could point at an LFO, so none must come out pointing
    // at one.
    const out = migrateDoc<{ layers: LayerNode[] }>(v6())!
    const mod = num(out.layers[0].effects[0].params.strength).mod
    expect(mod.kind).toBe('audio')
    expect(mod.amount).toBe(60)
  })

  it('un mando enganchado a un LFO SOBREVIVE a la carga', () => {
    // The failure this watches for: if the normalisation flattened everything
    // to `kind: 'audio'`, a montage saved with LFOs would open still and with no
    // warning at all. It is exactly what it did before `normalizeMod` was split.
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
    // The id is kept rather than thrown away: the engine reads it as signal 0
    // and the panel can show it for reassignment, which beats deleting the
    // setting.
    const doc = v6() as unknown as { layers: Record<string, unknown>[] }
    ;(doc.layers[0].effects as Record<string, unknown>[])[0].params = {
      strength: { base: 5, mod: { kind: 'lfo', amount: 30, lfoId: 'fantasma' } },
    }
    const mod = num(migrateDoc<{ layers: LayerNode[] }>(doc)!.layers[0].effects[0].params.strength)
      .mod
    expect(mod.kind === 'lfo' && mod.lfoId).toBe('fantasma')
  })

  it('sanea valores imposibles en vez de propagar NaN al motor', () => {
    // A BPM of 0 would give an infinite period and all the modulation would
    // come out NaN, which in PixiJS is a layer disappearing without saying
    // why.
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
    // An `.arproj` from another machine can arrive with anything inside.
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

describe('el instrumento de una modulación (v23)', () => {
  const conMod = (mod: unknown) =>
    normalizeNodes([
      {
        kind: 'layer',
        id: 'ly1',
        name: 'x',
        effects: [{ id: 'fx1', type: 'blur', params: { strength: { base: 3, mod } } }],
      },
    ] as unknown as LayerNode[])

  it('lo conserva al cargar', () => {
    // normalizeMod rebuilds the object: without handling the field it would be
    // wiped on every load and the control would go back to the mix in silence.
    const out = conMod({ kind: 'audio', amount: 80, band: { low: 40, high: 120 }, stem: 'drums' })
    const mod = audioMod(num(out[0].effects[0].params.strength).mod)
    expect(mod.stem).toBe('drums')
    expect(mod.band).toEqual({ low: 40, high: 120 })
  })

  it('sin instrumento es la mezcla, como antes de que existieran', () => {
    const out = conMod({ kind: 'audio', amount: 80, band: { low: 40, high: 120 } })
    expect('stem' in audioMod(num(out[0].effects[0].params.strength).mod)).toBe(false)
  })

  it('un instrumento que esta versión no conoce se lee como la mezcla', () => {
    const out = conMod({ kind: 'audio', amount: 80, stem: 'piano' })
    expect(audioMod(num(out[0].effects[0].params.strength).mod).stem).toBeUndefined()
  })

  it('un documento v22 sube a la v23 sin cambiar nada', () => {
    const doc = {
      version: 22,
      layers: [
        {
          kind: 'layer',
          id: 'ly1',
          name: 'x',
          effects: [
            {
              id: 'fx1',
              type: 'blur',
              params: { strength: { kind: 'number', base: 3, mod: { kind: 'audio', amount: 50 } } },
            },
          ],
        },
      ],
    }
    const out = migrateDoc<Record<string, unknown>>(doc)
    expect(out?.version).toBe(DOC_VERSION)
    expect(DOC_VERSION).toBeGreaterThanOrEqual(23)
  })
})

describe('migrateEffectChain', () => {
  it('sube un preset guardado con el esquema de un mando', () => {
    // The presets live in localStorage apart from the document: without this,
    // they would stop applying with no error at all.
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
  /** A v8 document: `autoGain` did not exist. */
  const v8 = () => ({
    version: 8,
    formatId: '1:1',
    canvasColor: '#000',
    selectedLayerId: null,
    audioName: null,
    layers: [],
  })

  it('un proyecto viejo llega con el auto-gain ACTIVADO', () => {
    // It is a deliberate exception to the rule that opening a saved project
    // does not change how it looks. The correction had already been applied to
    // everything since it was added, so leaving it off here would not restore
    // the original look: it would create a third behaviour different from the
    // two there have been. Better that every project behaves the same, with the
    // setting in plain sight to switch it off.
    const out = migrateDoc<{ autoGain: boolean }>(v8())
    expect(out?.autoGain).toBe(true)
  })

  it('un proyecto que lo trae apagado lo conserva apagado', () => {
    // What must NOT happen: migrating stomping on a decision already made.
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
 * v9 → v10: a control's state becomes a discriminated union.
 *
 * It is the step that unlocks the gradient map and the Balls with a character,
 * and also the one that can spoil a saved project most silently: if a control
 * arrived with no `kind`, the engine would read `base` off something it cannot
 * tell is a number and the effect would sit at its default value with no error
 * at all.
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
    // It is correct by construction: a number was all the model allowed. What
    // matters is that the discriminant arrives set.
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
    // The channels the document did not carry are born at their neutral, not at 0.
    expect(out.layers[0].transform.opacity.base).toBe(100)
  })

  it('una RAMPA guardada sobrevive al viaje', () => {
    const doc = v9() as unknown as { version: number; layers: LayerNode[] }
    doc.version = 10
    ;(doc.layers[0].effects[0].params as Record<string, unknown>).gradient = {
      kind: 'ramp',
      // Out of order and with an out-of-range value on purpose.
      stops: [
        { at: 1.4, color: 0xffffff },
        { at: 0.2, color: 0xff0000 },
      ],
    }
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    const p = out.layers[0].effects[0].params.gradient
    expect(p.kind).toBe('ramp')
    // It is stored sanitised: sorted and within 0..1.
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
    // A value that is not a string falls back to empty instead of bringing the project down.
    expect(p.roto.kind === 'text' && p.roto.value).toBe('')
  })

  it('un mando SIN discriminante se completa aunque el doc diga ser de la v10', () => {
    // It is the case that forces the normalisation to run on every load and not
    // only on the migration step: an `.arproj` brought from another machine can
    // claim v10 and arrive with a half-done control.
    const doc = v9() as unknown as { version: number; layers: LayerNode[] }
    doc.version = 10
    const out = migrateDoc<{ layers: LayerNode[] }>(doc)!
    expect(num(out.layers[0].effects[0].params.strength).base).toBe(12)
  })

  it('los presets también se migran (viven fuera del documento)', () => {
    // Without this they would stop applying with no error at all, which is
    // exactly what happened once before with the chain's order change
    // (v3 → v4).
    const out = migrateEffectChain([
      { id: 'fx9', type: 'blur', params: { strength: { base: 5, mod: { amount: 20 } } } },
    ])
    expect(num(out[0].params.strength).kind).toBe('number')
    expect(num(out[0].params.strength).base).toBe(5)
  })
})

/**
 * v10 → v11: a layer can be DRAWN instead of coming from a file.
 *
 * What has to be watched is not the step (it converts nothing: in v10 shapes did
 * not exist) but that the two fields describing it cannot disagree. A layer
 * claiming to be a shape but arriving with no `shape` could not be drawn, and
 * one carrying `shape` without saying so would never be drawn: both would come
 * out blank with no error at all.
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
    // And its modulation ends up complete, not half done.
    expect(capa0.kind === 'layer' && num(capa0.shape!.params.radius).mod.kind).toBe('audio')
  })

  it('«shape» sin `mediaType: shape` se descarta', () => {
    // The field in charge is `mediaType`. Leaving the shape dangling would mean
    // storing a state nobody is going to draw and that would resurface the day
    // someone changed the layer's type.
    const out = migrateDoc<{ layers: LayerNode[] }>(
      capa({ mediaType: 'video', shape: { kind: 'rect', params: {} } }),
    )!
    const capa0 = out.layers[0]
    expect(capa0.kind === 'layer' && capa0.shape).toBeNull()
  })

  it('una forma sin `shape` no se queda sin nada que dibujar', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(capa({ mediaType: 'shape' }))!
    const capa0 = out.layers[0]
    // It is completed with the simplest primitive instead of leaving `null`,
    // which would leave the layer dead in the panel without saying why.
    expect(capa0.kind === 'layer' && capa0.shape?.kind).toBe('rect')
  })

  it('sube la versión del documento', () => {
    const out = migrateDoc<{ version: number }>(capa({ mediaType: 'image' }))!
    expect(out.version).toBe(DOC_VERSION)
  })
})

/**
 * v11 → v12: a layer can be TEXT, and the document gains the list of fonts it
 * uses.
 *
 * As with the shapes, the step converts nothing (in v11 there was no text). What
 * has to be watched is the same — that `mediaType` and `text` do not disagree —
 * plus something new: the font list. A broken entry there does not leave a layer
 * blank, it leaves text in the wrong typeface, which is harder to attribute.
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
    // And its modulation ends up complete, not half done.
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
    // The fallback is set by the engine when drawing. Writing a font the user
    // did not choose here would leave a decision in the document that they never
    // made.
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
        // With no id there is no way for any layer to point at it nor to find
        // its bytes: it is dropped instead of raising an error per frame.
        { label: 'Rota' },
        // With no name and no weight: it is completed, which can be fixed.
        { id: 'l-x', embedded: true },
      ]),
    )!
    expect(out.fonts.map((f) => f.id)).toEqual(['b-inter', 'l-x'])
    expect(out.fonts[1]).toMatchObject({ label: 'l-x', weight: '400', embedded: true })
    // An embedded font is NOT marked as a factory one by oversight.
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

describe('los tiradores de un trazado sobreviven a la carga (2026-09-20)', () => {
  it('se conservan al normalizar, y un punto sin ellos sigue sin ellos', () => {
    const doc = {
      ...legacyDoc(),
      version: DOC_VERSION,
      layers: [
        {
          kind: 'layer',
          id: 'ly1',
          name: 'trazado',
          visible: true,
          mediaType: 'shape',
          shape: {
            kind: 'path',
            params: {},
            points: [
              { x: 0, y: 0 },
              { x: 10, y: 0, hIn: { x: -3, y: -4 }, hOut: { x: 3, y: 4 } },
            ],
          },
          effects: [],
        },
      ],
    }
    const out = migrateDoc<{ layers: { shape: { points: unknown[] } }[] }>(doc)!
    const puntos = out.layers[0].shape.points as {
      x: number
      hIn?: { x: number }
      hOut?: { y: number }
    }[]
    // Hasta el 2026-09-20 esto copiaba el punto como {x, y} y borraba los
    // tiradores en cada carga: el trazado volvía recto sin que nadie lo tocara.
    expect(puntos[1].hIn).toEqual({ x: -3, y: -4 })
    expect(puntos[1].hOut).toEqual({ x: 3, y: 4 })
    expect(puntos[0].hIn).toBeUndefined()
    expect(puntos[0].hOut).toBeUndefined()
  })

  it('un tirador con basura dentro se descarta en vez de romper la curva', () => {
    const doc = {
      ...legacyDoc(),
      version: DOC_VERSION,
      layers: [
        {
          kind: 'layer',
          id: 'ly1',
          name: 'trazado',
          visible: true,
          mediaType: 'shape',
          shape: {
            kind: 'path',
            params: {},
            points: [{ x: 0, y: 0, hIn: { x: 'no', y: 2 }, hOut: null }],
          },
          effects: [],
        },
      ],
    }
    const out = migrateDoc<{ layers: { shape: { points: unknown[] } }[] }>(doc)!
    const punto = out.layers[0].shape.points[0] as { hIn?: unknown; hOut?: unknown }
    expect(punto.hIn).toBeUndefined()
    expect(punto.hOut).toBeUndefined()
  })
})

describe('capas de degradado (v22, 2026-09-22)', () => {
  const conCapa = (capa: Record<string, unknown>) => ({
    ...legacyDoc(),
    version: DOC_VERSION,
    layers: [{ kind: 'layer', id: 'ly1', name: 'd', visible: true, effects: [], ...capa }],
  })

  it('una capa de degradado conserva sus mandos, rampa incluida', () => {
    const out = migrateDoc<{ layers: LayerNode[] }>(
      conCapa({
        mediaType: 'gradient',
        gradient: {
          params: {
            colors: { kind: 'ramp', stops: [{ at: 0, color: 0xff0000 }, { at: 1, color: 0x0000ff }] },
            angle: { kind: 'number', base: 45, mod: { kind: 'audio', amount: 30 } },
          },
        },
      }),
    )!
    const capa = out.layers[0]
    expect(capa.kind === 'layer' && capa.gradient?.params.colors).toEqual({
      kind: 'ramp',
      stops: [
        { at: 0, color: 0xff0000 },
        { at: 1, color: 0x0000ff },
      ],
    })
    const angulo = capa.kind === 'layer' ? capa.gradient?.params.angle : undefined
    expect(angulo?.kind === 'number' && angulo.base).toBe(45)
  })

  it('un degradado sin campo se completa vacío, y otra capa no lo arrastra', () => {
    const vacio = migrateDoc<{ layers: LayerNode[] }>(conCapa({ mediaType: 'gradient' }))!
    const a = vacio.layers[0]
    expect(a.kind === 'layer' && a.gradient).toEqual({ params: {} })
    const imagen = migrateDoc<{ layers: LayerNode[] }>(
      conCapa({ mediaType: 'image', gradient: { params: {} } }),
    )!
    const b = imagen.layers[0]
    expect(b.kind === 'layer' && b.gradient).toBeNull()
  })

  it('un documento v21 sube a v22 sin tocar sus capas', () => {
    const out = migrateDoc<{ version: number; layers: LayerNode[] }>({
      ...conCapa({ mediaType: 'image' }),
      version: 21,
    })!
    expect(out.version).toBe(DOC_VERSION)
    const capa = out.layers[0]
    expect(capa.kind === 'layer' && capa.gradient).toBeNull()
  })
})

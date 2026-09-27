import { describe, expect, it } from 'vitest'
import { copiarCapa, copiarMando, planPegarCapa, reescalar } from './keyClipboard'
import type { LayerNode } from '../store/tree'

const num = (base: number, keys?: { t: number; v: number; ease: 'linear' | 'smooth' | 'hold' }[]) => ({
  kind: 'number' as const,
  base,
  mod: { kind: 'audio' as const, amount: 0, band: { low: 20, high: 20000 }, shape: {} },
  ...(keys ? { keys } : {}),
})

const transform = (scaleKeys?: Parameters<typeof num>[1]) => ({
  x: num(0),
  y: num(0),
  scale: num(1, scaleKeys),
  stretchX: num(1),
  stretchY: num(1),
  rotation: num(0),
  opacity: num(1),
})

const capa = (over: Record<string, unknown>) =>
  ({
    kind: 'layer',
    id: 'l',
    name: 'Capa',
    effects: [],
    transform: transform(),
    shape: null,
    text: null,
    gradient: null,
    ...over,
  }) as unknown as LayerNode

describe('reescalar', () => {
  const curva = {
    etiqueta: 'x',
    keys: [
      { t: 0, v: 0, ease: 'linear' as const },
      { t: 1, v: 5, ease: 'smooth' as const },
      { t: 2, v: 10, ease: 'hold' as const },
    ],
    min: 0,
    max: 10,
  }

  it('con el mismo rango copia los valores tal cual', () => {
    expect(reescalar(curva, 0, 10).map((k) => k.v)).toEqual([0, 5, 10])
  })

  it('a otro rango conserva la forma: la misma fracción del recorrido', () => {
    expect(reescalar(curva, 0, 2).map((k) => k.v)).toEqual([0, 1, 2])
    expect(reescalar(curva, -1, 1).map((k) => k.v)).toEqual([-1, 0, 1])
  })

  it('conserva los instantes y las curvas', () => {
    const r = reescalar(curva, 0, 2)
    expect(r.map((k) => k.t)).toEqual([0, 1, 2])
    expect(r.map((k) => k.ease)).toEqual(['linear', 'smooth', 'hold'])
  })

  it('nunca se sale del rango del destino', () => {
    const fuera = { ...curva, keys: [{ t: 0, v: 50, ease: 'linear' as const }] }
    expect(reescalar(fuera, 0, 10)[0].v).toBe(10)
  })
})

describe('copiar y pegar entre capas', () => {
  const k = [
    { t: 0, v: 1, ease: 'linear' as const },
    { t: 2, v: 3, ease: 'linear' as const },
  ]

  it('copia solo lo que está animado', () => {
    const origen = capa({ transform: transform(k) })
    const anim = copiarCapa(origen)
    expect([...anim.keys()]).toEqual(['tr:scale'])
    expect(copiarMando(origen, { kind: 'tr', channel: 'x' })).toBeNull()
    expect(copiarMando(origen, { kind: 'tr', channel: 'scale' })?.keys).toEqual(k)
  })

  it('la colocación va canal a canal, con los mismos valores', () => {
    const anim = copiarCapa(capa({ transform: transform(k) }))
    const { escrituras, sinSitio } = planPegarCapa(capa({}), anim)
    expect(sinSitio).toEqual([])
    expect(escrituras).toEqual([{ target: { kind: 'tr', channel: 'scale' }, keys: k }])
  })

  it('un efecto que el destino no tiene se cuenta, no se inventa', () => {
    const origen = capa({
      effects: [{ id: 'a', type: 'blur', enabled: true, params: { strength: num(1, k) } }],
    })
    const { escrituras, sinSitio } = planPegarCapa(capa({}), copiarCapa(origen))
    expect(escrituras).toEqual([])
    expect(sinSitio.length).toBe(1)
  })

  it('los efectos se emparejan por tipo y por orden, no por id', () => {
    const origen = capa({
      effects: [
        { id: 'a', type: 'blur', enabled: true, params: { strength: num(1) } },
        { id: 'b', type: 'blur', enabled: true, params: { strength: num(1, k) } },
      ],
    })
    const destino = capa({
      effects: [
        { id: 'x', type: 'blur', enabled: true, params: { strength: num(1) } },
        { id: 'y', type: 'blur', enabled: true, params: { strength: num(1) } },
      ],
    })
    const { escrituras } = planPegarCapa(destino, copiarCapa(origen))
    // The SECOND Blur of the source lands on the SECOND of the target.
    expect(escrituras.map((e) => e.target)).toEqual([{ kind: 'fx', id: 'y', key: 'strength' }])
  })
})

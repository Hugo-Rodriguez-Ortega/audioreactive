import { optionParam, param, type EffectDef } from '../types'

/**
 * Trails.
 *
 * Not filters: the engine keeps a pair of accumulation textures per node and
 * repaints the previous one, faded, underneath the current frame. These effects
 * only describe how that accumulation behaves.
 */
export const TRAIL_EFFECTS: EffectDef[] = [
  {
    type: 'trail',
    label: 'Estelas',
    category: 'Estilo',
    kind: 'trail',
    params: [
      // SECONDS until the trail fades out, not a per-frame alpha: that is what
      // makes the same setting last the same at 24, 30 or 60 fps, and what
      // keeps the exported video matching the preview.
      param('seconds', 'Persistencia (s)', {
        min: 0,
        max: 10,
        step: 0.05,
        default: 1.2,
        amount: 20,
      }),
    ],
    applyTrail: (v, d) => {
      d.seconds = v.seconds
    },
  },
  {
    type: 'trailZoom',
    label: 'Zoom de estela',
    category: 'Estilo',
    kind: 'trail',
    params: [
      // Scale applied to the ACCUMULATED trail each step: below 1 it walks
      // inwards (the infinite tunnel), above 1 it opens outwards. Needs the
      // Estelas effect on the same node — there is nothing to transform without
      // an accumulation buffer.
      param('zoom', 'Zoom por segundo', {
        min: 0.2,
        max: 3,
        step: 0.005,
        default: 1,
        amount: 20,
      }),
    ],
    applyTrail: (v, d) => {
      d.zoom = v.zoom
    },
  },
  {
    type: 'trailSpin',
    label: 'Giro de estela',
    category: 'Estilo',
    kind: 'trail',
    params: [
      // Degrees per second, so it does not depend on the frame rate. Combined
      // with the zoom it draws spirals.
      param('spin', 'Grados por segundo', {
        min: -180,
        max: 180,
        step: 0.5,
        default: 0,
        amount: 20,
      }),
    ],
    applyTrail: (v, d) => {
      d.spin = v.spin
    },
  },
]

/**
 * Echo: copias de la capa en instantes ANTERIORES.
 *
 * Vive con las estelas porque comparte familia —se acumula por nodo y su
 * posición en la cadena no significa nada— pero hace lo contrario: la estela
 * acumula píxeles ya pintados, así que una capa en movimiento se emborrona en
 * un rastro continuo; el eco enseña la capa ENTERA y nítida donde estaba hace un
 * paso, dos pasos, tres. Por eso sigue el movimiento en vez de disolverlo.
 *
 * Sale barato porque no recompone el nodo N veces: se dibuja UNA vez con su
 * cadena de efectos y las copias son ese mismo dibujo colocado con la
 * transformación que el nodo tenía entonces.
 */
export const ECHO_EFFECTS: EffectDef[] = [
  {
    type: 'echo',
    label: 'Echo',
    category: 'Estilo',
    kind: 'echo',
    params: [
      param('steps', 'Pasos', { min: 0, max: 12, step: 1, default: 4, amount: 50 }),
      // En segundos y no en compases: el eco se ajusta a ojo contra el
      // movimiento de la capa, que puede no ir al compás. Quien quiera el
      // compás lo pone a mano — a 120 BPM, un cuarto son 0,125 s.
      param('spacing', 'Separación (s)', {
        min: 0.01,
        max: 1.5,
        step: 0.01,
        default: 0.12,
        amount: 30,
      }),
      // Cuánto se apaga cada copia respecto de la anterior. Es multiplicativo,
      // así que con 4 pasos y 0.6 la última está al 13 %: se desvanece de
      // verdad en vez de cortarse de golpe.
      param('decay', 'Desvanecido', { min: 0.05, max: 1, step: 0.01, default: 0.6, amount: 30 }),
      // Escala y giro POR PASO, que es lo que convierte una fila de copias en
      // una espiral o un túnel. 1 y 0 = las copias solo siguen al movimiento.
      param('scale', 'Escala por paso', { min: 0.5, max: 1.5, step: 0.01, default: 1, amount: 25 }),
      param('spin', 'Giro por paso', { min: -45, max: 45, step: 0.5, default: 0, amount: 25 }),
      // Delante o detrás. Detrás es lo natural (el pasado queda debajo); pero
      // delante, con desvanecido corto, da el arrastre "hacia donde va".
      optionParam('order', 'Las copias van', ['Detrás', 'Delante'], 0),
    ],
    applyEcho: (v, d) => {
      d.steps = Math.round(v.steps)
      d.spacing = v.spacing
      d.decay = v.decay
      d.scale = v.scale
      d.spin = v.spin
      d.inFront = Math.round(v.order) === 1
    },
  },
]

/**
 * Catálogo de efectos disponibles (datos puros, sin PixiJS).
 *
 * Cada efecto tiene UN parámetro modulable. Su valor por fotograma es:
 *   valor = clamp(base + señal * (sensibilidad/100) * (max - min), min, max)
 *
 * La sensibilidad es un PORCENTAJE del recorrido del parámetro, no un número
 * en las unidades del efecto. Así el 100 significa lo mismo en todos ("con el
 * audio a tope, recorre todo el rango") aunque uno vaya de 0 a 200 píxeles y
 * otro de 0 a 1. Por encima de 100 el efecto satura antes: llega al tope con
 * menos energía, que es justo lo que se busca para que pegue fuerte.
 *
 * `kind`:
 *  - 'filter'    → filtro WebGL aplicado a la capa (pixelar, difuminar…),
 *  - 'transform' → afecta a la geometría de la capa (escala, rotación),
 *  - 'trail'     → acumula fotogramas anteriores (estelas); lo gestiona el
 *                  motor con su propia textura, no es un filtro.
 *
 * Añadir un efecto nuevo = una entrada aquí + su caso en engine/effects.ts
 * (o en el bloque de transformaciones del motor, si es 'transform').
 */
/** Familias con las que se agrupan los botones de "añadir efecto". */
export const CATEGORIES = ['Color', 'Estilo', 'Distorsión', 'Transformar'] as const
export type Category = (typeof CATEGORIES)[number]

export interface EffectMeta {
  type: string
  label: string
  param: string
  category: Category
  kind: 'filter' | 'transform' | 'trail'
  min: number
  max: number
  step: number
  base: number
  amount: number // sensibilidad por defecto (%)
  amountMax: number // tope del deslizador de sensibilidad (%), nunca menor que 100
}

export const EFFECTS: EffectMeta[] = [
  // --- Color y tono ---
  {
    type: 'brightness',
    label: 'Brillo',
    param: 'Brillo',
    category: 'Color',
    kind: 'filter',
    min: 0,
    max: 3,
    step: 0.01,
    base: 1,
    amount: 40,
    amountMax: 400,
  },
  {
    type: 'contrast',
    label: 'Contraste',
    param: 'Contraste',
    category: 'Color',
    kind: 'filter',
    min: 0,
    max: 3,
    step: 0.01,
    base: 1,
    amount: 40,
    amountMax: 400,
  },
  {
    type: 'saturation',
    label: 'Saturación',
    param: 'Saturación',
    category: 'Color',
    kind: 'filter',
    min: 0,
    max: 3,
    step: 0.01,
    base: 1,
    amount: 40,
    amountMax: 400,
  },
  {
    type: 'threshold',
    label: 'Umbral',
    param: 'Corte',
    category: 'Color',
    kind: 'filter',
    min: 0,
    max: 1,
    step: 0.01,
    base: 0.5,
    amount: 40,
    amountMax: 400,
  },
  {
    // 0 = no quita nada; al subir se va comiendo lo más claro de la imagen.
    type: 'keyWhite',
    label: 'Quitar blancos',
    param: 'Cuánto quita',
    category: 'Color',
    kind: 'filter',
    min: 0,
    max: 1,
    step: 0.01,
    base: 0,
    amount: 40,
    amountMax: 400,
  },
  {
    // 0 = no quita nada; al subir se va comiendo lo más oscuro de la imagen.
    type: 'keyBlack',
    label: 'Quitar negros',
    param: 'Cuánto quita',
    category: 'Color',
    kind: 'filter',
    min: 0,
    max: 1,
    step: 0.01,
    base: 0,
    amount: 40,
    amountMax: 400,
  },
  // --- Estilo ---
  {
    // Segundos que tarda el rastro en apagarse, NO un alfa por fotograma: así
    // el mismo ajuste dura lo mismo a 24, 30 o 60 fps (y en la preview y en el
    // vídeo exportado). El motor lo convierte a decaimiento en cada paso.
    type: 'trail',
    label: 'Estelas',
    param: 'Persistencia (s)',
    category: 'Estilo',
    kind: 'trail',
    min: 0,
    max: 10,
    step: 0.05,
    base: 1.2,
    amount: 20,
    amountMax: 400,
  },
  {
    // Escala que se aplica al rastro ACUMULADO en cada paso: por debajo de 1 se
    // va hacia dentro (túnel), por encima se abre hacia fuera. Necesita que la
    // misma capa tenga el efecto Estelas.
    type: 'trailZoom',
    label: 'Zoom de estela',
    param: 'Zoom por segundo',
    category: 'Estilo',
    kind: 'trail',
    min: 0.2,
    max: 3,
    step: 0.005,
    base: 1,
    amount: 20,
    amountMax: 400,
  },
  {
    // Giro del rastro acumulado, en grados por segundo. Con zoom, espirales.
    type: 'trailSpin',
    label: 'Giro de estela',
    param: 'Grados por segundo',
    category: 'Estilo',
    kind: 'trail',
    min: -180,
    max: 180,
    step: 0.5,
    base: 0,
    amount: 20,
    amountMax: 400,
  },
  {
    type: 'edges',
    label: 'Buscar trazados',
    param: 'Intensidad',
    category: 'Estilo',
    kind: 'filter',
    min: 0,
    max: 8,
    step: 0.05,
    base: 1,
    amount: 40,
    amountMax: 400,
  },
  {
    type: 'dot',
    label: 'Semitono',
    param: 'Grano',
    category: 'Estilo',
    kind: 'filter',
    min: 0.3,
    max: 4,
    step: 0.01,
    base: 1,
    amount: 40,
    amountMax: 400,
  },
  // --- Distorsión ---
  {
    type: 'rgbSplit',
    label: 'Separación RGB',
    param: 'Separación',
    category: 'Distorsión',
    kind: 'filter',
    min: 0,
    max: 60,
    step: 0.5,
    base: 0,
    amount: 50,
    amountMax: 400,
  },
  {
    type: 'twist',
    label: 'Retorcer',
    param: 'Giro',
    category: 'Distorsión',
    kind: 'filter',
    min: -12,
    max: 12,
    step: 0.05,
    base: 0,
    amount: 40,
    amountMax: 400,
  },
  {
    type: 'zoomBlur',
    label: 'Zoom borroso',
    param: 'Fuerza',
    category: 'Distorsión',
    kind: 'filter',
    min: 0,
    max: 0.6,
    step: 0.005,
    base: 0,
    amount: 40,
    amountMax: 400,
  },
  {
    type: 'pixelate',
    label: 'Pixelar',
    param: 'Tamaño',
    category: 'Estilo',
    kind: 'filter',
    min: 1,
    max: 200,
    step: 1,
    base: 1,
    amount: 40,
    amountMax: 400,
  },
  {
    type: 'blur',
    label: 'Difuminar',
    param: 'Fuerza',
    category: 'Distorsión',
    kind: 'filter',
    min: 0,
    max: 100,
    step: 0.5,
    base: 0,
    amount: 40,
    amountMax: 400,
  },
  {
    type: 'glitch',
    label: 'Glitch',
    param: 'Desplazamiento',
    category: 'Distorsión',
    kind: 'filter',
    min: 0,
    max: 300,
    step: 1,
    base: 0,
    amount: 50,
    amountMax: 400,
  },
  {
    type: 'noise',
    label: 'Granulado',
    param: 'Intensidad',
    category: 'Estilo',
    kind: 'filter',
    min: 0,
    max: 1,
    step: 0.01,
    base: 0,
    amount: 50,
    amountMax: 400,
  },
  // La posición va en % del lienzo, no en píxeles: así el encuadre sobrevive a
  // cambiar de 16:9 a 9:16. Un eje por efecto, para que cada uno tenga su
  // propia banda del ecualizador (graves en horizontal, agudos en vertical).
  {
    type: 'posX',
    label: 'Posición X',
    param: 'Desplazamiento',
    category: 'Transformar',
    kind: 'transform',
    min: -100,
    max: 100,
    step: 0.5,
    base: 0,
    amount: 20,
    amountMax: 400,
  },
  {
    type: 'posY',
    label: 'Posición Y',
    param: 'Desplazamiento',
    category: 'Transformar',
    kind: 'transform',
    min: -100,
    max: 100,
    step: 0.5,
    base: 0,
    amount: 20,
    amountMax: 400,
  },
  {
    type: 'scale',
    label: 'Escala',
    param: 'Escala',
    category: 'Transformar',
    kind: 'transform',
    min: 0.1,
    max: 5,
    step: 0.01,
    base: 1,
    amount: 25,
    amountMax: 600,
  },
  {
    type: 'rotate',
    label: 'Rotar',
    param: 'Ángulo',
    category: 'Transformar',
    kind: 'transform',
    min: -360,
    max: 360,
    step: 1,
    base: 0,
    amount: 20,
    amountMax: 600,
  },
]

export const EFFECT_MAP: Record<string, EffectMeta> = Object.fromEntries(
  EFFECTS.map((e) => [e.type, e]),
)

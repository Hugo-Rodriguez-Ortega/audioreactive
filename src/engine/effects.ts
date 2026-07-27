import { BlurFilter, NoiseFilter, type Filter } from 'pixi.js'
import {
  PixelateFilter,
  GlitchFilter,
  AdjustmentFilter,
  RGBSplitFilter,
  TwistFilter,
  ZoomBlurFilter,
  DotFilter,
} from 'pixi-filters'
import { ThresholdFilter, LumaKeyFilter, EdgesFilter } from './customFilters'

/**
 * Puente entre los metadatos de efectos (datos) y los filtros de PixiJS (GPU).
 * `createFilter` instancia; `applyParam` fija el parámetro modulado por fotograma.
 */

export function createFilter(type: string): Filter {
  switch (type) {
    case 'pixelate':
      return new PixelateFilter()
    case 'blur':
      return new BlurFilter()
    case 'glitch':
      return new GlitchFilter()
    case 'noise': {
      // Semilla fija: el grano se queda quieto. Si se regenerase cada
      // fotograma "herviría" como el ruido de una tele mal sintonizada.
      const f = new NoiseFilter()
      f.seed = Math.random()
      return f
    }
    // Color: los tres van sobre el mismo filtro, cada instancia moviendo lo suyo.
    case 'brightness':
    case 'contrast':
    case 'saturation':
      return new AdjustmentFilter()
    case 'threshold':
      return new ThresholdFilter()
    case 'keyWhite':
      return new LumaKeyFilter(false)
    case 'keyBlack':
      return new LumaKeyFilter(true)
    case 'edges':
      return new EdgesFilter()
    case 'dot':
      return new DotFilter()
    case 'rgbSplit':
      return new RGBSplitFilter()
    case 'twist':
      return new TwistFilter({ radius: 1000 })
    case 'zoomBlur':
      return new ZoomBlurFilter()
    default:
      throw new Error(`Efecto desconocido: ${type}`)
  }
}

export function applyParam(type: string, filter: Filter, value: number): void {
  switch (type) {
    case 'pixelate':
      ;(filter as PixelateFilter).size = value
      break
    case 'blur':
      ;(filter as BlurFilter).strength = value
      break
    case 'glitch':
      ;(filter as GlitchFilter).offset = value
      break
    case 'noise':
      // Solo la intensidad: la semilla se fijó al crearlo para que no vibre.
      ;(filter as NoiseFilter).noise = value
      break
    case 'brightness':
      ;(filter as AdjustmentFilter).brightness = value
      break
    case 'contrast':
      ;(filter as AdjustmentFilter).contrast = value
      break
    case 'saturation':
      ;(filter as AdjustmentFilter).saturation = value
      break
    case 'threshold':
      ;(filter as ThresholdFilter).threshold = value
      break
    case 'keyWhite':
    case 'keyBlack':
      // El parámetro es "cuánto se come": 0 no toca nada, 1 se lo lleva todo.
      ;(filter as LumaKeyFilter).keyAmount = value
      break
    case 'edges':
      ;(filter as EdgesFilter).strength = value
      break
    case 'dot':
      ;(filter as DotFilter).scale = value
      break
    case 'rgbSplit': {
      // Un solo mando: el rojo se va a un lado y el azul al otro, en diagonal.
      const f = filter as RGBSplitFilter
      f.red = { x: -value, y: 0 }
      f.green = { x: 0, y: value * 0.4 }
      f.blue = { x: value, y: 0 }
      break
    }
    case 'twist':
      ;(filter as TwistFilter).angle = value
      break
    case 'zoomBlur':
      ;(filter as ZoomBlurFilter).strength = value
      break
  }
}
